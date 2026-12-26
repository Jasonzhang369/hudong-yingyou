"""Generate the 第05集 日课纸 UI still (1280x720).

Geometry is fixed so `nodes_ep5.json` trace config stays valid:
  rule lines : y = 281 / 350 / 421 / 500
  circles    : centre x=431, r=21, y = 254 / 322 / 390 / 470
  boxes      : x 944..980, height 30, same y centres
4th circle centre = (431, 470) -> trace.center (431, 472) with 2px slack.

All soft marks are alpha-blended on an RGB canvas (PIL only blends when the
target image is RGB and Draw(..., "RGBA") is used).
"""
import math
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1280, 720
S = 3
random.seed(20261129)
np.random.seed(20261129)

PAPER_TOP = (246, 236, 217)
PAPER_BOTTOM = (235, 221, 197)
INK = (90, 53, 36)
FONT = "/System/Library/Fonts/Supplemental/Songti.ttc"


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def sc(v):
    return int(round(v * S))


# ---------- paper base ----------
yy, xx = np.mgrid[0:H * S, 0:W * S].astype(np.float32)
t = yy / (H * S - 1)
img = np.zeros((H * S, W * S, 3), dtype=np.float32)
for i in range(3):
    img[:, :, i] = PAPER_TOP[i] + (PAPER_BOTTOM[i] - PAPER_TOP[i]) * t

cx, cy = W * S * 0.42, H * S * 0.32
dist = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / (W * S * 0.9)
img += (np.clip(1.0 - dist, 0, 1) ** 2)[:, :, None] * 7.0

edge = np.minimum(np.minimum(xx, W * S - 1 - xx), np.minimum(yy, H * S - 1 - yy)) / (W * S * 0.5)
img *= (0.94 + 0.06 * np.clip(edge, 0, 1) ** 0.6)[:, :, None]
img += np.random.normal(0, 2.4, (H * S, W * S, 1))

canvas = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), "RGB")

# paper fibres + age spots (composited with their own alpha)
fib = Image.new("RGBA", (W * S, H * S), (0, 0, 0, 0))
fd = ImageDraw.Draw(fib)
for _ in range(2600):
    x, y = random.uniform(0, W * S), random.uniform(0, H * S)
    ln = random.uniform(4, 18) * S / 3
    ang = random.uniform(-0.22, 0.22) + random.choice([0, math.pi / 2])
    fd.line(
        [(x, y), (x + math.cos(ang) * ln, y + math.sin(ang) * ln)],
        fill=(120, 96, 66, random.randint(3, 9)),
        width=1,
    )
canvas = Image.alpha_composite(canvas.convert("RGBA"), fib).convert("RGB")

spots = Image.new("RGBA", (W * S, H * S), (0, 0, 0, 0))
sd = ImageDraw.Draw(spots)
for _ in range(24):
    x, y = random.uniform(0, W * S), random.uniform(0, H * S)
    r = random.uniform(8, 36) * S / 3
    sd.ellipse([x - r, y - r, x + r, y + r], fill=(150, 120, 84, random.randint(3, 8)))
spots = spots.filter(ImageFilter.GaussianBlur(3 * S))
canvas = Image.alpha_composite(canvas.convert("RGBA"), spots).convert("RGB")

draw = ImageDraw.Draw(canvas, "RGBA")  # RGB target + RGBA mode => alpha blending

# ---------- frame ----------
draw.rectangle([sc(26), sc(26), sc(W - 26), sc(H - 26)], outline=INK + (30,), width=max(1, int(0.8 * S)))
draw.rectangle([sc(33), sc(33), sc(W - 33), sc(H - 33)], outline=INK + (14,), width=max(1, int(0.5 * S)))

# ---------- header ----------
try:
    f_title = ImageFont.truetype(FONT, sc(34), index=3)
    f_small = ImageFont.truetype(FONT, sc(19), index=3)
except Exception:
    f_title = f_small = ImageFont.load_default()

draw.text((sc(96), sc(84)), "日 课", font=f_title, fill=INK + (210,))
draw.text((sc(1042), sc(92)), "第七号", font=f_small, fill=INK + (120,))
draw.line([sc(96), sc(150), sc(1184), sc(150)], fill=INK + (38,), width=max(1, int(0.9 * S)))

# ---------- rules ----------
ROWS = [281, 350, 421, 500]
for i, y in enumerate(ROWS):
    draw.line([sc(150), sc(y), sc(1130), sc(y)], fill=INK + (104 if i != 3 else 116,), width=max(1, int(1.2 * S)))

# ---------- circles / boxes ----------
CIRCLE_X, R = 431, 21
CIRCLE_Y = [254, 322, 390, 470]
for y in CIRCLE_Y:
    draw.ellipse(
        [sc(CIRCLE_X - R), sc(y - R), sc(CIRCLE_X + R), sc(y + R)],
        outline=INK + (214,),
        width=max(2, int(2.2 * S)),
    )

BOX_X0, BOX_X1, BOX_H = 944, 980, 30
for y in CIRCLE_Y:
    draw.rectangle(
        [sc(BOX_X0), sc(y - BOX_H / 2), sc(BOX_X1), sc(y + BOX_H / 2)],
        outline=INK + (150,),
        width=max(2, int(1.8 * S)),
    )

# ---------- wooden stamp (bottom right) ----------
shadow = Image.new("RGBA", (W * S, H * S), (0, 0, 0, 0))
ImageDraw.Draw(shadow).rounded_rectangle(
    [sc(1044), sc(600), sc(1198), sc(700)], radius=sc(18), fill=(56, 36, 20, 80)
)
shadow = shadow.filter(ImageFilter.GaussianBlur(7 * S))
canvas = Image.alpha_composite(canvas.convert("RGBA"), shadow).convert("RGB")
draw = ImageDraw.Draw(canvas, "RGBA")


def wood(box, radius, c_top, c_bottom, edge):
    x0, y0, x1, y1 = (sc(v) for v in box)
    grad = Image.new("RGBA", (x1 - x0, y1 - y0))
    gd = ImageDraw.Draw(grad)
    h = y1 - y0
    for i in range(h):
        gd.line([(0, i), (x1 - x0, i)], fill=lerp(c_top, c_bottom, i / max(1, h - 1)) + (255,))
    mask = Image.new("L", grad.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, grad.size[0] - 1, grad.size[1] - 1], radius=sc(radius), fill=255)
    grad.putalpha(mask)
    canvas.paste(grad, (x0, y0), grad)
    draw.rounded_rectangle(
        [x0, y0, x1 - 1, y1 - 1], radius=sc(radius), outline=edge + (255,), width=max(2, int(0.9 * S))
    )


wood((1048, 598, 1194, 690), 15, (156, 108, 65), (108, 72, 43), (74, 47, 27))
wood((1096, 576, 1148, 606), 8, (134, 92, 55), (96, 63, 38), (72, 46, 27))
draw.rounded_rectangle([sc(1068), sc(618), sc(1174), sc(670)], radius=sc(9), outline=(238, 226, 204, 90), width=max(1, int(0.8 * S)))
# a few wood grain lines on the base
for i in range(7):
    y = 606 + i * 11
    draw.line([sc(1056), sc(y), sc(1186), sc(y - 3)], fill=(60, 38, 22, 40), width=max(1, int(0.5 * S)))

# ---------- output ----------
out = canvas.resize((W, H), Image.LANCZOS)
out.save("/Volumes/SSD/豆包/圣女必须自愿/07_游戏/游戏本体/assets/ep5/ep5_daypaper.png")
print("written", out.size)
