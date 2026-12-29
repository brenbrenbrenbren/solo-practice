import sys,json,os;sys.path.insert(0,'/tmp')
from lick import *
OPEN=[40,45,50,55,59,64]
def tab(N):
    # Viterbi over string/fret; cost for moves, bends need plain strings
    opts=[]
    for o in N:
        c=[(s,o['p']-OPEN[s]) for s in range(6) if 0<=o['p']-OPEN[s]<=20 and not(o['bend'] and (s<2 or o['p']-OPEN[s]<3)) and not(o['bend']>1 and s<3)]
        if not c: c=[(s,o['p']-OPEN[s]) for s in range(6) if 0<=o['p']-OPEN[s]<=21]
        opts.append(c)
    D=[{c:(abs(c[1]-7)*.05,None) for c in opts[0]}]
    for i in range(1,len(N)):
        te=N[i]['te'];d={}
        for c in opts[i]:
            b=None
            for p,(e,_) in D[-1].items():
                m=abs(c[1]-p[1]);j=.12*m+(1.2*(m-3) if m>3 else 0)+.15*abs(c[0]-p[0])
                if te and c[0]!=p[0]: j+=4
                if not te and N[i]['p']!=N[i-1]['p'] and c[0]==p[0] and m>3: j+=1
                if c[1]==0: j+=.8
                if b is None or e+j<b[0]: b=(e+j,p)
            b=(b[0]+(.8 if c[1]<4 else 0)+.06*max(0,c[1]-15),b[1]);d[c]=b
        D.append(d)
    c=min(D[-1],key=lambda k:D[-1][k][0]);R=[c]
    for i in range(len(N)-1,0,-1): c=D[i][c][1];R.append(c)
    return R[::-1]
def make(f,bar,beat,bars,lo=70,hi=100):
    q,db,P,tune=track(f);N,x=notes(q,db,P);s,bpm,ph=tempo(N,lo,hi);b=60/bpm;t0=ph+(4*bar+beat)*b;L=4*bars*b
    W=[o for o in N if t0-.06*b*2<=o['t']<t0+L-.05];cross=[o for o in N if o['t']<t0-.12*b and o['e']>t0+.03] ;tail=[o for o in W if o['e']>t0+L+.02]
    T=tab(W);R=[]
    for o,(s_,fr) in zip(W,T): R.append([round(max(0,o['t']-t0),3),round(min(o['e'],t0+L)-max(o['t'],t0),3),s_,fr,o['bend'],{'h':'hammer-on','p':'pull-off','/':'slide'}.get(o['te'],'')+(' vibrato' if o['vib'] else '')+(' release' if o['rel'] else '')+(' quarter-tone curl' if o.get('curl') else '')])
    # audit frame match
    ok=tot=0
    for k in range(int(t0/dt),min(len(q),int((t0+L)/dt))):
        if np.isnan(q[k]) or db[k]<-28: continue
        t=k*dt;hit=[o for o in W+cross if o['a']*dt-.03<=t<=o['e']+.03];tot+=1;ok+=any(o['p']-.6<=q[k]<=o['p']+max(o['bend'],.35)+.6 for o in hit)
    return dict(bpm=bpm,score=s,t0=t0,L=L,notes=R,audit=ok/max(tot,1),cross=len(cross),tail=len(tail),clip=len(q)*dt,tune=tune,W=W)
if __name__=='__main__':
    for a in [('train_390',2,2,3),('train_140',0,0,2),('train_060',0,0,2),('train_045',1,0,3),('train_349',0,1,2),('test_135',2,3,4),('train_095',2,3,3)]:
        r=make(f'/tmp/gj/{a[0]}.wav',*a[1:]);print(a,'%.2f audit %.2f cross %d tail %d t0 %.2f end %.2f clip %.2f'%(r['bpm'],r['audit'],r['cross'],r['tail'],r['t0'],r['t0']+r['L'],r['clip']));print('  ',' '.join('%s%d%s%s'%('EADGBe'[n[2]],n[3],'^%d'%n[4] if n[4] else '',{'hammer-on':'h','pull-off':'p','slide':'/'}.get(n[5].split(' ')[0],'')) for n in r['notes']))
