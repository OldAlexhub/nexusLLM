"""Draw the manuscript and briefing panels from raw-derived CSV files."""
from pathlib import Path
import os,csv,json,statistics as s
os.environ.setdefault('OPENBLAS_NUM_THREADS','1')
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.ticker import MaxNLocator
a=Path(__file__).resolve().parents[1]
t=a/'tables/MOHAMEDGAD'
def rows(p):
    with p.open(encoding='utf-8-sig') as f:return list(csv.DictReader(f))
def export(fig,name):
    for ext in ('pdf','png'):
        fig.savefig(a/'figures'/(name+'.'+ext),dpi=235,bbox_inches='tight',pad_inches=.07)
    plt.close(fig)
ink='#162f47';sea='#087669';rust='#b84b23';slate='#607488'
plt.rcParams.update({'font.family':'DejaVu Sans','font.size':9.5,'text.color':ink,'axes.labelcolor':ink,'xtick.color':ink,'ytick.color':ink,'axes.spines.top':False,'axes.spines.right':False,'axes.edgecolor':'#92a4b1','pdf.fonttype':42})
def decorate(ax,title):
    ax.set_title(title,loc='left',weight='bold',fontsize=10,pad=12)
    ax.grid(axis='y',color='#dde6eb',lw=.8);ax.set_axisbelow(True);ax.tick_params(length=0,pad=5)
def main():
    p=rows(t/'paired.csv');cache=rows(t.parent/'cache.csv')
    fig,axs=plt.subplots(1,2,figsize=(7.2,2.55),layout='constrained',sharey=True)
    for ax,task,label in zip(axs,['hello','confirm'],['A   Greeting','B   Supplier']):
        data=[x for x in p if x['task']==task]
        for i,x in enumerate(data):
            ax.plot([j+.023*(i-2) for j in range(3)],[float(x[k]) for k in ['lru','decay','mapped']],lw=.9,color='#a0b1c3',zorder=1)
        for j,(k,c) in enumerate(zip(['lru','decay','mapped'],[slate,sea,rust])):
            vals=[float(x[k]) for x in data]
            ax.scatter([j+.023*(i-2) for i in range(len(vals))],vals,s=27,ec='white',lw=.6,c=c,zorder=2)
            ax.hlines(s.median(vals),j-.18,j+.18,color=ink,linewidth=2,zorder=3)
        ax.set_xticks([0,1,2],['LRU','Decay','Mapped']);ax.set_xlim(-.42,2.42);decorate(ax,label)
    axs[0].set_ylabel('Decode (tokens/s)')
    export(fig,'paired')
    fig,ax=plt.subplots(figsize=(7.1,2.6),layout='constrained')
    caps=sorted({int(x['slots']) for x in cache})
    for i,(k,label,c) in enumerate(zip(['lru','decay','adaptive','offline'],['LRU','Decay','Layer-adjusted','Offline'],[slate,sea,rust,ink])):
        obs=[next(x for x in cache if x['task']=='hello128' and x['policy']==k and int(x['slots'])==n) for n in caps]
        vals=[100*int(x['hits'])/int(x['requests']) for x in obs]
        bars=ax.bar([j+.195*(i-1.5) for j in range(len(vals))],vals,width=.18,color=c,label=label)
        ax.bar_label(bars,fmt='%.1f',padding=3,fontsize=8)
    ax.set_xticks(range(len(caps)),[str(n)+' slots' for n in caps])
    ax.set_ylabel('Decode hit rate (%)');ax.set_ylim(0,100);ax.yaxis.set_major_locator(MaxNLocator(5))
    ax.legend(frameon=False,ncol=4,loc='upper center',bbox_to_anchor=(.5,1.21))
    ax.grid(axis='y',color='#dde6eb');ax.set_axisbelow(True)
    export(fig,'replay')
    reuse=rows(t/'reuse.csv')
    fig,axs=plt.subplots(1,2,figsize=(7.25,2.5),layout='constrained')
    groups=[[x for x in reuse if int(x['ctx'])==n] for n in sorted({int(x['ctx']) for x in reuse})]
    for ax,key,title,c in zip(axs,['netMs','cpuSaved'],['A   Preparation saved (seconds)','B   Prompt CPU time saved (%)'],[sea,rust]):
        for i,g in enumerate(groups):
            v=[float(x[key])/(1000 if key=='netMs' else 1) for x in g]
            ax.vlines(i,min(v),max(v),color=c,lw=1.5);ax.scatter([i]*len(v),v,ec='white',lw=.6,s=35,c=c);ax.hlines(s.median(v),i-.2,i+.2,color=ink,lw=1.8)
        ax.set_xticks(range(len(groups)),[x[0]['prefix'] for x in groups]);ax.set_xlim(-.45,len(groups)-.55);ax.set_xlabel('Reused tokens');decorate(ax,title)
    axs[0].set_ylim(bottom=0);axs[1].set_ylim(68,101)
    export(fig,'prefix')
if __name__=='__main__':main()
