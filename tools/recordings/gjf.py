import sys,numpy as np,librosa,soundfile as sf,json
f=sys.argv[1];y,sr=sf.read(f,dtype='float32')
if y.ndim>1:y=y.mean(1)
y=librosa.resample(y,orig_sr=sr,target_sr=22050,res_type='polyphase');h=128
f0=librosa.yin(y,fmin=75,fmax=1400,sr=22050,frame_length=1024,hop_length=h)
r=librosa.feature.rms(y=y,frame_length=1024,hop_length=h)[0];db=20*np.log10(r/r.max()+1e-6)
on=librosa.onset.onset_detect(y=y,sr=22050,hop_length=h,backtrack=False)
m=librosa.hz_to_midi(f0);n=min(len(m),len(db));m=m[:n];db=db[:n]
np.savez(f.replace('.wav','.npz'),m=m,db=db,on=on)
# expressive events: gradual pitch rise 0.7-2.3 st between onsets
seg=[a for a in list(on)+[n-1]];b=s=v=0
for a,z in zip(seg[:-1],seg[1:]):
    q=m[a+4:z-2];ok=db[a+4:z-2]>-35;q=q[ok]
    if len(q)<20: continue
    from scipy.signal import medfilt
    q=medfilt(q,7);d=np.diff(q)
    if np.abs(d).max()<.45 and .7<q.max()-q[:4].mean()<2.4:b+=1
    if len(q)>60:
        w=q[30:];w=w-np.convolve(w,np.ones(31)/31,'same')
        if .08<np.std(w[16:-16] if len(w)>40 else w)<.4:v+=1
print(json.dumps([f.split('/')[-1],round(len(y)/22050,1),len(on),b,v,round(float(np.median(m[db>-30])),1),round(float(np.percentile(m[db>-30],2)),1),round(float(np.percentile(m[db>-30],98)),1),round(float(np.mean(db<-40)),2)]))
