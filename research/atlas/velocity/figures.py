import platform,json,csv,math,statistics as st
from pathlib import Path
assert platform.node().upper()=='SERVER-OAH'
from PIL import Image,ImageDraw,ImageFont
def f(sz,bold=False):return ImageFont.truetype('C:/Windows/Fonts/'+('arialbd' if bold else 'arial')+'.ttf',sz)
def data(key):return list(csv.DictReader(open(key+'.csv',encoding='utf8')))
navy='#15314a';teal='#00766d';rust='#ac5128';sky='#4776a3';slate='#587182';ice='#edf3f6'
def card(num,title,unit,labels,values,note,colors=None,dec=2):
 im=Image.new('RGB',(1800,640),'white');d=ImageDraw.Draw(im)
 d.text((18,8),f'{num:02}   /   ATLAS VELOCITY',font=f(26,True),fill=teal)
 d.text((18,52),title,font=f(50,True),fill=navy)
 d.text((1778,95),unit,font=f(29),anchor='rs',fill=slate)
 d.line((18,128,1778,128),fill='#b8cbd3',width=3)
 space=405/len(labels);scale=1065/max(max(values),1e-10)
 for i,(lab,v) in enumerate(zip(labels,values)):
  y=int(143+(i+.5)*space)
  d.text((18,y),lab,font=f(32),anchor='lm',fill=navy)
  x=493;h=min(24,int(space*.31))
  d.rectangle((x,y-h,1558,y+h),fill=ice)
  if v>0:d.rectangle((x,y-h,x+int(scale*v),y+h),fill=colors[i] if colors else (teal if v==min(values) else sky))
  d.text((1775,y),f'{v:,.{dec}f}',font=f(34,True),anchor='rm',fill=navy)
 assert d.textlength(note,font=f(27))<1760,note
 d.text((18,578),note,font=f(27),fill=slate)
 im.save(f'figure{num:02}.png')
def main():
 r={x['tag']:x for x in data('runs')}
 a={x['tag']:x for x in data('requests') if x['frame']=='0'}
 get=lambda k:float(a[k]['firstMs'])/1000
 seg=data('segments')
 times=[sum(float(x['wall_ms']) for x in seg if x['pass']=='1' and int(x['op'])==op)/1000 for op in (29,28,-1,71)]
 values=times+[get('diagnosis')-sum(times)]
 card(1,'Where the first 122 seconds went','Seconds',['Expert matrix segments','Other matrix segments','Expert selection and binding','Flash attention segments','Remaining time'],values,'Each segment can include page waits and synchronization. Boundaries come from native graph callbacks.',[rust,sky,sky,sky,slate],3)
 svg=['<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="440" viewBox="0 0 1100 440"><rect width="1100" height="440" fill="white"/><g font-family="Arial" fill="#15314a"><text x="20" y="35" font-size="24" font-weight="bold">First content on BF16  /  time allocated by category</text>']
 off=0
 for i,(label,v) in enumerate(zip(['Expert matrix','Other matrix','Binding','Flash attention','Remaining'],values)):
  y=70+i*58;x=235+off;w=v*5.8
  svg.append(f'<text x="20" y="{y+20}" font-size="18">{label}</text><rect x="{x}" y="{y}" width="{max(.5,w)}" height="26" fill="{rust if i==0 else teal}"/><text x="1070" y="{y+20}" text-anchor="end" font-size="18">{v:.3f} s</text>');off+=w
 svg.append('<text x="20" y="395" font-size="16">Cumulative categories, grouped across layers. Includes waiting within each segment. See segments.csv.</text></g></svg>')
 Path('LATENCY_WATERFALL.svg').write_text(''.join(svg))
 card(2,'First content on the same two questions','Native seconds',['Sum, earlier mapped','Sum, ordered','Age, earlier mapped','Age, ordered'],[123.814956,get('demand'),122.950442,get('ageDemand')],'One comparison per question. The file cache was left intact. The clock begins after common runtime startup.',[slate,teal,slate,teal])
 if Path('generation.csv').exists():
  z=data('generation')[:3]+(data('long-generation')[:1] if Path('long-generation.csv').exists() else []);labs=[f"Cap {x['cap']}  /  {x['n']} content" for x in z]
  card(3,'Content generation after the first token','Tokens per second',labs,[float(x['postFirstTPS']) for x in z],'Each value uses observed intervals, excluding the first token and the end marker. 64-token case begins a separate session.',[teal]*len(z),3)
  card(5,'Read traffic per useful token','GB per content token',labs,[float(x['GBperToken']) for x in z],'The numerator includes prompt processing and other drive activity. GB denotes one billion bytes.',[sky]*len(z),3)
 card(4,'Tensor payload and working set','GiB',['BF16 tensor data','Installed physical memory','Q4 tensor data','BF16 worker peak'],[61089832960/2**30,32,18550716416/2**30,max(float(v['peakWS']) for v in r.values() if v['tensor']=='61089832960')/2**30],'Worker peak excludes much of the Windows file cache. It cannot establish total model memory use.',[navy,slate,sky,teal])
 t=[r[f'threads{i}'] for i in [1,2,4]]
 card(6,'OLMoE throughput and CPU use','Post-first tokens per second',[str(x['threads'])+' threads  /  '+format(float(x['cores']),'.2f')+' cores' for x in t],[float(x['decodeTPS']) for x in t],'Five fixed requests per worker. Cores are sampled process CPU seconds divided by elapsed seconds.',[sky,teal,navy])
 if Path('grades.csv').exists():
  groups=[[x for x in data('grades') if x['tag'].startswith('grade-'+m+'-') and x['task']!='long'] for m in ['sparse','qmoe']]
  if all(groups):card(7,'Strict answer matching and elapsed time','Percent exact',[f"{l}  /  {st.mean(float(x['seconds']) for x in g):.1f} s per item" for l,g in zip(['OLMoE','Qwen Q4'],groups)],[100*sum(x['passExact']=='True' for x in g)/len(g) for g in groups],'Short-answer tasks only. Unfinished answers receive no credit. The essay is assessed separately.',[sky,teal],1)
 z=data('precision-summary')
 card(8,'Precision and reconstruction cost','Milliseconds for 18 blocks',[x['kind']+'  /  '+format(100*float(x['meanError']),'.2f')+'% error' for x in z],[float(x['unpack'])*1000 for x in z],'Relative held-out vector error. Python packing and reconstruction are microbenchmarks, outside inference.',[sky]*6+[teal],1)
 card(9,'Storage service estimates against observed latency','Seconds',['At active sequential rate','At sustained guard ceiling','Ordered first content','Mapped first content'],[25197.28128/465.47149444,25197.28128/400,get('demand'),get('diagnosis')],'Model assumes 25.20 GB of uncached expert demand. The guard covers all traffic. Neither estimate is a theoretical device limit.',[slate,slate,teal,navy])
 card(10,'Effect of demand scheduling on the sum','Seconds saved vs prior mapped',['First content, one lane','Whole turn, one lane','First content, two lanes','Whole turn, two lanes'],[123.814956-get('demand'),134.044742-float(r['demand']['seconds']),123.814956-get('wave'),134.044742-float(r['wave']['seconds'])],'Whole-turn savings include decode and teardown. The four bars overlap and must not be added.',[teal,teal,sky,sky])
if __name__=='__main__':main()

