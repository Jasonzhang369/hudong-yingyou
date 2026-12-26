import subprocess, os

FF = "/tmp/venv2/lib/python3.14/site-packages/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v9.0"
FONT = "/System/Library/Fonts/Supplemental/Songti.ttc"
ROOT = "/Volumes/SSD/豆包/圣女必须自愿"
EP = f"{ROOT}/04_参考视频/成片_分集/第01集_起点"
A = f"{ROOT}/06_音频/第01集"
OUT = f"{ROOT}/04_参考视频/互动分段/第01集"
WALK = f"{OUT}/_walk.mp4"

CLAUDE, BISHOP = "0xF08A2A", "0xB9C0C6"


def draw(t, size, color, x, y, s, e):
    t = t.replace("'", "\\'").replace(":", "\\:")
    return (f"drawtext=fontfile='{FONT}':text='{t}':fontsize={size}"
            f":fontcolor={color}:borderw=2.6:bordercolor=black@0.85"
            f":x={x}:y={y}:enable='between(t,{s:.2f},{e:.2f})'")


def sub(t, color, s, e, size=31):
    return draw(t, size, color, "(w-text_w)/2", "h-70", s, e)


def build(name, dur, src, ss, filters, audio_expr, inputs):
    cmd = [FF, "-hide_banner", "-y", "-ss", f"{ss:.2f}", "-t", f"{dur:.2f}", "-i", src]
    for p in inputs:
        cmd += ["-i", p]
    n = 1 + len(inputs)
    cmd += ["-f", "lavfi", "-t", f"{dur:.2f}", "-i",
            "anoisesrc=color=pink:amplitude=0.0028:sample_rate=48000"]
    if filters:
        cmd += ["-vf", ",".join(filters)]
    expr = audio_expr.replace("@NOISE@", f"[{n}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,lowpass=4200[noise];")
    cmd += ["-filter_complex", expr, "-map", "0:v", "-map", "[aout]",
            "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p",
            "-r", "24", "-c:a", "aac", "-b:a", "192k", "-t", f"{dur:.2f}", f"{OUT}/{name}.mp4"]
    r = subprocess.run(cmd, capture_output=True, text=True)
    print(("OK  " if r.returncode == 0 else "FAIL"), name, f"{dur:.2f}s", r.stderr[-260:] if r.returncode else "")


# 05 汇合（改短）：n5 4.04 + n6 前 2.2 秒
f = [sub("我要一个自己走进容器的圣女。强迫不算数。", BISHOP, 0.02, 3.90),
     sub("所以你得练到那句话自己出嘴。", BISHOP, 3.72, 6.20)]
a = ("[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,atempo=1.13,adelay=100|100[a1];"
     "[2:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,adelay=3850|3850[a2];"
     "@NOISE@[a1][a2][noise]amix=inputs=3:duration=longest:normalize=0,alimiter=limit=0.95[aout]")
build("ep1_05_汇合_v2", 6.24, f"{EP}/base29b.mp4", 20.37, f, a,
      [f"{A}/主教s5.wav", f"{A}/主教s6.wav"])

# 06 他说完就走
f = [sub("现在不考。明天四点五十，祈祷厅。迟到，这节重来。", BISHOP, 0.30, 5.20)]
a = ("[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,atempo=1.12,adelay=300|300[a1];"
     "@NOISE@[a1][noise]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.95[aout]")
build("ep1_06_说完就走", 7.00, WALK, 0.0, f, a, [f"{A}/主教_现在不考_终.wav"])

# 07 桌面刻痕 + 她的问题
f = [sub("……哪一句。", CLAUDE, 0.06, 1.00)]
a = ("[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,adelay=120|120[a1];"
     "@NOISE@[a1][noise]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.95[aout]")
build("ep1_07_刻痕_哪一句", 1.84, f"{EP}/base29b.mp4", 26.61, f, a, [f"{A}/克劳德s7.wav"])
