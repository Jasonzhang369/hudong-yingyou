import numpy as np, os, random
from PIL import Image, ImageDraw, ImageFont
from collections import deque

BASE='/Volumes/SSD/豆包/圣女必须自愿/02_参考图/首帧/第01集_起点/N02_日课俯拍.png'
FONTP='/System/Library/AssetsV2/PreinstalledAssetsV2/InstallWithOs/com_apple_MobileAsset_Font7/ef9c121249635b32dd48da4e2e7030efd3e48327.asset/AssetData/Xingkai.ttc'
F=170; W,H=1920,1080; FPS=24; DUR_SEC=3.8
random.seed(11)

src=[(620,457.0),(1420,437.6),(605,568.0),(1435,788.5)]; dst=[(0,0),(1,0),(0,1),(1,3)]
A=[];b=[]
for (x,y),(u,v) in zip(src,dst):
    A.append([x,y,1,0,0,0,-u*x,-u*y]); b.append(u)
    A.append([0,0,0,x,y,1,-v*x,-v*y]); b.append(v)
M=np.linalg.solve(np.array(A,float),np.array(b,float)); M=np.append(M,1).reshape(3,3)
Minv=np.linalg.inv(M)
def scr(u,v):
    p=Minv@np.array([u,v,1.0]); return np.array([p[0]/p[2],p[1]/p[2]])

VV=118.0; UU=810.0; CHAR_H=43.0
font=ImageFont.truetype(FONTP,F,index=2)

rows=[(0,"晨祷 背条"),(1,"答复 三遍")]
chars=[]
for ri,text in rows:
    u=0.185
    for ch in text:
        if ch==' ': u+=CHAR_H*0.55/UU; continue
        chars.append([ri,ch,u]); u+=CHAR_H*1.08/UU

def glyph_time_map(ch):
    cw=int(F*1.3); chh=int(F*1.5)
    img=Image.new('L',(cw,chh),0); ImageDraw.Draw(img).text((cw*0.5,chh*0.94),ch,font=font,fill=255,anchor='ms')
    rot=random.uniform(-2.2,2.2)
    img=img.rotate(rot,resample=Image.BICUBIC,center=(cw*0.5,chh*0.7))
    bb=img.getbbox()
    if bb: img=img.crop(bb)
    a=np.array(img).astype(np.float32)/255.0
    m=a>0.25
    ys,xs=np.nonzero(m)
    # 连通域
    lab=np.zeros(m.shape,dtype=np.int32); comps=[]
    for y0,x0 in zip(ys.tolist(),xs.tolist()):
        if lab[y0,x0]: continue
        idx=len(comps)+1; q=deque([(y0,x0)]); lab[y0,x0]=idx; pts=[(y0,x0)]
        while q:
            y,x=q.popleft()
            for dy in (-1,0,1):
                for dx in (-1,0,1):
                    ny,nx=y+dy,x+dx
                    if 0<=ny<m.shape[0] and 0<=nx<m.shape[1] and m[ny,nx] and not lab[ny,nx]:
                        lab[ny,nx]=idx; q.append((ny,nx)); pts.append((ny,nx))
        comps.append(pts)
    comps.sort(key=lambda p: (min(x for y,x in p), min(y for y,x in p)))
    tmap=np.ones(m.shape,dtype=np.float32)
    total=sum(len(p) for p in comps)
    cum=0.0
    for pts in comps:
        share=len(pts)/total
        # BFS 距离场，起点取靠左上的点
        start=min(pts,key=lambda p:(p[1]*1.0+p[0]*0.45))
        depth={start:0}; q=deque([start]); maxd=1
        while q:
            y,x=q.popleft(); d=depth[(y,x)]
            for dy in (-1,0,1):
                for dx in (-1,0,1):
                    ny,nx=y+dy,x+dx
                    if 0<=ny<m.shape[0] and 0<=nx<m.shape[1] and lab[ny,nx]==lab[start] and (ny,nx) not in depth:
                        depth[(ny,nx)]=d+1; maxd=max(maxd,d+1); q.append((ny,nx))
        for (y,x),d in depth.items(): tmap[y,x]=cum+share*(d/maxd)
        cum+=share
    return img, tmap

def affine_box(O,X,Y,w,h):
    ax=(X[0]-O[0])/w; ay=(X[1]-O[1])/w
    bx=(Y[0]-O[0])/h; by=(Y[1]-O[1])/h
    cor=[O,X,Y,X+Y-O]; xs=[c[0] for c in cor]; ys=[c[1] for c in cor]
    x0=max(0,int(np.floor(min(xs))-2)); y0=max(0,int(np.floor(min(ys))-2))
    x1=min(W,int(np.ceil(max(xs))+2)); y1=min(H,int(np.ceil(max(ys))+2))
    A2=np.array([[ax,bx,O[0]-x0],[ay,by,O[1]-y0],[0,0,1]]); Ai=np.linalg.inv(A2)
    return (x0,y0,x1,y1),(Ai[0,0],Ai[0,1],Ai[0,2],Ai[1,0],Ai[1,1],Ai[1,2])

start={0:0.20,1:1.98}; gdur=0.34; gap=0.085
layers=[]
for ri,ch,u in chars:
    n=sum(1 for r,c,uu in chars if r==ri); k=sum(1 for r,c,uu in chars if r==ri and uu<u)
    img,tmap=glyph_time_map(ch)
    w,h=img.size
    sc=CHAR_H*(1+random.uniform(-0.04,0.04))/h
    u1=u+(w/h)*CHAR_H/UU
    vb=ri-0.17+random.uniform(-0.012,0.012); vt=vb-CHAR_H/VV
    O=scr(u,vb-(CHAR_H*(1.0)-CHAR_H*(1+random.uniform(-0.0,0.0)))/VV*0.0)
    O=scr(u,vt); X=scr(u1,vt); Y=scr(u,vt+CHAR_H/VV)
    box,data=affine_box(O,X,Y,w,h)
    size=(box[2]-box[0],box[3]-box[1])
    mask=np.array(img.transform(size,Image.AFFINE,data,resample=Image.BILINEAR)).astype(np.float32)/255.0
    ph=np.array(Image.fromarray(tmap,mode='F').transform(size,Image.AFFINE,data,resample=Image.BILINEAR)).astype(np.float32)
    layers.append(dict(box=box,mask=mask,phase=ph,t=start[ri]+k*(gdur+gap),dur=gdur,
                       strength=random.uniform(0.82,0.93)))

base=np.asarray(Image.open(BASE).convert('RGB')).astype(np.float32)
INK=np.array([48.0,48.0,56.0])
outdir='/tmp/wo2'; os.makedirs(outdir,exist_ok=True)
nf=int(DUR_SEC*FPS)
for f in range(nf):
    t=f/FPS; frame=base.copy()
    for L in layers:
        x0,y0,x1,y1=L['box']
        a=np.clip((t-(L['t']+L['phase']*L['dur']))/0.05,0,1)*L['mask']*L['strength']
        if a.max()<=0: continue
        reg=frame[y0:y1,x0:x1]; reg*=(1-a[...,None]*0.78); reg+=(INK*a[...,None]*0.10)
        frame[y0:y1,x0:x1]=reg
    Image.fromarray(np.clip(frame,0,255).astype(np.uint8)).save(f'{outdir}/f{f:04d}.png')
print('frames',nf,'chars',len(chars))
