const $=s=>document.querySelector(s), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let state={csrf:'',user:null,today:'',records:[],goals:[],analyses:[],due:null}, authMode='login';
const statuses={unchecked:'미점검',done:'완료',partial:'일부 완료',missed:'미완료'}, kinds={daily:'일일',weekly:'주간',free:'자유'};
function notify(text,error=false){if(error&&$('#modal').open){let n=$('#modal-error');if(!n){n=document.createElement('p');n.id='modal-error';n.setAttribute('role','alert');$('#modal-body').prepend(n)}n.textContent=text;}$('#notice').hidden=false;$('#notice').className=error?'error':'';$('#notice').textContent=text;}
async function api(path,method='GET',body){const res=await fetch('/api/'+path,{method,headers:{'Content-Type':'application/json','X-CSRF-Token':state.csrf},body:body?JSON.stringify(body):undefined});let data;try{data=await res.json()}catch{throw Error('서버 응답을 확인할 수 없습니다.')}if(!res.ok)throw Error(data.error||'요청을 처리하지 못했습니다.');return data;}
function dates(kind='weekly',anchor=state.today,previous=false){let d=new Date(anchor+'T00:00:00Z');if(kind==='weekly'){const day=(d.getUTCDay()+6)%7;d.setUTCDate(d.getUTCDate()-(day-state.user.settings.week_start+7)%7)}if(previous)d.setUTCDate(d.getUTCDate()-(kind==='weekly'?7:1));const start=d.toISOString().slice(0,10);if(kind==='weekly')d.setUTCDate(d.getUTCDate()+6);return {start,end:d.toISOString().slice(0,10)}}
const empty=(text,link='')=>`<div class="empty"><span>◌</span>${text}${link}</div>`;
const heading=(title,sub,action='')=>`<div class="heading"><div><h1>${title}</h1><p class="muted">${sub}</p></div>${action}</div>`;
function recordCard(record, preview) {
    const excerpt = typeof preview === 'string' ? preview : reflectionPreview(record).slice(0,100);
    const period = '<time>' + esc(record.start) + '</time>' + (record.start === record.end
        ? '' : ' ~ <time>' + esc(record.end) + '</time>');
    return `<article class="record"><div class="row"><div><span class="badge green">${kinds[record.kind]}</span>
        <b>${period}</b></div><button class="ghost small" data-record="${record.id}">열기 ↗</button></div>
        <p>${esc(excerpt)}</p></article>`;
}
async function refresh() {
    const uid = state.user?.id;
    const [r,g,a] = await Promise.all([api('reflections'),api('goals'),api('analyses')]);
    if (!uid || state.user?.id !== uid) return;
    Object.assign(state, {records:r.items, goals:g.items, analyses:a.items, analysisCount:a.analysis_count, due:a.due});
}

async function boot() {
    try {
        Object.assign(state, await api('session'));
        $('#clock').textContent = state.today + ' · KST';
        if (state.user) {
            await refresh();
            if (!state.user.onboarded) location.hash = 'welcome';
        }
        render();
    } catch (error) {
        notify(error.message, true);
        $('#view').innerHTML = empty('연결을 확인한 후 새로고침해 주세요.');
    }
}

function setMenu(open) {
    $('#sidebar').classList.toggle('menu-open', open);
    $('#menu-toggle').setAttribute('aria-expanded', String(open));
    $('#menu-toggle').textContent = open ? '메뉴 닫기' : '메뉴';
}

$('#menu-toggle').onclick = () => setMenu($('#menu-toggle').getAttribute('aria-expanded') !== 'true');
$('#app-nav').addEventListener('click', () => setMenu(false));
$('#sidebar').addEventListener('keydown', event => {
    if (event.key === 'Escape' && $('#sidebar').classList.contains('menu-open')) {
        setMenu(false);
        $('#menu-toggle').focus();
    }
});

