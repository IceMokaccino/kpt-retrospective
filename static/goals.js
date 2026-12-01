const effectLabels = {helpful: '도움 됨', mixed: '효과가 엇갈림', unhelpful: '도움이 적었음'};

function goalCard(goal) {
    const count = goal.practice_days.length;
    return `<article class="record"><div class="row"><b>${esc(goal.content)}</b>
        <button class="ghost small" data-goal="${goal.id}">목표 열기</button></div>
        <div class="goal-meta"><span class="badge ${goal.status === 'done' ? 'green' : ''}">${statuses[goal.status]}</span>
        ${goal.closed ? '<span class="badge">종료</span>' : ''}
        <small class="muted">${goal.start} ~ ${goal.end}</small></div>
        ${count || goal.target ? `<p>실천 ${count}${goal.target ? ' / ' + goal.target : ''}일</p>` : ''}
        ${goal.effect ? `<span class="badge green">${effectLabels[goal.effect]}</span>` : ''}
        ${goal.note ? `<p>${esc(goal.note)}</p>` : ''}</article>`;
}

function renderGoals() {
    const activeFilter = $('#goal-filter')?.value || 'all';
    $('#view').innerHTML = heading('목표 관리', '',
        '<button id="new-goal">＋ 목표 추가</button>') +
        `<section class="card"><label>보기<select id="goal-filter">
            <option value="all">전체 목표</option><option value="open">진행 중인 목표</option>
            <option value="helpful">효과 있었던 방법</option><option value="closed">종료한 목표</option>
        </select></label><div id="goal-list"></div></section>`;
    function showGoals() {
        const filter = $('#goal-filter').value;
        const list = state.goals.filter(g => filter === 'all' || (filter === 'helpful' && g.effect === 'helpful') ||
            (filter === 'open' && !g.closed) || (filter === 'closed' && g.closed));
        $('#goal-list').innerHTML = list.map(goalCard).join('') || empty('표시할 목표가 없습니다.');
        bindCards();
    }
    $('#new-goal').onclick = () => goalEditor();
    $('#goal-filter').onchange = showGoals;
    $('#goal-filter').value = activeFilter;
    showGoals();
}

function goalHistory(goal) {
    const byId = new Map(state.goals.map(g => [g.id, g]));
    const children = new Map(state.goals.filter(g => g.parent_id).map(g => [g.parent_id, g]));
    let first = goal;
    while (byId.has(first.parent_id)) first = byId.get(first.parent_id);
    const chain = [];
    for (let item = first; item; item = children.get(item.id)) chain.push(item);
    const record = state.records.find(r => r.id === goal.reflection_id);
    const source = state.analyses.find(a => a.id === goal.source_id);
    const sourceLink = record ? `<p>연결된 회고 · ${sources([record.id])}</p>${record.attempt ? `<p>Try · ${esc(record.attempt)}</p>` : ''}` :
        source ? `<p><button class="ghost small" data-analysis="${source.id}">목표를 제안한 AI 분석 보기</button></p>` : '';
    return `<details class="inset"><summary>목표 이력 (${chain.length}개 기간)</summary>
        ${sourceLink}<ol>${chain.map(g => `<li><b>${g.start} ~ ${g.end}</b> · ${esc(g.content)}
            <p>${statuses[g.status]} · 실천 ${g.practice_days.length}일${g.effect ? ' · ' + effectLabels[g.effect] : ''}</p>
            ${g.note ? `<p>${esc(g.note)}</p>` : ''}</li>`).join('')}</ol></details>`;
}

