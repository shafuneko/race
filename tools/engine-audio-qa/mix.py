from pathlib import Path
import json, subprocess, re, os
import numpy as np
from scipy import signal
from scipy.io import wavfile
raw=Path(os.getenv('OUTPUT','qa-audio/raw')); out=Path(os.getenv('MIX_OUTPUT','qa-audio/files')); out.mkdir(exist_ok=True)
meta=json.loads((raw/'metrics.json').read_text()); sr=meta['sr']; eps=1e-12
import base64
def response(folder,mech):
 # as audio.js setIR: the mechanism takes D without its reverberation; renders of older checkouts have only D
 dry=folder/'ir-D_DRY.json'; use=mech and dry.exists(); ir=json.loads((dry if use else folder/'ir-D.json').read_text())
 buf=np.frombuffer(base64.b64decode(ir['b64']),'<i2').astype(float)/32767*ir['scale']*.8*(.85 if use else 1)
 return signal.resample_poly(buf,sr//300,ir['sr']//300)
db=lambda x:float(20*np.log10(max(eps,x)))
def shelf(x):
 # Web Audio lowshelf, slope S=1, fixed 5 dB.
 w=2*np.pi*140/sr; A=10**(5/40); c=np.cos(w); t=np.sqrt(2*A)*np.sin(w)
 b=A*np.array([(A+1)-(A-1)*c+t,2*((A-1)-(A+1)*c),(A+1)-(A-1)*c-t])
 a=[(A+1)+(A-1)*c+t,-2*((A-1)+(A+1)*c),(A+1)+(A-1)*c-t]
 return signal.lfilter(b,a,x,axis=0)
def peak(x,f,q,gain):
 A=10**(gain/40); w=2*np.pi*f/sr; c=np.cos(w); a=np.sin(w)/(2*q)
 return signal.lfilter([1+a*A,-2*c,1-a*A],[1+a/A,-2*c,1-a/A],x,axis=0)
def lp(x,f,q=.5):
 w=2*np.pi*f/sr;c=np.cos(w);a=np.sin(w)/(2*q)
 return signal.lfilter([(1-c)/2,1-c,(1-c)/2],[1+a,-2*c,1-a],x,axis=0)
def measure(x):
 cp=subprocess.run(['ffmpeg','-hide_banner','-f','f32le','-ar',str(sr),'-ac','2','-i','pipe:0','-af','loudnorm=print_format=json','-f','null','-'],input=x.astype('<f4').tobytes(),stderr=subprocess.PIPE,check=True)
 l=json.loads(re.search(r'\{[^{}]*\}',cp.stderr.decode(),re.S)[0]);return float(l['input_i']),float(l['input_tp'])
mixes={}
rows=[(raw,v) for v in meta['variants']]
for folder in (Path(d) for d in os.getenv('BASELINE_OUTPUT','').split(os.pathsep) if d):
 baseline=json.loads((folder/'metrics.json').read_text())
 if baseline['sr']!=sr or baseline['duration']!=meta['duration'] or baseline['steady']!=meta['steady']:
  raise ValueError('Original and revised render metadata differ')
 for v in baseline['variants']:
  if v['model']=='mech':
   rows.append((folder,dict(v,model='base-mech')))
for folder,v in rows:
 sig=np.fromfile(folder/(v['file']+'.f32'),'<f4').reshape((-1,v['nc'])); outside=v['view']=='outside'
 if v.get('studio'):
  x=sig.astype(float)
 else:
  mech=v['nc']==3; ex=sig[:,:2] if mech else np.repeat(sig[:,:1],2,axis=1)
  ex=signal.fftconvolve(ex,response(folder,mech)[:,None],mode='full',axes=0)[:len(ex)]
  if 'transfer' in v:
   h=v['transfer']; dry=sig[:,-1:]
   x=lp(ex,h['exCut'])*h['exLevel']+dry*h['outsideDry']+lp(dry,h['dryCut'],.45)*h['insideDry']
   if h['modeGain']: x=peak(x,h['mode'],1.45,h['modeGain'])
  else:
   x=lp(ex,16000 if outside else 1700)*(1 if outside else .75) + sig[:,-1:]*(1 if outside else (1.8 if mech else 3.2))
   if not outside:x=shelf(x)
 x=lp(x,18000)
 x[:960]*=np.linspace(0,1,960)[:,None];x[-1920:]*=np.linspace(1,0,1920)[:,None]
 v['lufs'],v['truePeakDbtp']=measure(x)
 ref=x[int(2.1*sr):int(3*sr)].mean(axis=1); Y=np.abs(np.fft.rfft(ref*np.hanning(len(ref))))**2
 f=np.fft.rfftfreq(len(ref),1/sr); Y[0]=0
 expected=3600/60*(v['cyl']/2 if v['cyl'] else 2)
 v['firingHz']=expected; v['firingVsNearBandDb']=round(float(10*np.log10((Y[np.abs(f-expected)<3].sum()+eps)/(Y[(np.abs(f-expected)<30)&(np.abs(f-expected)>5)].sum()+eps))),1)
 peaks,_=signal.find_peaks(Y);v['strongestHz']=[round(float(f[j]),1) for j in sorted(peaks,key=lambda j:Y[j],reverse=True)[:5]]
 total=Y.sum();v['bassSharePct']=round(float(100*Y[f<180].sum()/total),1);v['highSharePct']=round(float(100*Y[f>3500].sum()/total),2)
 v['mixStereoDiffDb']=db(np.sqrt(np.mean((x[:,0]-x[:,1])**2))/max(eps,np.sqrt(np.mean(x*x))))
 k=f"{v['label']}-{v['model']}-{v['view']}"
 if k in mixes:raise ValueError(f"Duplicate comparison render: {k}")
 mixes[k]=(x,v)
groups={
 '01-S15-86-720S-outside': [('S15','outside'),('GT86','outside'),('720S','outside')],
 '02-S15-cockpit': [('S15','cockpit')],
 '03-fictional-KAZE-V8-and-rotary': [('V8','outside'),('ROTARY','outside')],
}
models=['classic','base-mech','mech'] if os.getenv('BASELINE_OUTPUT') else ['classic','mech']
for label,sets in groups.items():
 keys=[f'{car}-{m}-{view}' for car,view in sets for m in models]
 if any(k not in mixes for k in keys):continue
 lv=min([-20]+[v['lufs']-v['truePeakDbtp']-2 for _,v in [mixes[k] for k in keys]])
 arr=[]
 for i,k in enumerate(keys):
  if i: arr.append(np.zeros((int((.4 if i%len(models) else .8)*sr),2)))
  x,v=mixes[k];gain=lv-v['lufs'];arr.append(x*10**(gain/20));v['listeningGainDb']=gain;v['listeningTargetLUFS']=lv
 x=np.vstack(arr)
 fn=out/(label+'.mp3')
 subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(sr),'-ac','2','-i','pipe:0','-c:a','libmp3lame','-b:a','128k','-metadata','title='+label+' - each car '+ ' / '.join(models) + ' (game synthesis)',str(fn)],input=x.astype('<f4').tobytes(),check=True)
 print(fn,'target',round(lv,1),'LUFS')
meta['variants']=[v for _,v in rows]
(out/'engine-diagnostics.json').write_text(json.dumps(meta,indent=2))