function render() {
    const route = location.hash.slice(1) || 'home';
    const analysisDay = /^analysis\/daily\/(\d{4}-\d{2}-\d{2})$/.exec(route)?.[1];
    const section = analysisDay ? 'analysis' : ['trash','write'].includes(route) || route.startsWith('edit/') || route.startsWith('draft/') ? 'records' : route;
    $('#sidebar').hidden = !state.user;
    $('#identity').textContent = state.user ? state.user.username + ' 님' : '';
    let title = state.user ? '나의 회고' : '로그인';
    for (const link of document.querySelectorAll('#app-nav a')) {
        const active = link.hash === '#' + section;
        if (active) { title = link.textContent; link.setAttribute('aria-current','page'); }
        else link.removeAttribute('aria-current');
        link.classList.toggle('active',active);
    }
    $('#breadcrumb').textContent = route === 'welcome' && state.user ? '초기 설정' : title;
    setMenu(false);
    if (!state.user) return renderAuth();
    if (analysisDay) return renderAnalysis(analysisDay);
    if (route === 'settings' || route === 'welcome') return renderSettings(route === 'welcome');
    if (/^draft\/[a-zA-Z0-9-]+$/.test(route)) return renderEditor(null,route.slice(6));
    if (route.startsWith('edit/')) {
        const record = state.records.find(r => r.id === Number(route.slice(5)));
        if (record) return renderEditor(record);
        location.replace('#records');
        return;
    }
    const views = {templates:renderTemplates, monthly:renderMonthly, write:renderEditor,
        records:renderRecords, trash:renderTrash, goals:renderGoals, analysis:renderAnalysis, home:renderHome};
    (Object.hasOwn(views,route) ? views[route] : renderHome)();
}
function renderAuth() {
    const login = authMode === 'login';
    const passwordRule = '영문과 숫자를 각각 한 글자 이상 입력하세요.';
    $('#view').innerHTML = `<div class="auth card"><h1>${login ? '로그인' : '회원가입'}</h1>
        <form id="auth-form"><label>아이디<input name="username" autocomplete="username" pattern="[a-zA-Z0-9_]{3,40}"
            required placeholder="영문·숫자·밑줄 3~40자"></label>
        <label>비밀번호<input type="password" name="password" autocomplete="${login ? 'current-password' : 'new-password'}"
            ${login ? '' : 'maxlength="128" aria-describedby="password-rule" pattern="(?=.*[a-zA-Z])(?=.*[0-9]).+"'} required>
            ${login ? '' : `<small id="password-rule" class="muted">${passwordRule}</small>`}</label>
        <button>${login ? '로그인' : '가입'}</button></form>
        <button class="ghost" id="toggle-auth">${login ? '회원가입' : '로그인으로 돌아가기'}</button></div>`;
    const form = $('#auth-form');
    if (!login) {
        form.elements.password.oninput = ({target}) => {
            target.setCustomValidity(target.validity.patternMismatch ? passwordRule : '');
        };
    }
    $('#toggle-auth').onclick = () => { authMode = login ? 'register' : 'login'; renderAuth(); };
    form.onsubmit = event => {
        event.preventDefault();
        busy(event.submitter, async () => {
            Object.assign(state, await api('auth/' + authMode, 'POST', Object.fromEntries(new FormData(form))));
            authMode = 'login';
            await boot();
        });
    };
}
function analysisLabel(result) {
    if (!result.unit) return '이전 분석';
    const label = {weekly:'주간',daily:'일일',range:'기간'}[result.unit] || '기간';
    return `${label} 분석 · ${result.phase === 'ongoing' ? '진행 중' : '마감'}`;
}

