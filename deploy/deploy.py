"""Deploy a tested immutable image on hk; keep the previous container for rollback."""
import fcntl
import json
import os
from pathlib import Path
import subprocess
import sys
import time
import urllib.request
import secrets
import shutil

image = sys.argv[1]
if not image.startswith('crpi-8ziiuyfb132t82h4.cn-guangzhou.personal.cr.aliyuncs.com/zhengjiao-app/posewear:'):
    sys.exit('Unexpected image repository')
home = Path('/opt/posewear')
home.mkdir(mode=0o700,exist_ok=True)
data = home/'data'
data.mkdir(mode=0o700,exist_ok=True)
os.chown(data,1000,1000)
runtime = home/'runtime.env'
if not runtime.exists():
    password = secrets.token_urlsafe(24)
    token = secrets.token_urlsafe(40)
    fd=os.open(runtime,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
    with os.fdopen(fd,'w') as out:
        out.write('ADMIN_PASSWORD='+password+'\nMCP_TOKEN='+token+'\nDATA_DIR=/data\n')
    credentials=home/'initial-credentials.txt'
    fd=os.open(credentials,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
    with os.fdopen(fd,'w') as out:
        out.write('URL: https://yizi.zhengjiao.cc/\nUsername: admin\nPassword: '+password+'\nMCP URL: https://yizi.zhengjiao.cc/mcp\nMCP Token: '+token+'\n')
lock = open(home/'deploy.lock','w')
fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
def run(*args,check=True):
    return subprocess.run(['docker',*args],check=check,capture_output=True,text=True)
def exists(name):
    return run('container','inspect',name,check=False).returncode == 0
run('pull',image)
backup = 'posewear-rollback-'+str(int(time.time()))
old = exists('posewear')
if old:
    info = json.loads(run('inspect','posewear').stdout)[0]
    if info['Config'].get('Labels',{}).get('app') != 'posewear':
        sys.exit('Existing container is not managed by this deployer')
    run('stop','posewear')
    run('rename','posewear',backup)
try:
    if (data/'library.sqlite').exists():
        backup_dir=home/'backups'/backup
        backup_dir.parent.mkdir(mode=0o700,exist_ok=True)
        shutil.copytree(data,backup_dir)
    run('run','-d','--name','posewear','--label','app=posewear','--restart','unless-stopped',
        '--read-only','--tmpfs','/tmp:rw,noexec,nosuid,size=32m','--cap-drop','ALL',
        '--security-opt','no-new-privileges','--memory','384m','--cpus','1',
        '--log-opt','max-size=10m','--log-opt','max-file=3',
        '-e','PUBLIC_ORIGIN=https://yizi.zhengjiao.cc',
        '--env-file',str(runtime),'-v',str(data)+':/data',
        '-p','18787:8080',image)
    revision = image.rsplit(':',1)[1]
    for attempt in range(30):
        try:
            with urllib.request.urlopen('http://127.0.0.1:18787/health',timeout=3) as reply:
                if json.load(reply)['revision'] == revision:
                    break
        except Exception:
            time.sleep(2)
    else:
        raise RuntimeError('Health check timed out')
    with urllib.request.urlopen('http://127.0.0.1:18787/login',timeout=5) as reply:
        if reply.status!=200 or b'loginForm' not in reply.read():
            raise RuntimeError('Login page check failed')
    (home/'deployed-image.txt').write_text(image+'\n')
    print('Deployed '+image)
    if old:
        print('Rollback container: '+backup)
except Exception:
    run('rm','-f','posewear',check=False)
    if old:
        run('rename',backup,'posewear')
        run('start','posewear')
    raise
