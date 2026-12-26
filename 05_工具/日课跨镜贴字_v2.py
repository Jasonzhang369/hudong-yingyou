import numpy as np, glob, os, random, sys, json
from PIL import Image, ImageDraw, ImageFont

FONTP='/System/Library/AssetsV2/PreinstalledAssetsV2/InstallWithOs/com_apple_MobileAsset_Font7/ef9c121249635b32dd48da4e2e7030efd3e48327.asset/AssetData/Xingkai.ttc'
W,H=1280,720
font=ImageFont.truetype(FONTP,120,index=0)   # 粗一档，缩到 24-30px 才立得住

ROWS=["晨祷 背条","答复 三遍","处置 计时","自我 批评"]

def build(shapes, CH, gap_above, start_pad, seed):
    random.seed(seed); layers=[]
    for (c,s),text in zip(shapes,ROWS):
        yl=c[1]+ (s[1]-c[1]) if False else 0
    return layers

def compose(base, shapes, CH, gap_above, start_pad, seed, text_gap=None):
    random.seed(seed)
    out=base.copy()
    for i,((c,s),text) in enumerate(zip(shapes,ROWS)):
        # 朝向：同行的圈与方块都在这条横线之上，方向 = 圈→方块
        slope=(s[1]-c[1])/(s[0]-c[0])
        th=np.arctan(slope)
        off=(s[0]-c[0])*0.0
        # 横线在标记下方约 50px（垂直于线），近似取竖直 52
        line_y_at_c=c[1]+52
        ux,uy=np.cos(th),np.sin(th)
        nx,ny=-uy,ux
        x0=c[0]+start_pad
        y0=line_y_at_c+slope*start_pad
        start_pt=np.array([x0,y0])-np.array([nx,ny])*gap_above
        d=0.0
        for ch in text:
            adv=CH*1.08
            if ch==' ': d+=adv*0.6; continue
            img=Image.new('L',(170,170),0)
            ImageDraw.Draw(img).text((85,155),ch,font=font,fill=255,anchor='ms')
            bb=img.getbbox()
            if not bb: continue
            img=img.crop(bb); w,h=img.size
            g=img.resize((max(1,int(w*CH/h)),max(1,int(CH))),Image.LANCZOS)
            pad=10
            cv=Image.new('L',(g.size[0]+2*pad,g.size[1]+2*pad),0); cv.paste(g,(pad,pad))
            rot=cv.rotate(-np.degrees(th)+random.uniform(-2.2,2.2),resample=Image.BICUBIC,expand=True)
            a=np.array(rot).astype(np.float32)/255.0
            ys,xs=np.nonzero(a>0.2)
            if len(xs)==0: continue
            bx0,bx1,by0,by1=xs.min(),xs.max(),ys.min(),ys.max()
            cur=start_pt+np.array([ux,uy])*d
            px=int(round(cur[0]-(bx0+bx1)/2.0)); py=int(round(cur[1]-by1))
            aa=a[by0:by1+1,bx0:bx1+1]; hh,ww=aa.shape
            if px<0 or py<0 or py+hh>H or px+ww>W: continue
            al=aa[...,None]*random.uniform(0.86,0.96)
            reg=out[py:py+hh,px:px+ww]
            reg*=(1-al*0.86); reg+=(np.array([48.0,48.0,55.0])*al*0.86)
            out[py:py+hh,px:px+ww]=reg
            d+=adv
    return out

N4=[[(372,382),(650,295)],[(427,425),(702,335)],[(485,467),(757,377)],[(540,512),(812,412)]]
N5=[[(435,250),(850,258)],[(428,322),(852,330)],[(424,393),(858,400)],[(427,463),(870,468)]]

def run(frames, shapes, CH, gap, pad, seed, outdir, preview=None):
    os.makedirs(outdir,exist_ok=True)
    for i,f in enumerate(frames):
        b=np.asarray(Image.open(f).convert('RGB')).astype(np.float32)
        o=compose(b,shapes,CH,gap,pad,seed)
        Image.fromarray(np.clip(o,0,255).astype(np.uint8)).save(f'{outdir}/f{i:03d}.png')
        if preview and i==0:
            Image.fromarray(np.clip(o,0,255).astype(np.uint8)).crop((330,220,950,560)).resize((1240,640),Image.LANCZOS).save(preview)

run(sorted(glob.glob('/tmp/n4f/f*.png')), N4, 24, 18, 52, 21, '/tmp/n4t2', '/tmp/prev_n4.png')
run(sorted(glob.glob('/tmp/n5f/f*.png')), N5, 30, 20, 54, 22, '/tmp/n5t', '/tmp/prev_n5.png')
print('done')
