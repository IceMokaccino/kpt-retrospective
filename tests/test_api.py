import os
import pytest
from sqlalchemy.engine import make_url
from app import create_app, db

@pytest.fixture
def app():
    url=os.getenv('TEST_DATABASE_URL')
    if not url: pytest.skip('TEST_DATABASE_URL must point to a dedicated PostgreSQL test database')
    target = make_url(url)
    if target.get_backend_name() != 'postgresql' or target.database != 'kpt_test' or target.query:
        raise RuntimeError('Use a dedicated PostgreSQL database named kpt_test')
    app=create_app(dict(TESTING=True,SQLALCHEMY_DATABASE_URI=url,SECRET_KEY='test-only'))
    with app.app_context(): db.drop_all(); db.create_all()
    yield app
    with app.app_context():
        db.session.remove()
        db.drop_all()
        db.engine.dispose()

def account(app,name):
    c=app.test_client(); csrf=c.get('/api/session').json['csrf']
    r=c.post('/api/auth/register',json=dict(username=name,password='safe-password-123'),headers={'X-CSRF-Token':csrf})
    assert r.status_code==200
    return c,{'X-CSRF-Token':r.json['csrf']}

def record(): return dict(kind='daily',start='2026-11-02',end='2026-11-02',keep='공부 30분',problem='늦게 시작',attempt='시간 정하기',extras=[dict(label='기분',value='좋음')])

def test_auth_and_csrf(app):
    c=app.test_client()
    assert c.get('/api/reflections').status_code==401
    assert c.post('/api/auth/register',json={}).status_code==403

def test_multiple_records_and_ownership(app):
    a,h=account(app,'alice'); b,j=account(app,'bob')
    r=a.post('/api/reflections',json=record(),headers=h)
    assert r.status_code==200
    ident=r.json['item']['id']
    assert a.post('/api/reflections',json=record(),headers=h).status_code==200
    assert len(a.get('/api/reflections').json['items'])==2
    assert b.get('/api/reflections').json['items']==[]
    assert b.put(f'/api/reflections/{ident}',json=record(),headers=j).status_code==404
    assert b.delete(f'/api/reflections/{ident}',headers=j).status_code==404

def test_signup_password_rule_and_existing_login(app):
    from app import User
    from werkzeug.security import generate_password_hash
    c = app.test_client()
    headers = {'X-CSRF-Token':c.get('/api/session').json['csrf']}
    for password in ('letters', '24680'):
        response = c.post('/api/auth/register', json=dict(username='signup',password=password),headers=headers)
        assert response.status_code == 400 and '영문과 숫자' in response.json['error']
    assert c.post('/api/auth/register', json=dict(username='signup',password='abc123'),headers=headers).status_code == 200
    with app.app_context():
        db.session.add(User(username='legacy',password_hash=generate_password_hash('existing-letters-only')))
        db.session.commit()
    headers['X-CSRF-Token'] = c.get('/api/session').json['csrf']
    assert c.post('/api/auth/login',json=dict(username='legacy',password='existing-letters-only'),headers=headers).status_code == 200

def test_trash_and_restore_keep_ownership_and_goal_link(app):
    c,h = account(app,'alice')
    other,oh = account(app,'bob')
    saved = c.post('/api/reflections',json=record(),headers=h).json['item']
    path = '/api/reflections/' + str(saved['id'])
    goal = dict(content='오답 기록',start=saved['start'],end=saved['end'],reflection_id=saved['id'])
    assert c.post('/api/goals',json=goal,headers=h).status_code == 200
    assert c.delete(path,headers=h).status_code == 200
    assert c.get('/api/reflections').json['items'] == []
    assert c.get('/api/reflections/trash').json['items'][0]['id'] == saved['id']
    assert other.get('/api/reflections/trash').json['items'] == []
    assert other.post(path+'/restore',headers=oh).status_code == 404
    assert c.put(path,json=record(),headers=h).status_code == 404
    assert c.post('/api/goals',json=goal,headers=h).status_code == 404
    for _ in range(2):
        assert c.post(path+'/restore',headers=h).status_code == 200
    assert c.get('/api/reflections/trash').json['items'] == []
    restored, = c.get('/api/reflections').json['items']
    assert restored['id'] == saved['id'] and restored['extras'] == saved['extras']
    assert c.get('/api/goals').json['items'][0]['reflection_id'] == restored['id']

