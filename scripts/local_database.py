"""Prepare a workspace-local PostgreSQL from the official EDB binary archive."""
import os
import secrets
import subprocess
import zipfile
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
LOCAL=ROOT/'.local'
BIN=LOCAL/'pgsql'/'bin'
DATA=LOCAL/'pgdata'

def run(*args):
    subprocess.run([str(x) for x in args],check=True,creationflags=subprocess.CREATE_NO_WINDOW if os.name=='nt' else 0)

if __name__=='__main__':
    LOCAL.mkdir(exist_ok=True)
    if not (BIN/'pg_ctl.exe').exists():
        with zipfile.ZipFile(LOCAL/'postgresql.zip') as z:
            for item in z.infolist():
                if item.filename.startswith(('pgsql/bin/','pgsql/lib/','pgsql/share/')):
                    target=(LOCAL/item.filename).resolve()
                    if not target.is_relative_to(LOCAL.resolve()): raise ValueError('Invalid archive path')
                    z.extract(item,LOCAL)
    pw=LOCAL/'pg-password'
    if not pw.exists(): pw.write_text(secrets.token_urlsafe(32))
    if not (DATA/'PG_VERSION').exists():
        run(BIN/'initdb.exe','-D',DATA,'-U','postgres','-E','UTF8','--locale=C','-A','scram-sha-256',f'--pwfile={pw}')
        with (DATA/'postgresql.conf').open('a') as f: f.write("\nlisten_addresses = '127.0.0.1'\nport = 55432\n")
    status=subprocess.run([str(BIN/'pg_ctl.exe'),'-D',str(DATA),'status'],capture_output=True)
    if status.returncode: run(BIN/'pg_ctl.exe','-D',DATA,'-l',LOCAL/'postgres.log','-w','start')
    os.environ['PATH'] = str(BIN) + os.pathsep + os.environ['PATH']
    import psycopg
    password=pw.read_text().strip()
    with psycopg.connect(host='127.0.0.1',port=55432,user='postgres',password=password,dbname='postgres',autocommit=True) as conn:
        for name in ('kpt','kpt_test'):
            if not conn.execute('SELECT 1 FROM pg_database WHERE datname=%s',(name,)).fetchone(): conn.execute(f'CREATE DATABASE {name}')
    env=ROOT/'.env'
    if not env.exists():
        env.write_text('SECRET_KEY='+secrets.token_hex(32)+'\nDATABASE_URL=postgresql+psycopg://postgres:'+password+'@127.0.0.1:55432/kpt\nGEMINI_API_KEY=\nGEMINI_MODEL=\nCOOKIE_SECURE=false\n',encoding='utf-8')
    print('Local PostgreSQL is ready on 127.0.0.1:55432. Credentials are stored locally; not printed.')
