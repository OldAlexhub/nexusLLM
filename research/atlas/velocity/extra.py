from trials import *
def execute(stage):
 if stage=='hardware':
  import storage
  storage.measure()
  for n in (1,2,4):
   check('compute')
   p=b.ps.Popen([os.environ['VEL_PY'],here/'compute.py'],stdout=b.sp.PIPE,env=dict(os.environ,OPENBLAS_NUM_THREADS=str(n),OMP_NUM_THREADS=str(n),MKL_NUM_THREADS=str(n)),creationflags=b.sp.BELOW_NORMAL_PRIORITY_CLASS|b.sp.CREATE_NO_WINDOW)
   try:
    while p.poll() is None:check('compute');time.sleep(.1)
    assert not p.returncode
    b.s.write(here/f'cpu{n}.json',json.loads(p.stdout.read()))
   finally:
    if p.poll() is None:p.kill()
 else:
  import experiments
  experiments.do(stage)

