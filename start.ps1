$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (Test-Path '.local\pgdata\PG_VERSION') {
    $env:Path = (Resolve-Path '.local\pgsql\bin').Path + ';' + $env:Path
    & '.venv\Scripts\python.exe' 'scripts\local_database.py'
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
& '.venv\Scripts\python.exe' -m flask --app app:create_app db upgrade
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& '.venv\Scripts\python.exe' app.py
