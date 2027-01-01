"""Fail on inconsistent reported endpoints, task keys, control ranges or paired statistics."""
from pathlib import Path
import json,csv,math,statistics as st,sqlite3,re
root=Path(__file__).resolve().parents[1]
def read(path):return json.loads(path.read_text(encoding='utf-8-sig'))
def rows(path):
    with path.open(encoding='utf-8-sig') as f:return list(csv.DictReader(f))
d=root/'results/MOHAMEDGAD';t=root/'tables/MOHAMEDGAD'
s=read(t/'summary.json')
assert s['rows']==117
assert len(rows(t/'paired.csv'))==10
for z in rows(t/'paired-R.csv'):
    x=s['pairs'][z['task']]['delta']
    for k in ['median','mean','low','high','sd']:assert math.isclose(x[k],float(z[k]),abs_tol=1e-10)
keys={k:v for k,_,v in read(root/'experiments/panel.json')}
with sqlite3.connect(':memory:') as conn:
    conn.execute('create table example (x integer)')
    conn.execute('insert into example values(3),(NULL),(5)')
    assert str(conn.execute('select count(x) from example').fetchone()[0])==keys['sql']
for k,value in dict(math=19*6,python=sum(range(2,9,2)),business=120-75,data=st.median([1,8,12,12,55]),egyptian=9-3,arabic=7+3).items():
    assert str(value)==keys[k]
assert 12==len(keys)
for k in ['dense','sparse','qmoe']:
    trials=sorted([x for x in rows(t/'quality.csv') if x['model']==k],key=lambda x:int(x['index']))
    assert len(trials)==12 and {x['task'] for x in trials}==set(keys)
    spent=correct=timed=0
    for r in trials:
        spent+=float(r['wall'])
        score=int(r['answer'].strip().casefold()==keys[r['task']].casefold())
        assert score==int(r['correct'])
        correct+=score
        if spent<=120:timed+=score
    assert (correct,timed)==(s['quality'][k]['correct'],s['quality'][k]['within120'])
q=read(d/'descriptor-qmoe-ssd.json');original=read(d/'descriptor-qmoe.json')
assert q['tensors']==original['tensors'] and q['pins']==original['pins']
assert len({x['fingerprint'] for x in rows(t/'trials.csv') if x['group']=='capacity'})==1
assert {int(x['cap']) for x in rows(t/'trials.csv') if x['group']=='capacity'}=={256,512,1024}
assert all(x['host']=='MOHAMEDGAD' for x in [read(d/'integration.json'),read(d/'validation.json')])
bib=(root/'bibliography/sources.bib').read_text(encoding='utf-8-sig')
assert re.findall(r'@\w+\{([^,]+),',bib)==[x['key'] for x in read(root/'bibliography/records.json')]
assert len(rows(t/'issue.csv'))==5
assert len(rows(t/'reuse.csv'))==15
for file in root.rglob('*.md'):
    for x in re.findall(r'\]\(([^)]+)\)',file.read_text(encoding='utf-8-sig')):
        if not x.startswith(('https:','http:','#')):assert (file.parent/x).exists(),(file,x)
print('Release audit passed: R, Python, task keys, SQL, Qwen3 payload, digest agreement, bibliography order and local links.')

