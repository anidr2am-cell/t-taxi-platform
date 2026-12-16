# Executed via stdin with a JSON string named rates. No sheet access on the server.
import datetime, fcntl, json, os, pathlib, tempfile, subprocess, time

rates = json.loads(rates)
target = pathlib.Path('/srv/tride/downloads/golf-rates-v1.json')
def check(cmd):
    return subprocess.check_output(cmd, timeout=12)
def status():
    return check(['docker','inspect','-f','{{.Image}} {{.State.StartedAt}} {{.State.Running}}',
                  'hanjari-web-web-1','hanjari-web-tunnel-1','tride-prod-frontend'])
def healthy():
    for url in ['https://trider.taxi/api/v1/health','https://gohanjari.com/']:
        check(['curl','-fsS','--max-time','10',url,'-o','/dev/null'])
def replace(data):
    with tempfile.NamedTemporaryFile(dir=target.parent,delete=False) as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
        os.fchmod(f.fileno(),0o644)
    os.replace(f.name,target)
with open('/opt/shared-server/deploy.lock','a') as lock:
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    old = target.read_bytes() if target.exists() else None
    previous = json.loads(old)['rates'] if old else {}
    if previous == rates:
        print('UNCHANGED')
    else:
        before=status()
        healthy()
        if old:
            backup=pathlib.Path('/opt/t-ride/backups/golf-rate-history')
            backup.mkdir(mode=0o700,exist_ok=True)
            (backup/(str(time.time_ns())+'.json')).write_bytes(old)
        data=json.dumps(dict(updated=datetime.datetime.now(datetime.timezone.utc).isoformat(),rates=rates)).encode()
        replace(data)
        try:
            if check(['curl','-fsS','http://127.0.0.1:4101/downloads/golf-rates-v1.json'])!=data:
                raise RuntimeError('Readback mismatch')
            healthy()
            if status()!=before:
                raise RuntimeError('Unexpected container change')
        except Exception:
            if old:
                replace(old)
            else:
                target.unlink()
            raise
        print('UPDATED',sum(pair!=previous.get(name,[None]*4)[i] for name,slots in rates.items() for i,pair in enumerate(slots)))
