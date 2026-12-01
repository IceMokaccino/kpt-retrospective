"""All reflection boundaries are calendar dates in Asia/Seoul."""
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

def today():
    return datetime.now(ZoneInfo('Asia/Seoul')).date()

def period(kind, anchor, week_start=0):
    if kind == 'daily':
        return anchor, anchor
    if kind != 'weekly' or week_start not in range(7):
        raise ValueError('올바른 분석 주기를 선택하세요.')
    start = anchor - timedelta(days=(anchor.weekday() - week_start) % 7)
    return start, start + timedelta(days=6)

def previous_period(kind, anchor, week_start=0):
    start, _ = period(kind, anchor, week_start)
    return period(kind, start - timedelta(days=1), week_start)
