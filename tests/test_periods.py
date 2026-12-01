from datetime import date
import pytest
from periods import period, previous_period
from app import validate_settings

def test_wednesday_week_crosses_month():
    assert period('weekly',date(2026,11,2),2)==(date(2026,10,28),date(2026,11,3))

def test_completed_period():
    assert previous_period('weekly',date(2026,11,4),2)==(date(2026,10,28),date(2026,11,3))

def test_daily_year_boundary():
    assert previous_period('daily',date(2026,1,1))==(date(2025,12,31),date(2025,12,31))

@pytest.mark.parametrize('day',range(7))
def test_week_contains_anchor(day):
    anchor=date(2026,11,3)
    start,end=period('weekly',anchor,day)
    assert start<=anchor<=end and (end-start).days==6 and start.weekday()==day

def test_custom_select_requires_choices():
    with pytest.raises(ValueError):
        validate_settings(dict(week_start=0,cadence='daily',questions='off',fields=[dict(label='기분',type='select',options=[])]))

def test_duplicate_custom_ids_rejected():
    f=dict(id='same',label='한줄평',type='short',options=[])
    with pytest.raises(ValueError):
        validate_settings(dict(week_start=0,cadence='weekly',questions='manual',fields=[f,f]))

def test_public_shell_and_csrf_without_database():
    from app import create_app
    app=create_app(dict(TESTING=True,SECRET_KEY='testing'))
    client=app.test_client()
    shell=client.get('/')
    assert shell.status_code==200
    assert "frame-ancestors 'none'" in shell.headers['Content-Security-Policy']
    assert client.get('/api/session').json['user'] is None
    assert client.post('/api/settings',json={}).status_code==403
