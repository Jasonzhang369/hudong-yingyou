import subprocess, os

FF = "/tmp/venv/lib/python3.14/site-packages/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v9.0"
FONT = "/System/Library/Fonts/Supplemental/Songti.ttc"
ROOT = "/Volumes/SSD/豆包/圣女必须自愿"
EP = f"{ROOT}/04_参考视频/成片_分集/第01集_起点"
A = f"{ROOT}/06_音频/第01集"

WHITE = "0xFFFFFF"
CLAUDE = "0xF08A2A"
BISHOP = "0xB9C0C6"

# 新时间轴：让 s6 与 s7 之间留出约 1 秒
SUBS = [
    ("这里是起点间。你是第七号。",            0.30,  3.10, WHITE),
    ("从今天起，按这张纸训练。",                8.35, 10.95, BISHOP),
    ("一节没过，当晚重来。人没练成，换下一个号。", 11.45, 16.10, BISHOP),
    ("我要一个自己走进容器的圣女。强迫不算数。",   20.35, 24.35, BISHOP),
    ("所以你得练到那句话自己出嘴。",            24.10, 26.75, BISHOP),
    ("……哪一句。",                            27.40, 28.42, CLAUDE),
]
LABELS = [
    ("Claude",            0.80,  3.40, CLAUDE, 330, 172, 27),
    ("主教（达里奥）",      11.55, 14.60, BISHOP, 740, 152, 27),
]

def txt(t):
    return t.replace("'", "\\'").replace(":", "\\:").replace(",", "\\,")

def draw(t, size, color, x, y, start, end):
    return (f"drawtext=fontfile='{FONT}':text='{txt(t)}':fontsize={size}"
            f":fontcolor={color}:borderw=2.6:bordercolor=black@0.85"
            f":x={x}:y={y}:enable='between(t,{start:.2f},{end:.2f})'")

vf = []
for t, s, e, c in SUBS:
    vf.append(draw(t, 31, c, "(w-text_w)/2", "h-70", s, e))
for t, s, e, c, x, y, sz in LABELS:
    vf.append(draw(t, sz, c, x, y, s, e))

filters = ",".join(vf)

cmd = [FF, "-hide_banner", "-y",
       "-i", f"{EP}/base29b.mp4",
       "-i", f"{A}/主教s1.wav", "-i", f"{A}/主教s2.wav", "-i", f"{A}/主教s3.wav",
       "-i", f"{A}/主教s5.wav", "-i", f"{A}/主教s6.wav", "-i", f"{A}/克劳德s7.wav",
       "-f", "lavfi", "-t", "28.46", "-i",
       "anoisesrc=color=pink:amplitude=0.0028:sample_rate=48000",
       "-vf", filters,
       "-filter_complex",
       "[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,adelay=450|450[a1];"
       "[2:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,adelay=8500|8500[a2];"
       "[3:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,adelay=11600|11600[a3];"
       "[4:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,atempo=1.13,adelay=20450|20450[a4];"
       "[5:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,adelay=24220|24220[a5];"
       "[6:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,adelay=27620|27620[a6];"
       "[7:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,lowpass=4200,apad=whole_dur=28.46[nz];"
       "[a1][a2][a3][a4][a5][a6][nz]amix=inputs=7:duration=longest:normalize=0,alimiter=limit=0.95[aout]",
       "-map", "0:v", "-map", "[aout]",
       "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p",
       "-c:a", "aac", "-b:a", "192k",
       "-shortest", f"{EP}/第01集_起点_demo_v12.mp4"]

print(subprocess.run(cmd, capture_output=True, text=True).stderr[-400:])