def test_base_template_fields_survive_preference_changes(app):
    c,h = account(app,'alice')
    field = dict(id='mood',label='기분',type='select',options=['좋음','보통'])
    assert c.put('/api/templates/base',json={'fields':[field]},headers=h).status_code == 200
    settings = dict(week_start=3,cadence='daily',questions='off')
    assert c.put('/api/settings',json=settings,headers=h).json['user']['settings']['fields'] == [field]

def test_custom_history_and_week_setting(app):
    c,h=account(app,'alice')
    settings=dict(week_start=2,cadence='weekly',questions='off',fields=[])
    assert c.put('/api/settings',json=settings,headers=h).status_code==200
    data=record();data['kind']='weekly'
    r=c.post('/api/reflections',json=data,headers=h).json['item']
    assert (r['start'],r['end'])==('2026-10-28','2026-11-03')
    assert r['extras']==[dict(label='기분',value='좋음')]
    settings['week_start']=6
    c.put('/api/settings',json=settings,headers=h)
    assert c.get('/api/reflections').json['items'][0]['start']=='2026-10-28'
    data.update(start=r['start'],end=r['end'],keep='수정 내용')
    edited=c.put('/api/reflections/'+str(r['id']),json=data,headers=h).json['item']
    assert (edited['start'],edited['end'])==(r['start'],r['end'])

def test_ai_unconfigured_keeps_records(app,monkeypatch):
    monkeypatch.delenv('GEMINI_API_KEY',raising=False)
    c,h=account(app,'alice');c.post('/api/reflections',json=record(),headers=h)
    r=c.post('/api/ai',json=dict(start='2026-11-02',end='2026-11-02',kind='analysis'),headers=h)
    assert r.status_code==503
    assert len(c.get('/api/reflections').json['items'])==1

def test_goals_owned_and_statuses(app):
    c,h=account(app,'alice');b,j=account(app,'bob')
    data=dict(start='2026-11-02',end='2026-11-08',content='하루 30분 공부',status='unchecked')
    r=c.post('/api/goals',json=data,headers=h);assert r.status_code==200
    ident=r.json['item']['id']; data['status']='partial';data['note']='3일 실천'
    assert c.put(f'/api/goals/{ident}',json=data,headers=h).json['item']['status']=='partial'
    assert b.delete(f'/api/goals/{ident}',headers=j).status_code==404

def test_analysis_cache_and_staleness(app):
    from app import AIResult
    c,h=account(app,'alice')
    r=c.post('/api/reflections',json=record(),headers=h).json['item']
    with app.app_context():
        db.session.add(AIResult(user_id=1,kind='analysis',start=__import__('datetime').date(2026,11,2),end=__import__('datetime').date(2026,11,2),fingerprint='old',payload=dict(summary='이전 분석')))
        db.session.commit()
    assert c.get('/api/analyses').json['items'][0]['stale'] is True
    c.delete('/api/reflections/'+str(r['id']),headers=h)
    assert c.get('/api/analyses').json['items'][0]['stale'] is True

def test_saved_analysis_survives_fifty_newer_questions(app):
    from datetime import date
    from app import AIResult
    client, _ = account(app, 'history')
    with app.app_context():
        common = dict(user_id=1,start=date(2026,11,1),end=date(2026,11,1),fingerprint='original')
        db.session.add(AIResult(**common,kind='analysis',payload={'summary':'첫 분석'}))
        db.session.flush()
        db.session.add_all(AIResult(**common,kind='questions',payload={'questions':[]}) for _ in range(51))
        db.session.commit()
    history = client.get('/api/analyses').json
    assert history['analysis_count'] == 1
    assert [item['payload']['summary'] for item in history['items'] if item['kind']=='analysis'] == ['첫 분석']


def test_goal_practice_target_fits_selected_period(app):
    client, headers = account(app,'practice')
    goal = dict(start='2026-11-02',end='2026-11-02',content='SQL 실습',target=2)
    assert client.post('/api/goals',json=goal,headers=headers).status_code == 400
    assert client.post('/api/goals',json=goal | {'target':1},headers=headers).status_code == 200

