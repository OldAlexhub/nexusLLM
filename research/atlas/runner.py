"""Host-specific campaign. A successful stage never converts a refusal into a result."""
from lab import *
from importlib.util import find_spec
from campaign_atlas import capacity,compare_standard,wait_for_lock
import models
import build_atlas
import argparse
plan='Inspect Audit Build DiscoverModels AnalyzeTraces Validate Calibrate Benchmark TestCapacity EvaluateIntelligence TestIntegration Optimize TestReuse Analyze'.split()
def command(*args):
    subprocess.run([str(v) for v in args],check=True)
def py(script,*args):command(sys.executable,'-B',script,*args)
def verify_host(expected):
    if HOST!=expected.upper() or HOST not in ('SERVER-OAH','MOHAMEDGAD'):raise ValueError('host mismatch')
    info=json.loads(subprocess.check_output(['powershell.exe','-NoProfile','-File',str(P.parent/'inventory.ps1'),str(home)],encoding='utf8'))
    cpu,model=('12500','OptiPlex 3000') if HOST=='SERVER-OAH' else ('Ultra 9 285','Aurora ACT1250')
    if not (info['host'].upper()==HOST and cpu in info['cpu']['Name'] and model in info['machine']['Model'] and info['media']=='SSD' and sum(x['Capacity'] for x in info['ram'])==32*2**30):
        raise RuntimeError('Hardware outside study cohort')
    return info
def inspect():
    print(HOST,hw['machine']['Model'],hw['cpu']['Name'],hw['disk']['Model'],snap(),s.reason(snap()))
    print({k:bool(shutil.which(k)) for k in ['git','node','Rscript','pdflatex','python']})
    print({k:bool(find_spec(k)) for k in ['numpy','psutil','scipy','matplotlib','docx']})
    print({k:files_for(k)[0].exists() for k in pins},'quota MiB',s.budget//MB)
    print('private loader', (home/'lazy/bin/llama.dll').exists(), 'backend',Path('.nxllm-dev/build/engine-msvc/bin/llama.dll').exists())
def native_stamp():
    return digest([(str(p.relative_to(ROOT.parent)),sha(p)) for p in
        [ROOT/'build_atlas.py',ROOT/'native.py',ROOT/'shards.hpp',ROOT/'prefix.hpp',
         P/'build15.py',P/'adapt.py',P/'build.cmd',*sorted(P.glob('*.hpp'))]])
def build():
    stamp=native_stamp()
    tag=out/'atlas-build.json'
    if tag.exists() and json.loads(tag.read_bytes())==stamp and all((out/v/'atlas.exe').exists() for v in ('direct','standard')) and (home/'calibrate.exe').exists():
        return
    s.space(600*MB);s.ready(1024*MB,6)
    src=Path('.nxllm-dev/src/llama.cpp')
    if not (src/'include/llama.h').is_file() or not Path('.nxllm-dev/build/engine-msvc/bin/llama.dll').is_file():raise FileNotFoundError('prepare b12774 x64 runtime first')
    if not (home/'lazy/bin/llama.dll').exists():
        subprocess.run(['scripts/engine/build-lazy-stream.cmd',src,home/'lazy'],check=True,env=dict(os.environ,NXLLM_BUILD_JOBS='1'))
    if not (home/'calibrate.exe').exists():command(P.parent/'build.cmd',home,'calibrate')
    build_atlas.build('all');write(tag,stamp)
    manifest()
def stage(key):
    path,pin=files_for(key)
    if path.parent!=home/'models':
        s.ready(8*MB,8);p=s.stage(path,180)
        if sha(p)!=pin:raise ValueError('staged digest mismatch')
    get_model(key)
def discover():
    for k in ['dense','sparse']:
        if files_for(k)[0].is_file():stage(k)
    if args.stage_qwen:stage('qmoe')
    models.discover()
def audit():
    py(P.parent/'validate.py');py(P/'validate15.py')
def validate():
    py(ROOT/'analysis/checks.py',HOST)
    py(ROOT/'experiments/validate_live.py')
def calibrate():
    from io_study import experiment
    experiment()
def optimize():
    if not (dest/'precision.json').exists():py(ROOT/'analysis/precision.py')
    if s.reason(snap(),need('sparse','A',0,512)):raise RuntimeError('upstream RAM admission')
    compare_standard()
def integration():
    s.ready(1400*MB,8)
    command('node','scripts/test-postgres.mjs','--script','--import','tsx',ROOT/'integration.mjs')
def panel():
    import quality
    quality.evaluate()
    if any(dest.glob('capacity-256-*.json')) and files_for('qmoe')[0].drive==home.drive:
        from experiments.extension import extend
        extend()
def analyze():
    py(ROOT/'analysis/reduce.py',HOST)
    py(ROOT/'analysis/dashboard.py')
    if shutil.which('Rscript') and (ROOT/'tables'/HOST/'paired.csv').is_file():command('Rscript',ROOT/'analysis/paired.R',HOST)
def run_stage(name):
    if name=='Inspect':return inspect()
    if name=='Audit':return audit()
    if name=='AnalyzeTraces':return py(ROOT/'analysis/traces.py')
    if name=='Analyze':return analyze()
    if name=='GeneratePaper':return py(ROOT/'scripts/publish.py')
    guard()
    if name=='Endurance':return py(ROOT/'experiments/stability.py',args.minutes)
    if name=='TestIntegration':
        if args.op in ('All','Resume') and (dest/'integration.json').exists():return
        return integration()
    wait_for_lock(10)
    with exclusive():
        if args.op in ('All','Resume') and name=='Validate' and (dest/'validation.json').exists():
            return py(ROOT/'analysis/checks.py',HOST)
        if name=='TestCapacity':
            if args.stage_qwen:stage('qmoe')
            if files_for('qmoe')[0].drive!=home.drive:raise RuntimeError('stage Qwen on measured SSD first')
            return capacity()
        return dict(Build=build,DiscoverModels=discover,Validate=validate,Calibrate=calibrate,Benchmark=benchmark,Optimize=optimize,TestReuse=reuse,EvaluateIntelligence=panel)[name]()
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('op',choices=plan+['Endurance','GeneratePaper','All','Resume','DryRun'])
    parser.add_argument('host');parser.add_argument('minutes',type=int);parser.add_argument('--stage-qwen',action='store_true')
    args=parser.parse_args()
    hw=verify_host(args.host)
    if args.op=='DryRun':
        inspect();print('All / Resume:',*plan);sys.exit(0)
    deadline=time.monotonic()+1800
    if args.op in ('All','Resume'):
        import lab
        normal=lab.guard
        def bounded():
            normal()
            if time.monotonic()>deadline:raise TimeoutError('short campaign expired')
        lab.guard=bounded
    failed=[]
    for name in (plan if args.op in ('All','Resume') else [args.op]):
        print(name,flush=True)
        if time.monotonic()>=deadline or s.stop.exists() or (home/'PAUSE').exists():failed.append('stopped');break
        start=time.monotonic()
        try:run_stage(name)
        except Exception as e:
            fail(name,e,{});failed.append(name);print(name,e,flush=True)
            if name=='Build':break
        finally:
            with (dest/'stages.jsonl').open('a') as f:
                print(json.dumps(dict(at=utc(),stage=name,seconds=time.monotonic()-start,host=HOST,returned=name not in failed,quota=s.budget)),file=f)
    if failed:sys.exit('Incomplete: '+', '.join(failed))