function renderHome() {
    const due = state.due;
    const count = state.records.filter(r => r.start <= due.end && r.end >= due.start).length;
    const result = state.analyses.find(a => a.kind === 'analysis' && a.unit === due.kind && a.phase === 'final'
        && a.start === due.start && a.end === due.end && !a.stale);
    const goals = state.goals.filter(g => !g.closed && g.start <= state.today && g.end >= state.today
        && (g.status !== 'done' || g.practice_days.includes(state.today)));
    const stats = [['전체 회고',state.records.length,'개'],
        ['완료한 목표',state.goals.filter(g => g.status === 'done').length,'/ ' + state.goals.length],
        ['저장된 분석',state.analysisCount,'번']];
    $('#view').innerHTML = heading('대시보드','',
        '<a class="primary-link" href="#write">＋ 회고 작성</a>') +
        `<div class="grid">${stats.map(([label,value,unit]) => `<div class="card stat"><div><small>${label}</small>
            <strong>${value} <small>${unit}</small></strong></div></div>`).join('')}</div>
        <div class="card hero"><div><h2>${result ? '완료된 분석' : count ? '분석할 회고 ' + count + '개' : '이 기간에 작성한 회고가 없습니다'}</h2>
        <p>${due.start} ~ ${due.end} · ${kinds[due.kind]} 분석</p></div>
        ${result ? `<button data-analysis="${result.id}">분석 결과 보기 ↗</button>` : count ?
        '<button id="due-analysis">AI 분석하기 ↗</button>' : '<a href="#write">오늘 회고 작성 →</a>'}</div>
        <div class="two"><section class="card"><div class="row"><h2>최근 회고</h2><a href="#records">전체 보기 →</a></div>
        ${state.records.slice(0,4).map(recordCard).join('') || empty('작성한 회고가 없습니다.')}</section>
        <section class="card"><div class="row"><h2>오늘의 목표</h2><a href="#goals">전체 보기 →</a></div>
        ${goals.map(g => {
            const practiced = g.practice_days.includes(state.today);
            return `<div class="record"><b>${esc(g.content)}</b><p>실천 ${g.practice_days.length}${g.target ? ' / ' + g.target : ''}일</p>
            <div class="actions"><button class="small ${practiced ? 'ghost' : ''}" data-practice="${g.id}" aria-pressed="${practiced}">
            ${practiced ? '오늘 실천 취소' : '오늘 실천'}</button>
            <button class="small ghost" data-goal="${g.id}">목표 열기</button></div></div>`;
        }).join('') || empty('오늘 실천할 목표가 없습니다.')}</section></div>`;
    if ($('#due-analysis')) $('#due-analysis').onclick = e => runAI(e.target,{...due,kind:'analysis',unit:due.kind});
    document.querySelectorAll('[data-practice]').forEach(button => {
        button.onclick = () => busy(button,async () => {
            const uid = state.user.id;
            const applied = button.getAttribute('aria-pressed') !== 'true';
            await api(`goals/${button.dataset.practice}/practice`,'PUT',{day:state.today,practiced:applied});
            if (state.user?.id !== uid) return;
            await refresh();
            if (state.user?.id === uid && (location.hash.slice(1) || 'home') === 'home') renderHome();
        });
    });
    bindCards();
}
function renderAnalysis(day) {
    const unit = day ? 'daily' : state.user.settings.cadence;
    const saved = state.analyses.filter(a => a.kind === 'analysis');
    $('#view').innerHTML = heading('AI 분석','') + `<section class="card"><form id="analysis-form">
        <div class="form-row"><label>분석 단위<select name="unit">
        ${selectOption('weekly','주간',unit)}${selectOption('daily','일일',unit)}</select></label>
        <label>분석할 날짜<input type="date" name="anchor" value="${day || state.due.end}" max="${state.today}" required></label></div>
        <p class="muted" id="analysis-period" aria-live="polite"></p><button>AI 분석하기</button></form></section>
        <h2>저장된 분석</h2>${saved.map(a => `<article class="card"><div class="row"><div>
            <span class="badge green">${analysisLabel(a)}</span>
            ${a.stale && a.unit ? '<span class="badge orange">새로 분석 가능</span>' : ''}
            <h3>${a.start} ~ ${a.end}</h3></div><button class="ghost small" data-analysis="${a.id}">결과 보기 ↗</button></div>
            <p>${esc(a.payload.summary)}</p></article>`).join('') || empty('아직 저장된 분석이 없습니다.')}`;
    const form = $('#analysis-form');
    function selectedPeriod() {
        const anchor = form.elements.anchor.value;
        if (!anchor || anchor > state.today) return null;
        const range = dates(form.elements.unit.value,anchor);
        if (range.end > state.today) range.end = state.today;
        return range;
    }
    function preview() {
        const range = selectedPeriod();
        const count = range ? state.records.filter(r => r.start <= range.end && r.end >= range.start).length : 0;
        $('#analysis-period').textContent = range
            ? `${range.start} ~ ${range.end} · ${count ? '회고 ' + count + '개' : '이 기간에 작성한 회고가 없습니다.'}`
            : '오늘까지의 날짜를 선택하세요.';
        form.querySelector('button').disabled = !count;
    }
    form.oninput = preview;
    form.onsubmit = event => {
        event.preventDefault();
        const range = selectedPeriod();
        if (range) runAI(event.submitter,{...range,kind:'analysis',unit:form.elements.unit.value});
    };
    preview();
    bindCards();
}

