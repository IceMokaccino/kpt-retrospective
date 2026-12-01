function templateLibrary() {
    const library = state.user.settings.library || {templates: [], defaults: {}};
    // Older named templates with zero extra fields consisted of the three KPT prompts.
    return {...library, templates: library.templates.map(t => t.fields.length ? t : {...t,
        fields: Object.entries(kptLabels).map(([id,label]) => ({id,label,type:'long',options:[]}))
    })};
}

function selectOption(value, label, selected) {
    return `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(label)}</option>`;
}

function templateOptions(selected) {
    return selectOption('', '기본 KPT', selected) + templateLibrary().templates.map(
        t => selectOption(t.id, t.name, selected)
    ).join('');
}

function readFields(container) {
    return [...container.querySelectorAll('.field-editor')].map(el => ({
        id: el.dataset.id || undefined,
        label: el.querySelector('.field-label').value,
        type: el.querySelector('.field-type').value,
        options: el.querySelector('.field-type').value === 'select'
            ? Array.from(el.querySelectorAll('.option-value'), input => input.value.trim()) : [],
    }));
}

async function saveLibrary(library) {
    state.user = (await api('templates', 'PUT', library)).user;
    renderTemplates();
}

function renderTemplates() {
    const library = templateLibrary();
    $('#view').innerHTML = heading('회고 템플릿', '',
        '<button id="create-template">＋ 템플릿 만들기</button>') +
        `<section class="card"><h2>유형별 기본 양식</h2><form id="template-defaults">
            <div class="form-row three">${Object.entries(kinds).map(([key, name]) =>
                `<label>${name}<select name="${key}">${templateOptions(library.defaults[key] || '')}</select></label>`
            ).join('')}</div><button>기본 양식 저장</button></form></section>
        <section class="card"><h2>내 템플릿</h2><div class="record row"><div><b>기본 KPT</b>
        <p class="muted">${['Keep','Problem','Try',...state.user.settings.fields.map(f => esc(f.label))].join(' · ')}</p>
        </div><button class="ghost small" id="edit-base-template">편집</button></div>
        ${library.templates.map(t => `<div class="record row"><div><b>${esc(t.name)}</b>
            <p class="muted">${t.fields.map(f => esc(f.label)).join(' · ')}</p></div>
            <button class="ghost small" data-template="${esc(t.id)}">편집</button></div>`).join('')}</section>`;
    $('#template-defaults').onsubmit = event => {
        event.preventDefault();
        const defaults = Object.fromEntries([...new FormData(event.target)].filter(([, id]) => id));
        busy(event.submitter, async () => {
            await saveLibrary({...library, defaults});
            notify('유형별 기본 양식을 저장했습니다.');
        });
    };
    $('#create-template').onclick = () => templateEditor();
    $('#edit-base-template').onclick = () => templateEditor({name:'기본 KPT',fields:state.user.settings.fields}, true);
    document.querySelectorAll('[data-template]').forEach(button => {
        button.onclick = () => templateEditor(library.templates.find(t => t.id === button.dataset.template));
    });
}

function templateEditor(template, base = false) {
    const library = templateLibrary();
    $('#modal-body').innerHTML = `<h2>${base ? '기본 KPT 편집' : template ? '템플릿 편집' : '새 템플릿'}</h2>
        <form id="template-form">${base ? '' : `<label>이름<input name="name" maxlength="60" required
        placeholder="예: 일일 학습" value="${esc(template?.name || '')}"></label>`}
        <div><b>${base ? 'KPT 추가 항목' : '회고 항목'}</b><div id="template-fields"></div>
        <button class="ghost small" type="button" id="new-field">＋ 항목 추가</button></div>
        <div class="actions"><button>템플릿 저장</button>${template && !base ?
        '<button class="danger" type="button" id="remove-template">삭제</button>' : ''}</div></form>`;
    const container = $('#template-fields');
    (template?.fields || []).forEach(f => addField(f, container));
    if (!template) addField({}, container);
    $('#new-field').onclick = () => {
        if (container.children.length < 10) addField({}, container);
        else notify('추가 항목은 최대 10개입니다.', true);
    };
    $('#template-form').onsubmit = event => {
        event.preventDefault();
        const fields = readFields(container);
        if (!base && !fields.length) return notify('템플릿에 항목을 하나 이상 추가하세요.', true);
        const name = event.target.elements.name?.value;
        busy(event.submitter, async () => {
            if (base) {
                state.user = (await api('templates/base', 'PUT', {fields})).user;
                renderTemplates();
            } else {
                const item = {id:template?.id || crypto.randomUUID(), name, fields};
                const templates = template ? library.templates.map(t => t.id === item.id ? item : t)
                                           : [...library.templates, item];
                await saveLibrary({...library, templates});
            }
            $('#modal').close();
            notify('템플릿을 저장했습니다.');
        });
    };
    if (template && !base) $('#remove-template').onclick = event => busy(event.target, async () => {
        if (!confirm('이 양식을 삭제할까요? 작성한 회고는 보존됩니다.')) return;
        const defaults = Object.fromEntries(Object.entries(library.defaults).filter(([,id]) => id !== template.id));
        await saveLibrary({templates: library.templates.filter(t => t.id !== template.id), defaults});
        $('#modal').close();
    });
    $('#modal').showModal();
}
