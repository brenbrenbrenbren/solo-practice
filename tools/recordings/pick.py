import json,numpy as np,collections
P=np.array([6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88]);Q=np.array([6.33,2.68,3.52,5.38,2.6,3.53,2.54,4.75,3.98,2.69,3.34,3.17])
from scipy.signal import medfilt
N='C C# D Eb E F F# G Ab A Bb B'.split();R=[]
for l in open('/tmp/gj/all.jsonl'):
    f,d,no,b,v,med,lo,hi,sil=json.loads(l);z=np.load('/tmp/gj/'+f.replace('.wav','.npz'));m,db,on=z['m'],z['db'],z['on'];dt=128/22050
    seg=[*on,len(m)-1];notes=[];ev=[]
    for a,e in zip(seg[:-1],seg[1:]):
        if (e-a)*dt<.05: continue
        q=m[a+3:e-1];g=db[a+3:e-1]>-32;q=q[g]
        if len(q)<8: continue
        q=medfilt(q,5);s=np.median(q[:6]);end=np.median(q[-6:]);med_=np.median(q)
        k='';jump=np.abs(np.diff(q)).max()
        if jump<.5 and len(q)>16:
            if .7<np.percentile(q,95)-s<2.4: k='bend'
            elif .8<s-end<4: k='down'
            elif 2.4<=end-s<6 : k='slide'
            elif len(q)>70:
                w=q[30:]-np.median(q[30:]);k='vib' if .1<w.std()<.4 and abs(w).max()<1 else ''
        notes.append((a*dt,(e-a)*dt,med_ if k!='bend' else np.percentile(q,90)));ev.append((a*dt,k)) if k else 0
    if not notes: continue
    h=np.zeros(12)
    for t,L,p in notes: h[int(round(p))%12]+=min(L,1)
    s=[(np.corrcoef(np.roll(x,k),h)[0,1],k,'m' if x is Q else '') for k in range(12) for x in(P,Q)];s.sort(reverse=True)
    c=collections.Counter(k for _,k in ev);frac=np.mean([abs(p-round(p))<.25 for *_,p in notes])
    R.append((c['bend']*1+c['slide']*1.5+c['vib']+c['down']*.5,f,d,round(len(notes)/d,1),dict(c),N[s[0][1]]+s[0][2],round(s[0][0],2),round(frac,2),round(lo),round(hi)))
R.sort(key=lambda r:-r[0]/r[2]**.5)
for r in R[:45]: print(r)
print(len(R),collections.Counter(r[5] for r in R).most_common(12),'secs',sum(r[2] for r in R))