def test_ai_generation_cache_and_evidence(app,monkeypatch):
    import json
    from types import SimpleNamespace
    from google import genai
    calls=[]
    class Client:
        def __init__(self,**kwargs): self.models=self
        def __enter__(self): return self
        def __exit__(self,*args): pass
        def generate_content(self,**kwargs):
            calls.append(kwargs)
            reason = '공부 시작이 늦어진 기록을 바탕으로 시작 전에 할 일을 정하도록 제안'
            suggestions = [
                dict(content='매일 저녁 공부할 시각 정해두기', first_step='달력 열기', repeats_try=True, reason=reason, reflection_ids=[1]),
                dict(content='시간 정하기', first_step='자리에 앉으면 오늘 풀 첫 문제를 펼쳐 두기', repeats_try=False, reason=reason, reflection_ids=[1]),
                dict(content='공부 전날 첫 과제 하나 적기', first_step='오늘 저녁 메모장에 첫 과제를 적기', repeats_try=False, reason=reason, reflection_ids=[1]),
            ]
            study = dict(reflection_id=1, quote='공부 30분')
            delayed = dict(reflection_id=1, quote='늦게 시작')
            findings = [
                dict(text='시작은 늦었지만 공부할 시간을 확보했습니다.', evidence=[study, delayed]),
                dict(text='장소를 바꿔 공부 시간을 늘렸습니다.', evidence=[study, dict(reflection_id=1, quote='도서관에 갔다')]),
                dict(text='공부 30분', evidence=[study]),
            ]
            result = dict(summary='시작 시점과 공부 시간을 나누어 점검할 수 있습니다.', strengths=findings,
                          improvements=[], suggested_goals=suggestions,
                          comparison=dict(text='지난번보다 공부 시간을 늘렸습니다.', evidence=[study, delayed]),
                          follow_up='시작하는 데 가장 오래 걸린 일은 무엇이었나요?')
            return SimpleNamespace(text=json.dumps(result))
    monkeypatch.setattr(genai,'Client',Client)
    monkeypatch.setenv('GEMINI_API_KEY','test-key')
    monkeypatch.setenv('GEMINI_MODEL','test-model')
    c,h=account(app,'alice');c.post('/api/reflections',json=record(),headers=h)
    data=dict(start='2026-11-02',end='2026-11-02',kind='analysis')
    first=c.post('/api/ai',json=data,headers=h)
    assert first.status_code==200 and first.json['cached'] is False
    analysis = first.json['item']['payload']
    finding, = analysis['strengths']
    assert finding['text'] == '시작은 늦었지만 공부할 시간을 확보했습니다.'
    assert [source['quote'] for source in finding['evidence']] == ['공부 30분', '늦게 시작']
    assert analysis.get('comparison') is None
    assert analysis['follow_up'] == '시작하는 데 가장 오래 걸린 일은 무엇이었나요?'
    goals = analysis['suggested_goals']
    assert [g['content'] for g in goals] == ['공부 전날 첫 과제 하나 적기']
    assert goals[0]['first_step'] == '오늘 저녁 메모장에 첫 과제를 적기'
    second=c.post('/api/ai',json=data,headers=h)
    assert second.status_code==200 and second.json['cached'] is True and len(calls)==1
    assert c.get('/api/analyses').json['items'][0]['stale'] is False
    c.put('/api/reflections/1',json=record(),headers=h)
    assert c.get('/api/analyses').json['items'][0]['stale'] is False
    assert c.post('/api/ai',json=data,headers=h).json['cached'] and len(calls)==1
    changed=record();changed['keep']='수정된 기록'
    c.put('/api/reflections/1',json=changed,headers=h)
    assert c.get('/api/analyses').json['items'][0]['stale'] is True
    cooldown = c.post('/api/ai',json=data,headers=h)
    assert cooldown.status_code == 429 and 1 <= int(cooldown.headers['Retry-After']) <= 60
    monkeypatch.setenv('AI_USER_DAILY_LIMIT','1')
    daily_limit = c.post('/api/ai',json=data,headers=h)
    assert daily_limit.status_code == 429 and '내일 0시' in daily_limit.json['error']

    proposal = dict(start='2026-11-03',end='2026-11-09',content='내가 수정한 목표',
                    source_id=first.json['item']['id'],suggestion_index=0)
    goal = c.post('/api/goals',json=proposal,headers=h).json['item']
    assert goal['suggestion_index'] == 0
    repeat = c.post('/api/goals',json=proposal | {'content':'다른 탭에서 저장'},headers=h).json
    assert repeat['already_saved'] and repeat['item'] == goal
    assert c.post('/api/goals',json=proposal | {'suggestion_index':2},headers=h).status_code == 400
    c.delete('/api/reflections/1',headers=h)
    assert c.get('/api/analyses').json['items'][0]['stale']
    assert [g['id'] for g in c.get('/api/goals').json['items']] == [goal['id']]