async function runAI(button,data) {
    const uid = state.user.id;
    const hash = location.hash;
    const active = () => state.user?.id === uid && button.isConnected && location.hash === hash;
    const oldText = button.textContent;
    const rangeControls = Array.from(button.form?.querySelectorAll('input, select') || []);
    for (const control of rangeControls) control.disabled = true;
    button.textContent = '분석 중…';
    button.disabled = true;
    try {
        const result = await api('ai','POST',data);
        if (state.user?.id !== uid) return;
        await refresh();
        if (!active()) return;
        render();
        showAnalysis(result.item);
        notify(result.cached ? '저장된 분석 결과를 불러왔습니다.' : '분석을 저장했습니다.');
    } catch (error) {
        if (active()) notify(error.message,true);
    } finally {
        for (const control of rangeControls) control.disabled = false;
        if (button.isConnected) { button.textContent = oldText; button.disabled = false; }
    }
}
function sources(ids) {
    return ids.map(id => state.records.some(record => record.id === id)
        ? `<button class="ghost small" data-record="${id}">근거 회고 #${id}</button>`
        : '<span class="muted">삭제된 근거 회고</span>').join(' ');
}
function analysisEvidence(item) {
    const content = item.evidence?.length ? item.evidence.map(source =>
        `<p>“${esc(source.quote)}” ${sources([source.reflection_id])}</p>`).join('')
        : sources(item.reflection_ids || []);
    return content ? `<details><summary>근거 보기</summary>${content}</details>` : '';
}
function analysisFinding(item) {
    return `<article class="record"><p>${esc(item.text)}</p>${analysisEvidence(item)}</article>`;
}
function showAnalysis(analysis) {
    const {payload} = analysis;
    const findings = [
        ['기록 간 비교', payload.comparison ? [payload.comparison] : []],
        ['잘한 점', payload.strengths || []],
        ['개선할 점', payload.improvements || []],
    ].filter(([,items]) => items.length).map(([title,items]) =>
        `<section class="analysis-part"><h3>${title}</h3>${items.map(analysisFinding).join('')}</section>`).join('');
    const suggestions = (payload.suggested_goals || []).map((item, index) => {
        const saved = state.goals.find(goal => goal.source_id === analysis.id && goal.suggestion_index === index);
        const action = saved ? `<button class="small" data-goal="${saved.id}">저장한 목표 보기</button>` :
            `<button class="small" data-adopt="${index}">수정하고 목표로 저장</button>`;
        return `<div class="record"><b>${esc(item.content)}</b><p class="muted">${esc(item.reason)}</p>
            ${item.first_step ? `<p><strong>첫 행동</strong> · ${esc(item.first_step)}</p>` : ''}
            ${analysisEvidence(item)}<p>${action}</p></div>`;
    }).join('');
    $('#modal-body').innerHTML = `<span class="badge green">${analysisLabel(analysis)}</span>
        <h2>${analysis.start} ~ ${analysis.end}</h2>
        ${analysis.stale ? '<p class="badge orange">이전 분석입니다. 최신 기준으로 다시 분석할 수 있습니다.</p>' : ''}
        <p>${esc(payload.summary)}</p>${findings}<div class="analysis-part"><h3>다음에 시도할 목표</h3>
        ${suggestions || '<p class="muted">이번 기록에서 새로 제안할 목표를 찾지 못했습니다.</p>'}</div>
        ${payload.follow_up ? `<section class="analysis-part"><h3>다음 회고에서 확인할 질문</h3><p>${esc(payload.follow_up)}</p></section>` : ''}`;
    if (!$('#modal').open) $('#modal').showModal();
    bindCards();
    document.querySelectorAll('[data-adopt]').forEach(button => {
        const index = Number(button.dataset.adopt);
        button.onclick = () => goalEditor(null, {...payload.suggested_goals[index], suggestion_index:index}, analysis);
    });
}
function showRecord(r) {
    const dialog = $('#modal');
    const dayLabel = r.start === r.end ? '이 날짜 분석' : '시작일 분석 (' + r.start + ')';
    $('#modal-body').innerHTML = `<h2>${r.start}${r.start === r.end ? '' : ' ~ ' + r.end}</h2>
        ${r.uses_kpt === false ? '' : `<div class="kpt">${Object.entries(kptLabels).map(([key,label]) =>
            `<div><b>${label}</b><p>${esc(r[key]) || '—'}</p></div>`).join('')}</div>`}
        ${r.extras.map(x => `<p><b>${esc(x.label)}</b><br>${esc(x.value)}</p>`).join('')}
        ${r.template_name ? `<p class="muted">양식 · ${esc(r.template_name)}</p>` : ''}
        ${r.citations?.length ? `<p>인용한 회고 · ${sources(r.citations)}</p>` : ''}
        <div class="actions">${r.start <= state.today ? `<a id="analyze-record" class="primary-link" href="#analysis/daily/${r.start}">${dayLabel}</a>` : ''}
        <button id="edit-record">수정</button><button id="try-goal" class="ghost">${r.attempt ? '내 Try를 목표로 가져오기' : '이 회고에서 목표 만들기'}</button>
        <button class="danger" id="delete-record">삭제</button></div>`;
    bindCards();
    if (!dialog.open) dialog.showModal();
    if ($('#analyze-record')) $('#analyze-record').onclick = () => {
        dialog.close();
        if (location.hash === '#analysis/daily/' + r.start) renderAnalysis(r.start);
    };
    $('#edit-record').onclick = () => { dialog.close(); location.hash = 'edit/' + r.id; };
    $('#try-goal').onclick = () => goalEditor(null,{content:r.attempt.slice(0,500),reflection_id:r.id});
    $('#delete-record').onclick = event => busy(event.target, async () => {
        const uid = state.user.id;
        await api('reflections/' + r.id, 'DELETE');
        if (state.user?.id !== uid) return;
        dialog.close();
        await refresh();
        if (state.user?.id !== uid) return;
        render();
        notify('회고를 휴지통으로 옮겼습니다. ');
        const undo = document.createElement('button');
        undo.className = 'ghost small';
        undo.textContent = '실행 취소';
        undo.onclick = () => busy(undo, () => restoreRecord(r.id));
        $('#notice').append(undo);
    });
}