function goalEditor(goal = null, suggestion = null, source = null, parent = null) {
    let range = dates('weekly');
    if (source || parent) {
        const previous = parent || source;
        const weeklyAnalysis = !parent && source.unit === 'weekly';
        const next = weeklyAnalysis ? shiftDate(source.start, 7) : shiftDate(previous.end, 1);
        const length = weeklyAnalysis ? 7 : Math.round((Date.parse(previous.end) - Date.parse(previous.start)) / 86400000) + 1;
        range = {start: next, end: shiftDate(next, length - 1)};
    }
    const values = goal || range;
    const hasNext = goal && state.goals.some(g => g.parent_id === goal.id);
    $('#modal-body').innerHTML = `<h2>${goal ? '목표와 실천 기록' : parent ? '다음 기간 목표' : '새 목표'}</h2>
        <form id="goal-form"><label>실천할 목표<input name="content" maxlength="500" required
            value="${esc(goal?.content || suggestion?.content || parent?.content || '')}"></label>
        <div class="form-row"><label>시작일<input type="date" name="start" value="${values.start}" required></label>
        <label>종료일<input type="date" name="end" value="${values.end}" required></label></div>
        <div class="form-row"><label>목표 실천 일수 (선택)<input type="number" min="1" max="367" name="target"
            value="${goal?.target || parent?.target || ''}"></label>
        <label>실천 상태<select name="status">${Object.entries(statuses).map(([key,label]) =>
            selectOption(key,label, goal?.status || 'unchecked')).join('')}</select></label></div>
        <label>실천한 방법의 효과<select name="effect">${selectOption('', '아직 평가하지 않음',goal?.effect || '')}
            ${Object.entries(effectLabels).map(([key,label]) => selectOption(key,label,goal?.effect)).join('')}</select></label>
        <label>결과 메모<textarea name="note" maxlength="2000">${esc(goal?.note || '')}</textarea></label>
        ${goal ? `<label>목표 관리 상태<select name="closed">${selectOption('no','진행 중',goal.closed ? 'yes' : 'no')}
            ${selectOption('yes','종료',goal.closed ? 'yes' : 'no')}</select></label>` : ''}
        <div class="actions"><button>목표 저장</button>
        ${goal && !hasNext ? '<button id="continue-goal" type="submit" class="ghost">저장 후 다음 기간으로</button>' : ''}
        ${goal ? '<button type="button" class="danger" id="delete-goal">삭제</button>' : ''}</div></form>
        ${goal ? `<section class="analysis-part"><h3>날짜별 실천</h3>
            <p id="practice-summary"></p>${goal.start <= state.today ?
            `<div class="actions"><label>실천일<input type="date" id="practice-day" min="${goal.start}"
                max="${goal.end < state.today ? goal.end : state.today}" value="${goal.end < state.today ? goal.end : state.today}"></label>
            <button class="ghost" id="practice-toggle">실천 기록</button></div>` : '<p>시작일부터 기록할 수 있습니다.</p>'}
            </section><div id="goal-history">${goalHistory(goal)}</div>` : ''}`;
    const dialog = $('#modal');
    if (!dialog.open) dialog.showModal();
    const goalForm = $('#goal-form');
    function limitPracticeTarget() {
        const {start,end,target} = goalForm.elements;
        const days = (end.valueAsNumber - start.valueAsNumber) / 86400000 + 1;
        target.max = Number.isFinite(days) && days >= 1 ? Math.min(days,367) : 367;
        end.min = start.value;
    }
    goalForm.elements.start.oninput = limitPracticeTarget;
    goalForm.elements.end.oninput = limitPracticeTarget;
    limitPracticeTarget();
    $('#goal-form').onsubmit = event => {
        event.preventDefault();
        const continuation = event.submitter.id === 'continue-goal';
        const data = Object.fromEntries(new FormData(event.target));
        data.target = data.target ? Number(data.target) : null;
        data.effect = data.effect || null;
        data.closed = data.closed === 'yes';
        if (source) {
            data.source_id = source.id;
            data.suggestion_index = suggestion.suggestion_index;
        }
        if (parent) data.parent_id = parent.id;
        if (suggestion?.reflection_id) data.reflection_id = suggestion.reflection_id;
        busy(event.submitter, async () => {
            const result = await api('goals' + (goal ? '/' + goal.id : ''), goal ? 'PUT' : 'POST', data);
            await refresh();
            render();
            if (continuation) goalEditor(null, null, null, result.item);
            else { dialog.close(); notify(result.already_saved ? '이미 저장한 목표입니다.' : '목표를 저장했습니다.'); }
        });
    };
    if (!goal) return;
    const day = $('#practice-day');
    const toggle = $('#practice-toggle');
    function showPractice() {
        $('#practice-summary').textContent = `${goal.practice_days.length}${goal.target ? ' / ' + goal.target : ''}일 실천` +
            (goal.practice_days.length ? ' · ' + goal.practice_days.join(', ') : '');
        if (toggle) toggle.textContent = goal.practice_days.includes(day.value) ? '이 날짜 기록 취소' : '이 날짜 실천 기록';
    }
    if (day) {
        day.onchange = showPractice;
        toggle.onclick = () => busy(toggle, async () => {
            if (!day.value || !day.reportValidity()) return;
            const result = await api('goals/' + goal.id + '/practice','PUT',{
                day:day.value, practiced:!goal.practice_days.includes(day.value)});
            goal = result.item;
            await refresh();
            render();
            if (!toggle.isConnected || !dialog.open) return;
            $('#goal-history').innerHTML = goalHistory(goal);
            showPractice();
            bindCards();
        });
    }
    showPractice();
    bindCards();
    $('#delete-goal').onclick = event => busy(event.target, async () => {
        if (!confirm('이 기간의 목표와 실천 기록을 삭제할까요?')) return;
        await api('goals/' + goal.id, 'DELETE');
        dialog.close(); await refresh(); render();
    });
}
