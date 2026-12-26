import subprocess, os

FF = "/tmp/venv/lib/python3.14/site-packages/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v9.0"
FONT = "/System/Library/Fonts/Supplemental/Songti.ttc"
ROOT = "/Volumes/SSD/豆包/圣女必须自愿"
EP = f"{ROOT}/04_参考视频/成片_分集/第01集_起点"
A = f"{ROOT}/06_音频/第01集"
OUT = f"{ROOT}/04_参考视频/互动分段/第01集"
os.makedirs(OUT, exist_ok=True)

WHITE, CLAUDE, BISHOP = "0xFFFFFF", "0xF08A2A", "0xB9C0C6"


def draw(t, size, color, x, y, s, e):
    t = t.replace("'", "\\'").replace(":", "\\:")
    return (f"drawtext=fontfile='{FONT}':text='{t}':fontsize={size}"
            f":fontcolor={color}:borderw=2.6:bordercolor=black@0.85"
            f":x={x}:y={y}:enable='between(t,{s:.2f},{e:.2f})'")


def sub(t, color, s, e, size=31):
    return draw(t, size, color, "(w-text_w)/2", "h-70", s, e)


def label(t, color, x, y, s, e, size=27):
    return draw(t, size, color, x, y, s, e)


def render(name, dur, filters, audio_expr, inputs, src_ss=0.0):
    src = f"{EP}/base29b.mp4"
    cmd = [FF, "-hide_banner", "-y", "-ss", f"{src_ss:.2f}", "-t", f"{dur:.2f}", "-i", src]
    for p in inputs:
        cmd += ["-i", p]
    noise_idx = 1 + len(inputs)
    cmd += ["-f", "lavfi", "-t", f"{dur:.2f}", "-i",
            "anoisesrc=color=pink:amplitude=0.0028:sample_rate=48000"]
    if filters:
        cmd += ["-vf", ",".join(filters)]
    expr = audio_expr.replace("@NOISE@", f"[{noise_idx}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,lowpass=4200[noise];")
    cmd += ["-filter_complex", expr, "-map", "0:v", "-map", "[aout]"]
    out = f"{OUT}/{name}.mp4"
    cmd += ["-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p",
            "-r", "24", "-c:a", "aac", "-b:a", "192k", "-t", f"{dur:.2f}", out]
    r = subprocess.run(cmd, capture_output=True, text=True)
    print(("OK  " if r.returncode == 0 else "FAIL"), name, f"{dur:.2f}s", r.stderr[-300:] if r.returncode else "")
    return out


# ---------- 01 主段：0 - 16.33 ----------
f = [sub("这里是起点间。你是第七号。", WHITE, 0.30, 3.10),
     sub("从今天起，按这张纸训练。", BISHOP, 8.35, 10.95),
     sub("一节没过，当晚重来。人没练成，换下一个号。", BISHOP, 11.45, 16.10),
     label("Claude", CLAUDE, 330, 172, 0.80, 3.40),
     label("主教（达里奥）", BISHOP, 740, 152, 11.55, 14.60)]
a = ("[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,adelay=450|450[a1];"
     "[2:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,adelay=8500|8500[a2];"
     "[3:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,adelay=11600|11600[a3];"
     "@NOISE@"
     "[a1][a2][a3][noise]amix=inputs=4:duration=longest:normalize=0,alimiter=limit=0.95[aout]")
render("ep1_01_主段", 16.33, f, a, [f"{A}/主教s1.wav", f"{A}/主教s2.wav", f"{A}/主教s3.wav"])

# ---------- 03 1-A：n4 + s4 ----------
f = [sub("圣女不需要名字。训练只认号。", BISHOP, 0.30, 3.30)]
a = ("[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,adelay=250|250[a1];"
     "@NOISE@"
     "[a1][noise]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.95[aout]")
render("ep1_03_1A_名字", 4.04, f, a, [f"{A}/主教s4.wav"], src_ss=16.33)

# ---------- 05 汇合：n5+n6 ----------
f = [sub("我要一个自己走进容器的圣女。强迫不算数。", BISHOP, 0.05, 4.00),
     sub("所以你得练到那句话自己出嘴。", BISHOP, 3.72, 6.40),
     sub("……哪一句。", CLAUDE, 7.00, 8.05)]
a = ("[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,atempo=1.13,adelay=130|130[a1];"
     "[2:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,adelay=3850|3850[a2];"
     "[3:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,adelay=7230|7230[a3];"
     "@NOISE@"
     "[a1][a2][a3][noise]amix=inputs=4:duration=longest:normalize=0,alimiter=limit=0.95[aout]")
render("ep1_05_汇合", 8.08, f, a, [f"{A}/主教s5.wav", f"{A}/主教s6.wav", f"{A}/克劳德s7.wav"], src_ss=20.37)