function bindCards() {
    document.querySelectorAll('[data-record]').forEach(button => button.onclick = () => {
        const record = state.records.find(r => r.id === Number(button.dataset.record));
        if (record) showRecord(record);
        else notify('삭제되었거나 조회할 수 없는 회고입니다.', true);
    });
    document.querySelectorAll('[data-goal]').forEach(button => button.onclick = () =>
        goalEditor(state.goals.find(g => g.id === Number(button.dataset.goal))));
    document.querySelectorAll('[data-analysis]').forEach(button => button.onclick = () =>
        showAnalysis(state.analyses.find(a => a.id === Number(button.dataset.analysis))));
}
function renderSettings(welcome=false){const s=state.user.settings;$('#view').innerHTML=heading(welcome?'초기 설정':'환경설정','')+`<div class="card"><form id="settings-form"><div class="form-row"><label>한 주의 시작<select name="week_start">${['월','화','수','목','금','토','일'].map((d,i)=>`<option value="${i}" ${s.week_start===i?'selected':''}>${d}요일</option>`).join('')}</select></label><label>기본 분석 주기<select name="cadence"><option value="weekly" ${s.cadence==='weekly'?'selected':''}>주간</option><option value="daily" ${s.cadence==='daily'?'selected':''}>일일</option></select></label></div><label>AI 점검 질문<select name="questions">${[['off','끄기'],['manual','원할 때 버튼으로 생성'],['auto','작성 화면에서 자동 생성']].map(([k,v])=>`<option value="${k}" ${s.questions===k?'selected':''}>${v}</option>`).join('')}</select></label><p class="muted">질문과 분석을 생성할 때 관련 회고·목표 내용이 Gemini로 전달됩니다. 자동 질문은 같은 기록에 대해 재사용합니다.</p><button>${welcome?'설정 완료':'설정 저장'}</button></form></div>`;$('#settings-form').onsubmit=e=>{e.preventDefault();busy(e.submitter,async()=>{const d=Object.fromEntries(new FormData(e.target));d.week_start=+d.week_start;state.user=(await api('settings','PUT',d)).user;await refresh();notify('환경설정을 저장했습니다.');if(welcome)location.hash='home';else render()})}}
function addField(f, container) {
    const el = document.createElement('div');
    el.className = 'field-editor';
    el.dataset.id = f.id || '';
    el.innerHTML = `<div class="form-row"><label>항목 이름<input class="field-label" maxlength="50"
        value="${esc(f.label || '')}" required placeholder="예: 오늘의 기분"></label>
        <label>유형<select class="field-type">${[['short','짧은 글'],['long','긴 글'],['select','선택형']]
            .map(([key,label]) => selectOption(key,label,f.type)).join('')}</select></label></div>
        <fieldset class="option-editor"><legend>선택지</legend><div class="option-list"></div>
        <button type="button" class="ghost small add-option">＋ 선택지 추가</button></fieldset>
        <button type="button" class="ghost small remove-field">항목 삭제</button>`;
    container.append(el);
    const type = el.querySelector('.field-type');
    const group = el.querySelector('fieldset');
    const list = el.querySelector('.option-list');
    const add = el.querySelector('.add-option');
    function updateRows() {
        Array.from(list.children).forEach((row, index) => {
            const label = '선택지 ' + (index + 1);
            const input = row.querySelector('input');
            input.placeholder = label;
            input.setAttribute('aria-label', label);
            const remove = row.querySelector('button');
            remove.setAttribute('aria-label', label + ' 삭제');
            remove.disabled = list.children.length === 1;
        });
        add.disabled = list.children.length >= 20;
    }
    function appendRow(value) {
        const row = document.createElement('div');
        row.className = 'option-row';
        row.innerHTML = '<input class="option-value" maxlength="50" required pattern=".*\\S.*"><button type="button" class="ghost small">삭제</button>';
        const input = row.querySelector('input');
        input.value = value;
        row.querySelector('button').onclick = () => {
            const next = row.nextElementSibling || row.previousElementSibling;
            row.remove();
            updateRows();
            next?.querySelector('input').focus();
        };
        list.append(row);
        return input;
    }
    function updateType() {
        const enabled = type.value === 'select';
        group.disabled = group.hidden = !enabled;
        if (enabled && !list.children.length) appendRow('');
        updateRows();
    }
    (f.options || []).forEach(appendRow);
    type.onchange = updateType;
    add.onclick = () => { const input = appendRow(''); updateRows(); input.focus(); };
    el.querySelector('.remove-field').onclick = () => el.remove();
    updateType();
}
async function busy(button,fn){button.disabled=true;try{await fn()}catch(e){notify(e.message,true)}finally{button.disabled=false}}
$('#close-modal').onclick=()=>$('#modal').close();$('#logout').onclick=async()=>{try{await api('auth/logout','POST',{});state.user=null;$('#notice').replaceChildren();$('#notice').hidden=true;location.hash='home';await boot()}catch(e){notify(e.message,true)}};window.addEventListener('hashchange',render);boot();
