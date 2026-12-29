import sys,json,os;sys.path.insert(0,'/tmp')
from build import *;from cab import *
IRP=sys.argv[1];only=sys.argv[2:];O='licks/'
NM='C Db D Eb E F Gb G Ab A Bb B'.split()
S=[('high-cry','train_390',2,2,3,'High cry','Am','Bend the high note up to pitch, let it hang, then fall down the neck without rushing.'),
('low-answer','train_140',0,0,2,'Low answer','Am','Squeeze the minor third a little sharp, somewhere between minor and major, and leave space after it.'),
('push-and-hold','train_060',0,0,2,'Push and hold','F#m','Climb with bends in tune, then hold the last note still and let it sing.'),
('call-and-fall','train_045',1,0,3,'Call and fall','Am','Say a short phrase, stop, then answer it lower. The rests matter as much as the notes.'),
('long-bend-down','train_349',0,1,2,'Long bend, quick fall','Am','Hold a whole-step bend in tune for two beats, then run down cleanly on one hand position.'),
('up-top','test_135',2,3,4,'Conversation up top','Am','Four bars of bends, pull-offs and repeated notes high on the neck. Keep every bend in tune.'),
('sweet-side','train_095',2,3,3,'The sweet side','G','Bend into the long notes and release slowly, so a simple line sounds like singing.')]
A=WN(D+'Tim R Magnatone Super 59 Mkii Ch1 Norm.nam');h=ir(IRP);rng=np.random.default_rng(1)
n=int(.9*48000);room=signal.sosfilt(signal.butter(2,[250,4500],'bp',fs=48000,output='sos'),rng.normal(size=n)*np.exp(-6.9*np.arange(n)/n));room=np.r_[np.zeros(700),room];room/=np.sqrt((room**2).sum())
sh=signal.butter(1,2300,'lp',fs=48000,output='sos')
for id_,c,bar,bt,bars,title,key,teach in S:
    if only and id_ not in only: continue
    r=make(f'/tmp/gj/{c}.wav',bar,bt,bars);x=di(c);x=signal.sosfilt(signal.butter(2,70,'hp',fs=48000,output='sos'),x)*(.3/.2614)
    pad=48000;y=A(np.r_[np.zeros(pad),x,np.zeros(pad)]);y=signal.fftconvolve(y,h)[:len(y)];y=.45*signal.sosfilt(sh,y)+.55*y;y=y+.13*signal.fftconvolve(y,room)[:len(y)]
    a=pad+int(round(r['t0']*48000));L=int(round(r['L']*48000));z=y[a:a+L].copy();k=240;z[:k]*=np.linspace(0,1,k);z[-k:]*=np.linspace(1,0,k)
    w=z[np.convolve(z**2,np.ones(4800)/4800,'same')>1e-3*np.max(z**2)];z*=10**(-20/20)/np.sqrt(np.mean(w**2));pk=abs(z).max();z=z if pk<.97 else np.tanh(z/.97)*.97
    os.makedirs(O+id_,exist_ok=True);sf.write(O+id_+'/lead.wav',z.astype('f4'),48000,subtype='PCM_24')
    b=60/r['bpm'];J=dict(id=id_,title=title,player='GuitarJam dataset guitarist (Julian-br), improvised on a Fender Stratocaster',source='https://huggingface.co/datasets/Julian-br/GuitarJam',clip=c.replace('_','/')+'.wav',clip_start_seconds=round(r['t0'],3),licence='CC0 1.0',
      tempo=round(r['bpm'],2),beats_per_bar=4,bars=bars,key=key,bar_starts=[round(4*b*i,3) for i in range(bars)],length_seconds=round(L/48000,4),
      chords=[key+':4']*bars,chords_note='The recording is guitar alone. One home chord is my suggestion, not what was played.',
      notes=[[n[0],n[1],n[2],n[3],n[4],n[5].strip()] for n in r['notes']],notes_format='[start s, length s, string 0=low E..5=high e, fret, bend semitones, technique]',
      tab_status='DRAFT, worked out from the audio by software. Pitches fit the recording in %.0f%% of sounding frames; strings and frets are a sensible choice, not what the player was seen doing. Bend sizes under a half step are marked as curls. Bar lines are inferred from a very steady tempo, not annotated.'%(100*r['audit']),
      teaches=teach,sound='Direct recording through a neural capture of a Magnatone Super 59 tube amp and a measured Vox cabinet, same settings for every lick')
    json.dump(J,open(O+id_+'/lick.json','w'),indent=1);print(id_,'%.2fs peak %.2f crest %.1f'%(L/48000,abs(z).max(),pk/.1),'audit %.2f'%r['audit'],' '.join('%s%d%s'%('EADGBe'[n[2]],n[3],'^%d'%n[4] if n[4] else '') for n in r['notes']))
