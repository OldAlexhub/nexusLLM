"""Isolated local read workload. Does not contact or modify a running NEXUS service."""
from campaign import *
import sqlite3,statistics as st,threading

def probe(done,values):
    db=sqlite3.connect(':memory:')
    try:
        db.execute('create table thread(id integer primary key, project integer, title text)')
        db.executemany('insert into thread values (?,?,?)',((i,i%32,'synthetic thread '+str(i)) for i in range(4096)))
        db.execute('create index by_project on thread(project,id)')
        db.commit()
        count=0
        while not done.is_set():
            t=time.perf_counter_ns()
            rows=db.execute('select id,title from thread where project=? order by id desc limit 32',(count%32,)).fetchall()
            payload=json.dumps(rows)
            if len(rows)!=32 or not payload:raise RuntimeError('probe failed')
            values.append((time.perf_counter_ns()-t)/1e6);count+=1
            done.wait(.025)
    finally:db.close()

def main():
    out=home/'phase1'
    meta=json.loads((home/'inventory.json').read_bytes())
    files=setup('dense')
    for i in range(3):
        for mode in (['idle','D'] if i%2==0 else ['D','idle']):
            dest=out/f'probe-{i}-{mode}.json'
            if dest.exists():continue
            done=threading.Event();readings=[]
            args=job('dense','D',16,group='responsiveness')
            log=out/f'probe-{i}.nxlg'
            row=dict(host=meta['host'],at=utc(),mode=mode,trial=i)
            try:
                ready(need(args),110)
                thread=threading.Thread(target=probe,args=(done,readings))
                thread.start()
                try:
                    if mode=='D':
                        row['run']=worker(args,files,meta['disk']['Number'],0,45,log)
                        if row['run']['reason']:raise RuntimeError(row['run']['reason'])
                    else:
                        for _ in range(26):
                            if stop.exists():raise RuntimeError('manual stop')
                            time.sleep(.1)
                finally:done.set();thread.join()
                if not readings:raise RuntimeError('missing samples')
                row.update(samples=readings,median=st.median(readings),p95=sorted(readings)[int(.95*len(readings))])
                write(dest,row);print(mode,row['median'],row['p95'],flush=True)
            except RuntimeError as e:
                row['reason']=str(e);write(out/('probe-abort-'+str(time.time_ns())+'.json'),row)
                print(e,flush=True);return
            finally:
                if log.exists():log.unlink()
if __name__=='__main__':
    with exclusive():main()
