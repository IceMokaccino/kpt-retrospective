const kptLabels = {keep: 'Keep · 이어갈 점', problem: 'Problem · 개선할 점', attempt: 'Try · 시도할 점'};

function reflectionAnswers(record) {
    const standard = record.uses_kpt === false ? [] : Object.entries(kptLabels).map(
        ([key,label]) => ({key,label,value:record[key]}));
    return [...standard, ...(record.extras || [])].filter(field => field.value);
}

function reflectionPreview(record) {
    return reflectionAnswers(record)[0]?.value || '';
}

function shiftDate(iso, days) {
    const date = new Date(iso + 'T00:00:00Z');
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

function questionPeriod(kind, start) {
    const end = shiftDate(start, -1);
    return {start: kind === 'daily' ? end : shiftDate(start, -7), end};
}

function drawExtra(field, index) {
    const value = field.value || '';
    const attrs = `data-extra="${index}"`;
    let input;
    if (field.type === 'select') {
        input = `<select ${attrs}>${selectOption('', '선택하세요', value)}${field.options.map(
            option => selectOption(option, option, value)).join('')}</select>`;
    } else if (field.type === 'short') {
        input = `<input ${attrs} maxlength="5000" value="${esc(value)}">`;
    } else {
        input = `<textarea ${attrs} maxlength="5000">${esc(value)}</textarea>`;
    }
    return `<label>${esc(field.label)}${input}</label>`;
}

function renderEditor(record = null, draftId = null) {
    const library = templateLibrary();
    const prefix = 'moa.draft.v1.' + state.user.id + '.';
    const newPrefix = prefix + 'new.';
    let id = draftId || crypto.randomUUID();
    let draftKey = record ? prefix + record.id : newPrefix + id;
    let lastSaved = null;
    let draft;
    const otherDrafts = [];
    try {
        const legacy = localStorage.getItem(prefix + 'new');
        if (legacy) {
            localStorage.setItem(newPrefix + 'legacy', legacy);
            localStorage.removeItem(prefix + 'new');
        }
        lastSaved = localStorage.getItem(draftKey);
        draft = JSON.parse(lastSaved);
        if (!record) {
            for (const key of Object.keys(localStorage)) {
                if (!key.startsWith(newPrefix) || key === draftKey) continue;
                let item;
                try { item = JSON.parse(localStorage.getItem(key)); } catch { continue; }
                if (item?.entry) otherDrafts.push({...item, id:key.slice(newPrefix.length)});
            }
            otherDrafts.sort((a,b) => (b.savedAt || 0) - (a.savedAt || 0));
        }
    } catch {}
    const entry = draft?.entry || record || {};
    const kind = entry.kind || 'daily';
    const savedId = '__saved';
    let templateId = draft?.templateId ?? (record ? savedId : library.defaults[kind] || '');
    let fields = entry.extras || [];
    let formValues = draft?.formValues || {};
    let citations = new Set(entry.citations || []);
    let snapshot = draft?.snapshot || record || (templateId === savedId ? entry : null);
    if (draft && templateId && templateId !== savedId && (entry.uses_kpt === undefined ||
        !library.templates.some(t => t.id === templateId))) {
        snapshot = entry;
        templateId = savedId;
    }
    const usesKpt = () => !templateId || (templateId === savedId && snapshot.uses_kpt !== false);
    const templateName = () => templateId === savedId ? snapshot.template_name || '기본 KPT'
        : library.templates.find(t => t.id === templateId)?.name || '기본 KPT';
    // A draft keeps its field definitions if its library template was deleted or changed.
    const chooser = otherDrafts.length ? `<details class="card" ${draft ? '' : 'open'}>
        <summary>이어 쓸 초안 (${otherDrafts.length})</summary>${otherDrafts.map(({id,entry}) =>
        `<p><a class="text-action" href="#draft/${esc(id)}">${esc(entry.start)} · ${esc(kinds[entry.kind])} ·
        ${esc((reflectionPreview(entry) || '내용 입력 전').slice(0,55))}</a></p>`).join('')}</details>` : '';
    $('#view').innerHTML = heading(record ? '회고 수정' : '회고 작성', '',
        draft && !record ? '<a class="text-action" href="#write">＋ 새 회고</a>' : '') + chooser +
        `<section class="card"><form id="reflection-form">
        <div class="form-row three"><label>기록 유형<select name="kind">${Object.entries(kinds).map(
            ([id, label]) => selectOption(id, label, kind)).join('')}</select></label>
        <label>대상 시작일<input type="date" name="start" value="${esc(entry.start || state.today)}" required></label>
        <label id="end-field">대상 종료일<input type="date" name="end" value="${esc(entry.end || state.today)}" required></label></div>
        <label>회고 템플릿<select name="template">${snapshot ?
            selectOption(savedId, (snapshot.template_name || '기본 KPT') + ' · 저장 당시 양식', templateId) : ''}
            ${templateOptions(templateId)}</select></label>
        <div id="week-sources"></div><div id="questions-box"></div>
        <div class="kpt">${Object.entries(kptLabels).map(([key,label]) =>
            `<label>${label}<textarea name="${key}" maxlength="5000">${esc(draft?.kptValues?.[key] ?? entry[key] ?? '')}</textarea></label>`).join('')}</div>
        <div id="extra-inputs" class="stack"></div>
        <div class="row wrap"><span id="draft-status" role="status" class="muted"></span>
        <button type="button" class="small ghost" id="discard-draft" hidden>임시저장 취소</button></div>
        <div class="actions"><button>회고 저장</button><a class="text-action" href="#records">목록으로</a></div>
        </form></section>`;
    const form = $('#reflection-form');
    const inputs = form.elements;
    const extras = $('#extra-inputs');
    const status = $('#draft-status');
    const discard = $('#discard-draft');
    function readExtras() {
        return fields.map((field, i) => ({...field, value: extras.querySelector(`[data-extra="${i}"]`).value}));
    }
    function switchFields(id, initial = false) {
        if (!initial) formValues[templateId] = readExtras();
        templateId = id;
        fields = initial && (draft || record) ? entry.extras : formValues[id] ||
            (id === savedId ? snapshot.extras : library.templates.find(t => t.id === id)?.fields || state.user.settings.fields);
        form.querySelector('.kpt').hidden = !usesKpt();
        extras.innerHTML = fields.map(drawExtra).join('');
    }
    function data() {
        return {kind: inputs.kind.value, start: inputs.start.value, end: inputs.end.value,
            uses_kpt: usesKpt(), ...Object.fromEntries(Object.keys(kptLabels).map(key => [key, usesKpt() ? inputs[key].value : ''])),
            template_name: templateName(), extras: readExtras(), citations: [...citations]};
    }
    function stash() {
        try {
            // A duplicated tab may hold the same draft URL. Fork on its first
            // conflicting write, including when the other tab already saved it.
            if (!record && localStorage.getItem(draftKey) !== lastSaved) {
                id = crypto.randomUUID();
                draftKey = newPrefix + id;
            }
            const kptValues = Object.fromEntries(Object.keys(kptLabels).map(key => [key,inputs[key].value]));
            const saved = JSON.stringify({entry: data(), templateId, formValues, kptValues,
                snapshot: snapshot || undefined, savedAt:Date.now()});
            localStorage.setItem(draftKey, saved);
            lastSaved = saved;
            if (!record) history.replaceState(null,'','#draft/' + id);
            status.textContent = '이 브라우저에 임시저장됨';
            discard.hidden = false;
        } catch { status.textContent = '임시저장 공간을 사용할 수 없습니다. 회고 저장을 눌러 주세요.'; }
    }
    function weekSources() {
        const box = $('#week-sources');
        box.replaceChildren();
        if (inputs.kind.value !== 'weekly' || !inputs.start.value) return;
        const list = state.records.filter(r => r.kind !== 'weekly' && r.id !== record?.id &&
            r.start <= inputs.end.value && r.end >= inputs.start.value).slice().reverse();
        const targets = [
            ...(usesKpt() ? Object.entries(kptLabels).map(([key,label]) => ({label,input:inputs[key]})) : []),
            ...fields.flatMap((f,i) => f.type === 'select' ? [] : [{label:f.label,input:extras.querySelector(`[data-extra="${i}"]`)}])
        ];
        box.innerHTML = `<details class="inset" ${list.length ? 'open' : ''}><summary>이번 주 일일·자유 회고 (${list.length})</summary>
            ${targets.length ? `<label>인용할 위치<select id="quote-target"><option value="">일치하는 항목에 인용</option>${targets.map((t,i) =>
                selectOption(String(i),t.label,'')).join('')}</select></label>` : ''}
            ${list.map(r => `<article class="record"><b>${r.start} · ${kinds[r.kind]}</b>
            ${reflectionAnswers(r).map((f,i) =>
                `<div class="quote-line"><p><small>${esc(f.label)}</small><br>${esc(f.value)}</p>
                ${targets.length ? `<button type="button" class="small ghost" data-quote="${r.id}" data-part="${i}">인용</button>` : ''}</div>`).join('')}</article>`
            ).join('') || '<p class="muted">해당 주에 작성한 기록이 없습니다.</p>'}</details>`;
        box.querySelectorAll('[data-quote]').forEach(button => button.onclick = () => {
            const source = list.find(r => r.id === Number(button.dataset.quote));
            const answer = reflectionAnswers(source)[Number(button.dataset.part)];
            const selected = $('#quote-target').value;
            const target = selected === '' ? targets.find(t => t.label === answer.label) : targets[Number(selected)];
            if (!target) { $('#quote-target').focus(); return notify('인용할 위치를 선택하세요.', true); }
            const section = target.input;
            const quote = source.start + ' · ' + answer.value;
            if (!section.value.split('\n\n').includes(quote)) {
                const next = [section.value, quote].filter(Boolean).join('\n\n');
                if (next.length > 5000) return notify('인용하면 항목의 5,000자 제한을 넘습니다.', true);
                section.value = next;
            }
            citations.add(source.id);
            stash();
            button.textContent = '담았어요';
        });
    }
    function syncDates() {
        const {kind, start, end} = inputs;
        $('#end-field').hidden = kind.value === 'daily';
        start.parentElement.parentElement.classList.toggle('three',kind.value !== 'daily');
        end.readOnly = kind.value !== 'free';
        end.min = kind.value === 'free' ? start.value : '';
        if (!start.value) return;
        if (kind.value === 'daily') end.value = start.value;
        if (kind.value === 'weekly') {
            const week = record?.kind === 'weekly' && start.value === record.start ? record : dates('weekly', start.value);
            start.value = week.start;
            end.value = week.end;
        }
        citations = new Set([...citations].filter(id => {
            const source = state.records.find(r => r.id === id);
            return kind.value === 'weekly' && (!source || source.start <= end.value && source.end >= start.value);
        }));
        weekSources();
    }
    function drawQuestion(auto) {
        const box = $('#questions-box');
        box.replaceChildren();
        if (state.user.settings.questions === 'off' || !inputs.start.value) return;
        const range = questionPeriod(inputs.kind.value, inputs.start.value);
        if (!state.records.some(r => r.start <= range.end && r.end >= range.start)) {
            box.innerHTML = '<p class="muted">지난 기간의 기록이 없습니다. 오늘 이어가고 싶은 일은 무엇인가요?</p>';
            return;
        }
        box.innerHTML = `<button type="button" class="ghost">지난 기록으로 점검 질문 받기</button>
            <small class="muted"> ${range.start} ~ ${range.end}</small><div aria-live="polite"></div>`;
        const button = box.querySelector('button');
        const result = box.querySelector('div');
        button.onclick = () => busy(button, async () => {
            const answer = await api('ai','POST',{kind:'questions', ...range});
            result.innerHTML = answer.item.payload.questions.map(q => `<p>${esc(q.text)}</p>`).join('');
        });
        if (auto && state.user.settings.questions === 'auto') {
            window.setTimeout(() => {
                if (button.isConnected && !button.disabled && !result.hasChildNodes()) button.click();
            }, 650);
        }
    }
    switchFields(templateId, true);
    syncDates();
    drawQuestion(!record);
    if (draft) { status.textContent = '임시저장한 회고를 불러왔습니다.'; discard.hidden = false; }
    inputs.template.onchange = () => { switchFields(inputs.template.value); weekSources(); stash(); };
    inputs.kind.onchange = () => {
        inputs.template.value = library.defaults[inputs.kind.value] || '';
        switchFields(inputs.template.value);
        syncDates(); drawQuestion(true); stash();
    };
    inputs.start.onchange = () => { syncDates(); drawQuestion(true); stash(); };
    form.addEventListener('input', stash);
    discard.onclick = () => {
        if (!confirm('임시저장한 변경 사항을 지울까요?')) return;
        if (localStorage.getItem(draftKey) === lastSaved) localStorage.removeItem(draftKey);
        if (record) renderEditor(record);
        else location.hash = 'write';
    };
    form.onsubmit = event => {
        event.preventDefault();
        busy(event.submitter, async () => {
            const submitted = lastSaved;
            await api('reflections' + (record ? '/' + record.id : ''), record ? 'PUT' : 'POST', data());
            try {
                if (localStorage.getItem(draftKey) === submitted) localStorage.removeItem(draftKey);
            } catch {}
            await refresh();
            location.hash = 'records';
            notify('회고를 저장했습니다.');
        });
    };
}