def test_analysis_compares_independent_kpt_and_custom_records(app, monkeypatch):
    import json
    from unittest.mock import patch
    from google import genai

    client, headers = account(app, 'comparison')
    earlier = record() | dict(problem='문제를 고르다 공부를 늦게 시작했다')
    current = dict(kind='daily', start='2026-11-03', template_name='학습 일지', uses_kpt=False,
                   extras=[dict(label='달라진 점', value='전날 고른 문제를 펴고 바로 시작했다')])
    evidence = []
    for data, quote in [(earlier, earlier['problem']), (current, current['extras'][0]['value'])]:
        saved = client.post('/api/reflections', json=data, headers=headers).json['item']
        evidence.append(dict(reflection_id=saved['id'], quote=quote))
    comparison = dict(text='문제를 고르는 시점과 공부를 시작하는 시점이 달라졌습니다.', evidence=evidence)
    result = dict(summary='공부 시작 전에 무엇을 준비했는지 비교할 수 있습니다.', strengths=[],
                  improvements=[], comparison=comparison, suggested_goals=[], follow_up=None)

    monkeypatch.setenv('GEMINI_API_KEY', 'test-key')
    monkeypatch.setenv('GEMINI_MODEL', 'test-model')
    with patch.object(genai, 'Client') as provider:
        provider.return_value.__enter__.return_value.models.generate_content.return_value.text = json.dumps(result)
        request = dict(kind='analysis', unit='daily', start=current['start'], end=current['start'])
        response = client.post('/api/ai', json=request, headers=headers)
    assert response.status_code == 200
    saved = response.json['item']['payload']['comparison']
    assert saved['text'] == comparison['text']
    assert saved['evidence'] == evidence


def test_partial_week_identity_and_prior_analysis_cache(app,monkeypatch):
    from datetime import date
    from types import SimpleNamespace
    from google import genai
    import app as module
    from app import AIResult,AIUsage
    calls=[]
    class Client:
        def __init__(self,**kwargs): self.models=self
        def __enter__(self): return self
        def __exit__(self,*args): pass
        def generate_content(self,**kwargs):
            calls.append(kwargs)
            return SimpleNamespace(text='{"summary":"OK","strengths":[],"improvements":[],"suggested_goals":[]}')
    monkeypatch.setattr(genai,'Client',Client)
    monkeypatch.setenv('GEMINI_API_KEY','test-key')
    monkeypatch.setenv('GEMINI_MODEL','test-model')
    # Wednesday is this user's week start.
    monkeypatch.setattr(module,'today',lambda:date(2026,11,4))
    c,h=account(app,'twoperiods')
    c.put('/api/settings',json=dict(week_start=2,cadence='weekly',questions='manual',fields=[]),headers=h)
    c.post('/api/reflections',json=record() | {'start':'2026-11-04'},headers=h)
    data=dict(start='2026-11-04',end='2026-11-04',kind='analysis')
    def clear_test_cooldown():
        with app.app_context():
            db.session.execute(db.delete(AIUsage))
            db.session.commit()
    weekly=c.post('/api/ai',json=data | {'unit':'weekly'},headers=h).json['item']
    assert (weekly['unit'],weekly['phase'])==('weekly','ongoing')
    assert '2026-10-28' in calls[0]['contents']
    clear_test_cooldown()
    daily=c.post('/api/ai',json=data | {'unit':'daily'},headers=h).json['item']
    assert daily['id']!=weekly['id'] and daily['unit']=='daily'
    assert c.post('/api/ai',json=data | {'unit':'weekly'},headers=h).json['cached']
    with app.app_context():
        day=date(2026,11,1)
        db.session.add(AIResult(user_id=1,start=day,end=day,kind='analysis',fingerprint='old',payload={'summary':'이전 의견'}))
        db.session.commit()
    changed=c.get('/api/analyses').json['items']
    assert all(row['stale'] for row in changed if row['id'] in (weekly['id'],daily['id']))
    clear_test_cooldown()
    updated=c.post('/api/ai',json=data | {'unit':'weekly'},headers=h).json
    assert not updated['cached'] and '이전 의견' in calls[-1]['contents']
    import json
    data_sent=json.loads(calls[-1]['contents'].split('입력 데이터: ',1)[1])
    assert data_sent['previous_week_for_goals']['summary']=='이전 의견'
    monkeypatch.setattr(module,'today',lambda:date(2026,11,11))
    clear_test_cooldown()
    final=c.post('/api/ai',json=data | {'unit':'weekly','end':'2026-11-10'},headers=h).json['item']
    assert final['phase']=='final' and final['id']!=weekly['id']

