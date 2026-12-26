import numpy as np, glob, os, random
from PIL import Image, ImageDraw, ImageFont

FONTP='/System/Library/AssetsV2/PreinstalledAssetsV2/InstallWithOs/com_apple_MobileAsset_Font7/ef9c121249635b32dd48da4e2e7030efd3e48327.asset/AssetData/Xingkai.ttc'
F=120; W,H=1280,720
font=ImageFont.truetype(FONTP,F,index=0)
random.seed(5)

circ=[(372,382),(427,425),(485,467),(540,512)]
squa=[(650,295),(702,335),(757,377),(812,412)]
rows=[(0,"晨祷 背条"),(1,"答复 三遍")]
CH=24.0; GAP_ABOVE=15.0
layers=[]
for ri,text in rows:
    c,s=circ[ri],squa[ri]
    y0c,y0s=c[1]+50,s[1]+50
    slope=(y0s-y0c)/(s[0]-c[0])
    th=np.arctan(slope)
    ux,uy=np.cos(th),np.sin(th)
    nx,ny=-uy,ux
    start=np.array([c[0]+48.0,y0c+slope*48.0])-np.array([nx,ny])*GAP_ABOVE
    d=0.0
    for ch in text:
        adv=CH*1.2
        if ch==' ': d+=adv*0.55; continue
        pos=start+np.array([ux,uy])*d
        img=Image.new('L',(int(F*1.4),int(F*1.4)),0)
        ImageDraw.Draw(img).text((F*0.7,F*1.28),ch,font=font,fill=255,anchor='ms')
        bb=img.getbbox()
        if not bb: continue
        img=img.crop(bb); w,h=img.size
        sc=CH/h
        g=img.resize((max(1,int(w*sc)),max(1,int(CH)),),Image.LANCZOS) if False else img.resize((max(1,int(w*sc)),max(1,int(CH))),Image.LANCZOS)
        pad=8
        canvas=Image.new('L',(g.size[0]+2*pad,g.size[1]+2*pad),0)
        canvas.paste(g,(pad,pad))
        rot=canvas.rotate(np.degrees(th)+random.uniform(-2.5,2.5),resample=Image.BICUBIC,expand=True)
        a=np.array(rot).astype(np.float32)/255.0
        ys,xs=np.nonzero(a>0.2)
        if len(xs)==0: continue
        bx0,bx1,by0,by1=xs.min(),xs.max(),ys.min(),ys.max()
        lay=dict(a=a[by0:by1+1,bx0:bx1+1])
        lay['x']=int(round(pos[0]-(bx0+bx1)/2.0))
        lay['y']=int(round(pos[1]-by1))
        lay['alpha']=random.uniform(0.82,0.94)
        layers.append(lay)
        d+=adv

def composite(base):
    out=base.copy()
    for L in layers:
        a=L['a']; y0,x0=L['y'],L['x']; h,w=a.shape
        if y0<0 or x0<0 or y0+h>H or x0+w>W: continue
        al=a[...,None]*L['alpha']
        reg=out[y0:y0+h,x0:x0+w]
        reg*=(1-al*0.86); reg+=(np.array([48.0,48.0,55.0])*al*0.86)
        out[y0:y0+h,x0:x0+w]=reg
    return out

base0=np.asarray(Image.open('/tmp/n4f/f001.png').convert('RGB')).astype(np.float32)
Image.fromarray(np.clip(composite(base0),0,255).astype(np.uint8)).save('/tmp/wo4_preview.png')
fs=sorted(glob.glob('/tmp/n4f/f*.png'))
os.makedirs('/tmp/wo4',exist_ok=True)
for i,f in enumerate(fs):
    b=np.asarray(Image.open(f).convert('RGB')).astype(np.float32)
    Image.fromarray(np.clip(composite(b),0,255).astype(np.uint8)).save(f'/tmp/wo4/f{i:03d}.png')
print('ok',len(fs),len(layers))
