import json,numpy as np,torch,torch.nn.functional as F
torch.set_num_threads(4)
class WN:
    def __init__(s,p):
        c=json.load(open(p));s.sr=c.get('sample_rate') or 48000;s.meta=c.get('metadata');w=torch.tensor(c['weights'],dtype=torch.float32);i=0
        def t(*sh):
            nonlocal i
            n=int(np.prod(sh));v=w[i:i+n].view(*sh);i+=n;return v
        s.A=[]
        for a in c['config']['layers']:
            ch,g,k,cs=a['channels'],a['gated'],a['kernel_size'],a['condition_size'];o=ch*(2 if g else 1)
            d={'re':t(ch,a['input_size'],1),'L':[],'g':g,'act':a['activation']}
            for dl in a['dilations']: d['L'].append((dl,k,t(o,ch,k),t(o),t(o,cs,1),t(ch,ch,1),t(ch)))
            d['h']=(t(a['head_size'],ch,1),t(a['head_size']) if a['head_bias'] else None);s.A.append(d)
        s.scale=float(t(1)[0]);assert i==len(w),(i,len(w))
    @torch.no_grad()
    def __call__(s,x):
        x=torch.tensor(np.asarray(x),dtype=torch.float32)[None,None];h=None;y=x
        for a in s.A:
            y=F.conv1d(y,a['re'])
            for dl,k,cw,cb,m,ow,ob in a['L']:
                z=F.conv1d(F.pad(y,((k-1)*dl,0)),cw,cb,dilation=dl)+F.conv1d(x,m)
                if a['g']: c=z.shape[1]//2;z=torch.tanh(z[:,:c])*torch.sigmoid(z[:,c:])
                else: z=torch.tanh(z) if a['act']=='Tanh' else F.relu(z)
                h=z if h is None else h+z
                y=y+F.conv1d(z,ow,ob)
            h=F.conv1d(h,*a['h'])
        return (h[0,0]*s.scale).numpy()
