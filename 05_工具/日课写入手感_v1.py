import numpy as np, os, random
from PIL import Image, ImageDraw, ImageFont

BASE='/Volumes/SSD/豆包/圣女必须自愿/02_参考图/首帧/第01集_起点/N02_日课俯拍.png'
FONT='/System/Library/Fonts/Supplemental/Songti.ttc'
F=150                      # 字形渲染字号（超采样）
W,H=1920,1080
FPS=24; DUR_SEC=3.2
random.seed(7)

src=[(620,457.0),(1420,437.6),(605,568.0),(1435,788.5)]
dst=[(0,0),(1,0),(0,1),(1,3)]
A=[];b=[]
for (x,y),(u,v) in zip(src,dst):
    A.append([x,y,1,0,0,0,-u*x,-u*y]); b.append(u)
    A.append([0,0,0,x,y,1,-v*x,-v*y]); b.append(v)
M=np.linalg.solve(np.array(A,float),np.array(b,float)); M=np.append(M,1).reshape(3,3)
Minv=np.linalg.inv(M)
def scr(u,v):
    p=Minv@np.array([u,v,1.0]); return np.array([p[0]/p[2],p[1]/p[2]])

VV=118.0     # 每行间距（屏幕像素 / 1 个 v 单位）
UU=810.0     # 行长度（屏幕像素 / 1 个 u 单位）
CHAR_H=50.0
font=ImageFont.truetype(FONT,F,index=3)

rows=[(0,"晨祷　背条"),(1,"答复　三遍")]
chars=[]
for ri,text in rows:
    u=0.185
    for ch in text:
        if ch=='　' or ch==' ':
            u+=CHAR_H*0.5/UU; continue
        chars.append((ri,ch,u))
        u+=CHAR_H*0.99/UU

# 时间轴
T_ROW=[0.35,1.85] if False else None
times={}
t_start={0:0.35,1:1.88}
DUR=0.20; GAP=0.13; FADE=0.045
k=0
for ri,text in rows:
    idx=0
    order=[i for i,(r,c,u) in enumerate(chars) if r==ri]
    for n,i in enumerate(order):
        times[i]=t_start[ri]+n*(DUR+GAP)
        idx+=1

def char_layer(ri,ch,uc):
    # canvas
    cw=int(F*1.25); chh=int(F*1.45)
    img=Image.new('L',(cw,chh),0); d=ImageDraw.Draw(img)
    d.text((cw*0.5,chh*0.92),ch,font=font,fill=255,anchor='ms')
    rot=random.uniform(-1.3,1.3)
    img=img.rotate(rot,resample=Image.BICUBIC,center=(cw*0.5,chh*0.7))
    core=Image.new('L',(cw,chh),0)
    # 挤出字形本体，去掉多余旋转空白
    bbox=img.getbbox()
    if bbox: core=img.crop(bbox)
    w,h=core.size
    # 屏幕上的字高
    dv=CHAR_H/VV
    u0=uc; u1=uc+w*CHAR_H*h_ratio/w if False else uc+ (w/h)*CHAR_H/UU
    vb=ri-0.075
    vt=vb-CHAR_H/VV
    O=scr(u0,vt); X=scr(u1,vt); Y=scr(u0,vb)
    return core, O,X,Y,w,h

def affine_box(O,X,Y,w,h):
    ax=(X[0]-O[0])/w; ay=(X[1]-O[1])/w
    bx=(Y[0]-O[0])/h; by=(Y[1]-O[1])/h
    # 字形 y 轴向下，与屏幕一致
    corners=[O, X, Y, X+Y-O]
    xs=[c[0] for c in corners]; ys=[c[1] for c in corners]
    x0=max(0,int(np.floor(min(xs))-2)); y0=max(0,int(np.floor(min(ys))-2))
    x1=min(W,int(np.ceil(max(xs))+2)); y1=min(H,int(np.ceil(max(ys))+2))
    A2=np.array([[ax,bx,O[0]-x0],[ay,by,O[1]-y0],[0,0,1]])
    Ainv=np.linalg.inv(A2)
    data=(Ainv[0,0],Ainv[0,1],Ainv[0,2],Ainv[1,0],Ainv[1,1],Ainv[1,2])
    return (x0,y0,x1,y1), data

layers=[]
for i,(ri,ch,uc) in enumerate(chars):
    core,O,X,Y,w,h=char_layer(ri,ch,uc)
    box,data=affine_box(O,X,Y,w,h)
    size=(box[2]-box[0],box[3]-box[1])
    mask=np.array(core.transform(size,Image.AFFINE,data,resample=Image.BILINEAR)).astype(np.float32)/255.0
    # 相位图（沿字形宽度方向的书写顺序）
    ph=np.repeat(np.linspace(0,1,core.size[0],dtype=np.float32)[None,:],core.size[1],axis=0)
    phimg=Image.fromarray(ph,mode='F')
    phase=np.array(phimg.transform(size,Image.AFFINE,data,resample=Image.BILINEAR)).astype(np.float32)
    strength=random.uniform(0.86,1.0)
    layers.append(dict(box=box,mask=mask,phase=phase,t=times[i],dur=DUR*fetch if False else DUR,strength=strength,ch=ch))

base=np.asarray(Image.open(BASE).convert('RGB')).astype(np.float32)
INK=np.array([44.0,44.0,52.0])
outdir='/tmp/wo'; os.makedirs(outdir,exist_ok=True)
nframes=int(DUR_SEC*FPS)
for f in range(nframes):
    t=f/FPS
    frame=base.copy()
    for L in layers:
        x0,y0,x1,y1=L['box']
        a=(t-(L['t']+L['phase']*L['dur']))/FADE
        a=np.clip(a,0,1)*L['mask']*L['strength']
        if a.max()<=0: continue
        reg=frame[y0:y1,x0:x1]
        reg*= (1-a[...,None]*0.86)
        reg+= (INK*a[...,None]*0.14)
        frame[y0:y1,x0:x1]=reg
    Image.fromarray(np.clip(frame,0,255).astype(np.uint8)).save(f'{outdir}/f{f:04d}.png')
print('frames',nframes,'chars',len(chars))
