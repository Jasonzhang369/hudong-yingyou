import subprocess, sys

FF = "/Users/zhangjiazheng/.workbuddy/binaries/python/envs/fastmetal-video/lib/python3.12/site-packages/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v9.0"
FONT = "/System/Library/Fonts/Supplemental/Songti.ttc"
IN = "/Volumes/SSD/豆包/圣女必须自愿/04_参考视频/互动分段/第02集/第02集_主段_拼接预览_v3_侧门.mp4"
OUT = "/Volumes/SSD/豆包/圣女必须自愿/04_参考视频/互动分段/第02集/第02集_主段_字幕版_v3_角色色.mp4"

if len(sys.argv) >= 3:
    IN, OUT = sys.argv[1], sys.argv[2]

# 人物色表：与 03_视频提示词/字幕规范_角色色.md 保持一致
COLORS = {
    "DARIUS": "0xB9C0C6",   # 达里奥 / 主教，银灰
    "CLAUDE": "0xF08A2A",   # Claude，橙
}

CUES = [
    (5.10, 5.95, "就站那儿。", "DARIUS"),
    (5.95, 7.00, "今日第一节，背条。", "DARIUS"),
    (7.00, 8.20, "错半拍的，带出去，当晚重来。", "DARIUS"),
    (8.20, 8.90, "开始。", "DARIUS"),
]

def draw(text, color, s, e):
    return (f"drawtext=fontfile='{FONT}':text='{text}':fontsize=31"
            f":fontcolor={color}:borderw=2.6:bordercolor=black@0.85"
            f":x=(w-text_w)/2:y=h-70:enable='between(t,{s:.2f},{e:.2f})'")

filters = []
for s, e, text, speaker in CUES:
    # 字色 = 人物色；黑描边
    filters.append(draw(text, COLORS[speaker], s, e))

cmd = [FF, "-hide_banner", "-y", "-i", IN, "-vf", ",".join(filters),
       "-r", "24", "-t", "24.808",
       "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p",
       "-an", "-movflags", "+faststart", OUT]
r = subprocess.run(cmd, capture_output=True, text=True)
print("OK" if r.returncode == 0 else "FAIL")
print(r.stderr[-500:])
sys.exit(r.returncode)
