import sys;sys.path.insert(0,'/tmp')
from namrun import *;import soundfile as sf,glob
from scipy import signal
D='/home/user/user-tian/NAM_models/';I='/home/user/user-tian/Speaker-Cabinets-IRs/'
def oct(y,sr):
    f,P=signal.welch(y,sr,nperseg=8192);c=[100,200,400,800,1600,2500,3500,5000,8000];v=np.array([10*np.log10(P[(f>q/1.3)&(f<q*1.3)].mean()+1e-20) for q in c]);return v-v[2:4].mean()
def ir(p):
    h,sr=sf.read(p,always_2d=True);h=h[:,0];h=signal.resample_poly(h,48000//300,sr//300) if sr!=48000 else h;h=h[:int(.12*48000)];k=min(960,len(h)//4);h[-k:]*=np.linspace(1,0,k);return h/np.sqrt(np.sum(h**2))
def di(c): x,sr=sf.read(f'/tmp/gj/{c}.wav');x=x if x.ndim==1 else x.mean(1);return signal.resample_poly(x,160,147)
if __name__=='__main__':
    x=np.concatenate([di(c)[:48000*5] for c in('train_390','train_140')]);print('peak',abs(x).max())
    dis=[];mic=[]
    for i in range(1,13):
        for k,L in(('directinput',dis),('micamp',mic)): a,sr=sf.read(f'/tmp/gt/d/P3_music/audio/{k}/{k}_{i:02d}.wav',always_2d=True);L.append(oct(a[:,0],sr))
    T=np.mean(np.array(mic)-np.array(dis),0);print('real amp+mic changes DI by',T.round())
    for n in ('Tim R Magnatone Super 59 Mkii Ch1 Norm',):
        y=WN(D+n+'.nam')(x*.3/abs(x).max())
        for p in sorted(glob.glob(I+'VOX*/*.wav')):
            z=signal.fftconvolve(y,ir(p))[:len(y)];r=oct(z,48000)-oct(x,48000);print('%5.1f'%np.sqrt(np.mean((r-T)[1:]**2)),n[6:32],p.split('/')[-1][:32],r.round(),'crest %.1f'%(abs(z).max()/z.std()))
