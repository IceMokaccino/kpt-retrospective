function renderRecords() {
    const customLabels = [...new Set(state.records.flatMap(r => r.extras.map(f => f.label)))];
    const filters = Object.fromEntries(['record-search','record-part','filter-start','filter-end']
        .map(id => [id, document.getElementById(id)?.value || '']));
    $('#view').innerHTML = heading('나의 회고', '', '<div class="actions"><a class="text-action" href="#trash">휴지통</a><a class="primary-link" href="#write">＋ 새 기록</a></div>') +
        `<section class="card"><div class="form-row"><label>검색<input type="search" id="record-search"></label>
        <label>검색할 항목<select id="record-part">
        <option value="">전체 항목</option>${Object.entries(kptLabels).map(([key,label]) =>
            selectOption(key,label,'')).join('')}${customLabels.map(label => selectOption('field:'+label,label,'')).join('')}</select></label></div>
        <div class="form-row filter-dates"><label>시작일<input type="date" id="filter-start"></label>
        <label>종료일<input type="date" id="filter-end"></label></div>
        <div class="row"><span id="record-count" role="status"></span>
        <button type="button" class="small ghost" id="reset-filters">검색 초기화</button></div>
        <div id="record-list"></div><div id="related-methods"></div></section>`;
    function show() {
        const query = $('#record-search').value.trim().toLocaleLowerCase();
        const part = $('#record-part').value;
        const start = $('#filter-start').value;
        const end = $('#filter-end').value;
        const related = $('#related-methods');
        related.replaceChildren();
        $('#reset-filters').disabled = !($('#record-search').value || part || start || end);
        if (start && end && end < start) {
            $('#record-count').textContent = '';
            $('#record-list').textContent = '종료일이 시작일보다 빠릅니다.';
            return;
        }
        const matches = [];
        for (const record of state.records) {
            if ((start && record.end < start) || (end && record.start > end)) continue;
            if (!part && !query) {
                matches.push({record, card: recordCard(record)});
                continue;
            }
            const fields = part.startsWith('field:') ? record.extras.filter(f => f.label === part.slice(6)).map(f => [f.label,f.value]) :
                part ? [[kptLabels[part], record[part]]] : [
                ...Object.entries(kptLabels).map(([key,label]) => [label,record[key]]),
                ['양식',record.template_name], ...record.extras.map(x => [x.label,x.value])
            ];
            const match = fields.find(([,value]) => value && value.toLocaleLowerCase().includes(query));
            if (!match) continue;
            const [label,value] = match;
            const index = value.toLocaleLowerCase().indexOf(query);
            const from = Math.max(0,index-32), to = Math.min(value.length,index+query.length+75);
            const preview = (from ? '…' : '') + value.slice(from,to) + (to < value.length ? '…' : '');
            matches.push({record, card: recordCard(record, label + ' · ' + preview)});
        }
        $('#record-count').textContent = '검색 결과 ' + matches.length + '건';
        $('#record-list').innerHTML = matches.map(m => m.card).join('') || empty('조건에 맞는 회고가 없습니다.');
        if (query) {
            const ids = new Set(matches.map(m => m.record.id));
            const goals = state.goals.filter(g => {
                if ((start && g.end < start) || (end && g.start > end)) return false;
                return ids.has(g.reflection_id) || (!part && [g.content,g.note].some(
                    v => v.toLocaleLowerCase().includes(query)));
            });
            if (goals.length) related.innerHTML = '<h2>관련 목표와 실천 결과</h2>' + goals.map(goalCard).join('');
        }
        bindCards();
    }
    document.querySelectorAll('#view input, #view select').forEach(input => {
        input.value = filters[input.id];
        input.oninput = show;
    });
    $('#reset-filters').onclick = () => {
        for (const id of Object.keys(filters)) document.getElementById(id).value = '';
        show();
        $('#record-search').focus();
    };
    show();
}

async function restoreRecord(id) {
    const uid = state.user.id;
    await api('reflections/' + id + '/restore','POST');
    if (state.user?.id !== uid) return;
    await refresh();
    if (state.user?.id !== uid) return;
    render();
    notify('회고를 복원했습니다.');
}

async function renderTrash() {
    $('#view').innerHTML = heading('휴지통', '', '<a class="text-action" href="#records">나의 회고로</a>') +
        '<section class="card" id="trash-list" aria-live="polite">불러오는 중…</section>';
    const list = $('#trash-list');
    try {
        const {items} = await api('reflections/trash');
        if (!list.isConnected) return;
        list.innerHTML = items.map(r => `<article class="record"><div class="row">
            <div><span class="badge green">${kinds[r.kind]}</span> <b>${esc(r.start)}${r.start === r.end ? '' : ' ~ ' + esc(r.end)}</b></div>
            <button class="small" data-restore="${r.id}">복원</button></div>
            <p>${esc(reflectionPreview(r).slice(0,120))}</p></article>`).join('') || empty('휴지통이 비어 있습니다.');
        list.querySelectorAll('[data-restore]').forEach(button => {
            button.onclick = () => busy(button, () => restoreRecord(button.dataset.restore));
        });
    } catch (error) {
        if (list.isConnected) list.textContent = error.message;
    }
}

function renderMonthly() {
    const month = $('#review-month')?.value || state.today.slice(0,7);
    $('#view').innerHTML = heading('월간 요약', '') +
        `<div class="card"><label>돌아볼 달<input type="month" id="review-month" value="${esc(month)}"></label></div>
        <div id="month-content"></div>`;
    function show() {
        const month = $('#review-month').value;
        const box = $('#month-content');
        if (!month) { box.replaceChildren(); return; }
        const start = month + '-01';
        const next = new Date(start + 'T00:00:00Z');
        next.setUTCMonth(next.getUTCMonth() + 1);
        const end = shiftDate(next.toISOString().slice(0,10), -1);
        const records = state.records.filter(r => r.start <= end && r.end >= start);
        const goals = state.goals.filter(g => g.start <= end && g.end >= start);
        const days = new Set(goals.flatMap(g => g.practice_days.filter(d => d.startsWith(month))));
        const helpful = goals.filter(g => g.effect === 'helpful');
        const groups = new Map();
        for (const record of records) {
            for (const {label,value} of reflectionAnswers(record)) {
                if (!groups.has(label)) groups.set(label, []);
                groups.get(label).push({record,value});
            }
        }
        box.innerHTML = `<div class="grid">${[['기간에 걸친 회고',records.length+'개'],['목표를 실천한 날',days.size+'일'],
            ['도움이 된 목표',helpful.length+'개']].map(([label,value]) =>
            `<div class="card stat"><small>${label}</small><strong>${value}</strong></div>`).join('')}</div>
            <section class="card"><h2>효과 있었던 방법</h2>${helpful.map(goalCard).join('') ||
            empty('이 기간에 ‘도움 됨’으로 평가한 목표가 없습니다.')}</section>
            <section class="card"><h2>이달의 회고 항목</h2>${[...groups].map(([label,rows]) =>
                `<details class="inset"><summary>${esc(label)} (${rows.length})</summary>${rows.map(({record,value}) =>
                    `<div class="record"><small>${record.start} · ${kinds[record.kind]}</small><p>${esc(value)}</p>
                    <button class="ghost small" data-record="${record.id}">원본 회고</button></div>`).join('')}</details>`
            ).join('') || empty('작성한 내용이 없습니다.')}</section>`;
        bindCards();
    }
    $('#review-month').oninput = show;
    show();
}
