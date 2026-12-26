#!/usr/bin/env bash
set -euo pipefail

# 第02集主段修正版：视频 0.92x（已为 23.05s 成品），主教 1.15x，齐诵改为“达里奥说完开始”之后。
# 主教文件末字“开始”约 8.80–9.05s；1.15x 后约 10.60–10.82s（2.95s 起）。
# 齐诵前半文件保留 1.237s 空拍，0.92x 后空拍 1.345s；文件从 9.52s 起，实际出声约 10.87s。
# 只生成候选，不覆盖游戏资产。

ROOT="/Volumes/SSD/豆包/圣女必须自愿"
FF="${FF:-/Users/zhangjiazheng/.workbuddy/binaries/python/envs/fastmetal-video/lib/python3.12/site-packages/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v9.0}"

VIDEO="$ROOT/07_游戏/游戏本体/assets/ep2/ep2_01_main.mp4"
CHOIR="$ROOT/06_音频/第02集/E2_唱诗班_齐诵_前半_定稿.wav"
BISHOP="$ROOT/06_音频/第02集/达里奥_背条_模板C_2026-11-24/S2_Darius_背条_全段.wav"
STEPS="$ROOT/06_音频/第01集_失败段/foley_脚步.wav"

WAV="$ROOT/06_音频/第02集/_mix/第02集_主轨_慢版092_主教115_23.05s_v4_齐诵后置.wav"
MP4="$ROOT/04_参考视频/互动分段/第02集/第02集_主段_慢版092_主教115_23.05s_v4_齐诵后置.mp4"

"$FF" -y -hide_banner -loglevel warning \
  -i "$VIDEO" \
  -i "$CHOIR" \
  -i "$BISHOP" \
  -i "$STEPS" \
  -filter_complex "
    [0:v]fps=24,format=yuv420p[v];
    [1:a]aresample=48000,atempo=0.92,pan=stereo|c0=c0|c1=c0,volume=-4.5dB,
         adelay=10870|10870,afade=t=out:st=22.72:d=0.33,apad=whole_dur=23.05[c];
    [2:a]aresample=48000,atempo=1.15,pan=stereo|c0=c0|c1=c0,volume=-2dB,
         adelay=2950|2950,apad=whole_dur=23.05[b];
    [3:a]aresample=48000,atrim=0:2.5,atempo=0.92,pan=stereo|c0=c0|c1=c0,volume=-22dB,
         adelay=500|500,apad=whole_dur=23.05[s];
    [c][b][s]amix=inputs=3:duration=longest:normalize=0,
         volume=0.80,alimiter=limit=0.85,atrim=0:23.05[a]
  " \
  -map "[v]" -map "[a]" \
  -c:v libx264 -crf 18 -preset medium -pix_fmt yuv420p -r 24 \
  -c:a aac -b:a 192k -t 23.05 -movflags +faststart "$MP4"

"$FF" -y -hide_banner -loglevel warning \
  -i "$MP4" -vn -ar 48000 -ac 2 -c:a pcm_s16le "$WAV"

echo "WAV: $WAV"
echo "MP4: $MP4"
