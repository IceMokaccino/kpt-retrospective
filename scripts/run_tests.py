"""Run the suite against the isolated local PostgreSQL test database."""
import os
import subprocess
import sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
if os.name == 'nt':
    os.environ['PATH'] = str(root/'.local/pgsql/bin') + os.pathsep + os.environ['PATH']
password=(root/'.local/pg-password').read_text().strip()
os.environ['TEST_DATABASE_URL']='postgresql+psycopg://postgres:'+password+'@127.0.0.1:55432/kpt_test'
raise SystemExit(subprocess.call([sys.executable,'-m','pytest','-q'],cwd=root))