def test_questions_off_does_not_call_provider(app):
    c,h=account(app,'alice')
    c.put('/api/settings',json=dict(week_start=0,cadence='weekly',questions='off',fields=[]),headers=h)
    c.post('/api/reflections',json=record(),headers=h)
    assert c.post('/api/ai',json=dict(start='2026-11-02',end='2026-11-02',kind='questions'),headers=h).status_code==400

def test_invalid_period_and_empty_record(app):
    c,h=account(app,'alice')
    data=record();data.update(kind='free',end='2026-10-01')
    assert c.post('/api/reflections',json=data,headers=h).status_code==400
    data=record();data.update(keep='',problem='',attempt='')
    assert c.post('/api/reflections',json=data,headers=h).status_code==400

def test_login_rate_limit(app):
    c=app.test_client();h={'X-CSRF-Token':c.get('/api/session').json['csrf']}
    for _ in range(10):
        assert c.post('/api/auth/login',json=dict(username='unknown',password='wrong'),headers=h).status_code==401
    assert c.post('/api/auth/login',json=dict(username='unknown',password='wrong'),headers=h).status_code==429


def test_template_snapshot_and_weekly_citation(app):
    c,h=account(app,'alice')
    b,j=account(app,'bob')
    field=dict(id='mood',label='기분',type='select',options=['좋음','보통'])
    library=dict(templates=[dict(id='study',name='학습',fields=[field])],defaults={'daily':'study'})
    assert c.put('/api/templates',json=library,headers=h).status_code==200
    settings=dict(week_start=2,cadence='daily',questions='manual',fields=[])
    assert c.put('/api/settings',json=settings,headers=h).json['user']['settings']['library']==library
    daily=record() | dict(extras=[field | dict(value='좋음')],template_name='학습')
    source=c.post('/api/reflections',json=daily,headers=h).json['item']
    weekly=dict(kind='weekly',start=daily['start'],keep='인용',citations=[source['id']])
    assert c.post('/api/reflections',json=weekly,headers=h).json['item']['citations']==[source['id']]
    assert b.post('/api/reflections',json=weekly,headers=j).status_code==404
    assert c.post('/api/reflections',json=weekly | dict(start='2026-10-01'),headers=h).status_code==400
    assert c.put('/api/templates',json=dict(templates=[],defaults={}),headers=h).status_code==200
    old=next(r for r in c.get('/api/reflections').json['items'] if r['id']==source['id'])
    assert old['extras']==daily['extras'] and old['template_name']=='학습'


