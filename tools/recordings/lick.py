import sys,json,os;sys.path.insert(0,'/tmp')
import numpy as np,librosa,soundfile as sf
from scipy.signal import medfilt
dt=128/22050
def track(f):
    c=f.replace('.wav','.q.npz')
    if os.path.exists(c): z=np.load(c);return z['q'],z['db'],z['P'],float(z['tune'])
    y,sr=sf.read(f,dtype='float32');y=y if y.ndim==1 else y.mean(1)
    y=librosa.resample(y,orig_sr=sr,target_sr=22050,res_type='polyphase');h=128
    f0,vo,_=librosa.pyin(y,fmin=75,fmax=1400,sr=22050,frame_length=1400,hop_length=h,resolution=.05,max_transition_rate=60)
    m=librosa.hz_to_midi(f0);r=librosa.feature.rms(y=y,frame_length=512,hop_length=h)[0];db=20*np.log10(r/np.percentile(r,99)+1e-6)
    n=min(len(m),len(db));m=m[:n];db=db[:n];ok=vo[:n]&(db>-36);tune=np.nanmedian([x-round(x) for x in m[ok]]);q=np.where(ok,m-tune,np.nan)
    env=librosa.onset.onset_strength(y=y,sr=22050,hop_length=h,n_fft=1024,lag=2);on=librosa.util.peak_pick(env,pre_max=6,post_max=6,pre_avg=30,post_avg=30,delta=1.0,wait=9)
    P=np.array([o for o in on if db[min(n-1,o+4):o+10].max(initial=-99)-db[max(0,o-5):max(1,o-1)].min(initial=0)>2.0])
    np.savez(c,q=q,db=db,P=P,tune=tune);return q,db,P,tune
def notes(q,db,P):
    n=len(q);v=~np.isnan(q);x=np.where(v,q,0);x=np.where(v,medfilt(x,5),np.nan);lab=np.where(v,np.round(np.nan_to_num(x)),-1)
    runs=[];s=0;cut=set(int(p) for p in P)
    for k in range(1,n+1):
        if k==n or lab[k]!=lab[s] or k in cut: runs.append([s,k,lab[s],s in cut]);s=k
    # plateaus: >=45ms at one label (or >=30ms right after a pick)
    pl=[];pend=False
    for a,z,p,pk in runs:
        pend=pend or pk
        if p<0:
            continue
        if (z-a)*dt>=.042:
            if pl and pl[-1]['p']==p and not pend and a-pl[-1]['z']<9: pl[-1]['z']=z
            else: pl.append(dict(a=a,z=z,p=int(p),pk=pend))
            pend=False
    out=[]
    for i,b in enumerate(pl):
        o=out[-1] if out else None
        if o and not b['pk'] and b['a']-o['z']<=16:
            A,B=o['cur'],b['p'];w=x[max(0,o['z']-20):b['a']+20];w=w[~np.isnan(w)]
            lo,hi=min(A,B)+.25*abs(B-A),max(A,B)-.25*abs(B-A)
            rise=np.sum((w>lo)&(w<hi))*dt/ .5
            if B>A and B-o['p']<=2 and rise>.045: o['z']=b['z'];o['cur']=B;o['bend']=max(o['bend'],B-o['p']);continue
            if B<A and o['bend'] and B>=o['p'] : o['z']=b['z'];o['cur']=B;o['rel']=1;continue
            te='h' if B>A else 'p'
            if rise>.07 and abs(B-A)>=2: te='/'
            out.append(dict(a=b['a'],z=b['z'],p=B,cur=B,bend=0,rel=0,te=te));continue
        out.append(dict(a=b['a'],z=b['z'],p=b['p'],cur=b['p'],bend=0,rel=0,te=''))
    for o in out:
        c=x[o['a']:o['z']];c=c[~np.isnan(c)];w=c[30:]
        o['vib']=bool(len(w)>45 and .09<np.std(w-np.convolve(np.pad(w,20,'edge'),np.ones(41)/41,'valid')))
        # small expressive curl (quarter-tone) 
        if not o['bend'] and len(c)>20 and .35<np.percentile(c,90)-np.median(c[:8])<.75: o['curl']=1
        prev=[p for p in P if o['a']-14<=p<=o['a']+2]
        o['t']=(prev[-1] if (prev and not o['te']) else o['a'])*dt;o['e']=o['z']*dt
    return out,x
def tempo(N,lo=70,hi=100):
    T=np.array([o['t'] for o in N]);W=np.array([min(1,o['e']-o['t']+.2) for o in N]);W=W/W.sum();B=[]
    for bpm in np.arange(lo,hi,.05):
        b=60/bpm;R=[np.sum(W*np.exp(2j*np.pi*T*k/b)) for k in (1,2,4)];B.append((abs(R[2])+.5*abs(R[1])+.5*abs(R[0]),bpm,np.angle(R[0])/(2*np.pi)*b))
    return max(B)
if __name__=='__main__':
    NM='C C# D Eb E F F# G Ab A Bb B'.split()
    for f in sys.argv[1:]:
        q,db,P,tune=track(f);N,x=notes(q,db,P);s,bpm,ph=tempo(N);b=60/bpm;print('==',f.split('/')[-1],'%.2fbpm score %.2f'%(bpm,s),'len %.1f beats'%(len(q)*dt/b));L='';lb=-1
        for o in N:
            k=(o['t']-ph)/b;br=int(np.floor((k+.12)/4))
            if br!=lb: L+='\n  bar%d:'%br;lb=br
            L+=' %.2f %s%d%s%s%s'%(k-4*br,o['te'],0,'','','') if 0 else ' %.2f:%s%s%d%s%s%s/%.2f'%(k-4*br,o['te'],NM[o['p']%12],o['p']//12-1,'^%d'%o['bend'] if o['bend'] else ('q' if o.get('curl') else ''),'r' if o['rel'] else '','~' if o['vib'] else '',(o['e']-o['t'])/b)
        print(L)