@pytest.mark.parametrize('kind', ['analysis', 'questions'])
def test_independent_template_answers_reach_ai(app, monkeypatch, kind):
    import json
    from unittest.mock import patch
    from google import genai

    client, headers = account(app, 'alice')
    field = dict(id='location', label='집중한 장소', type='select', options=['집', '도서관'])
    reflection = dict(kind='daily', start='2026-11-02', template_name='집중 일지', uses_kpt=False)
    endpoint = '/api/reflections'
    for invalid in ['', '학교']:
        body = reflection | dict(extras=[field | dict(value=invalid)])
        assert client.post(endpoint, json=body, headers=headers).status_code == 400
    body = reflection | dict(extras=[field | dict(value='도서관')])
    saved = client.post(endpoint, json=body, headers=headers).json['item']
    assert saved['uses_kpt'] is False and saved['keep'] == ''
    assert client.get(endpoint).json['items'][0]['extras'] == body['extras']

    monkeypatch.setenv('GEMINI_API_KEY', 'test-key')
    monkeypatch.setenv('GEMINI_MODEL', 'test-model')
    payload = dict(questions=[dict(text='장소가 도움이 되었나요?', reflection_ids=[saved['id']])]) if kind == 'questions' else dict(
        summary='도서관에서 집중함', strengths=[], improvements=[], suggested_goals=[])
    request = dict(kind=kind, start=body['start'], end=body['start'])
    with patch.object(genai, 'Client') as provider:
        generate = provider.return_value.__enter__.return_value.models.generate_content
        generate.return_value.text = json.dumps(payload)
        assert client.post('/api/ai', json=request, headers=headers).status_code == 200
        prompt = generate.call_args.kwargs['contents']
        row = json.loads(prompt.split('입력 데이터: ', 1)[1])['reflections'][0]
        assert row['answers'] == [dict(label='집중한 장소', value='도서관')]
        assert row['template_name'] == '집중 일지' and 'keep' not in row
        assert client.post('/api/ai', json=request, headers=headers).json['cached']
        changed = body | dict(extras=[field | dict(value='집')])
        assert client.put(f"{endpoint}/{saved['id']}", json=changed, headers=headers).status_code == 200
        assert client.get('/api/analyses').json['items'][0]['stale']


def test_goal_days_effect_and_continuation(app):
    c,h=account(app,'alice')
    b,j=account(app,'bob')
    source=c.post('/api/reflections',json=record(),headers=h).json['item']
    goal=dict(start='2026-11-02',end='2026-11-08',content='행 수 비교',target=3,
              reflection_id=source['id'],status='partial',effect='helpful')
    original=c.post('/api/goals',json=goal,headers=h).json['item']
    path='/api/goals/'+str(original['id'])+'/practice'
    day=dict(day='2026-11-03',practiced=True)
    assert b.put(path,json=day,headers=j).status_code==404
    for _ in range(2):
        assert c.put(path,json=day,headers=h).json['item']['practice_days']==[day['day']]
    assert c.put(path,json=day | dict(day='2026-11-09'),headers=h).status_code==400
    follow=dict(content='두 번 비교하기',target=2,start='2026-11-09',end='2026-11-15',parent_id=original['id'])
    assert b.post('/api/goals',json=follow,headers=j).status_code==404
    child=c.post('/api/goals',json=follow,headers=h).json['item']
    assert child['reflection_id']==source['id'] and child['practice_days']==[] and child['effect'] is None
    assert c.post('/api/goals',json=follow,headers=h).status_code==400
    old=next(g for g in c.get('/api/goals').json['items'] if g['id']==original['id'])
    assert old['closed'] and old['effect']=='helpful' and old['target']==3


def test_comparison_record_alone_does_not_consume_ai_budget(app):
    from app import AIUsage

    client, headers = account(app, 'alice')
    client.post('/api/reflections', json=record(), headers=headers)
    response = client.post('/api/ai', json={
        'kind': 'analysis', 'start': '2026-11-03', 'end': '2026-11-03'
    }, headers=headers)

    assert response.status_code == 400
    assert '선택한 기간' in response.json['error']
    with app.app_context():
        assert db.session.query(AIUsage).count() == 0


def test_daily_uses_anchor_even_if_end_field_contains_old_date(app):
    client, headers = account(app, 'alice')
    data = record()
    data.update(start='2026-11-04', end='2026-11-01')
    response = client.post('/api/reflections', json=data, headers=headers)

    assert response.status_code == 200
    assert response.json['item']['start'] == response.json['item']['end'] == '2026-11-04'
