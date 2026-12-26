#!/usr/bin/env bash
set -euo pipefail

# 第02集主段 21.21s 主轨候选 B
# 齐诵：已定稿前半 13.54s；主教：模板 C 全段 1.30x，3.00s 起；脚步：0.50s 起垫底。
# 只生成候选，不覆盖游戏资产。

ROOT="/Volumes/SSD/豆包/圣女必须自愿"
FF="${FF:-/Users/zhangjiazheng/.workbuddy/binaries/python/envs/fastmetal-video/lib/python3.12/site-packages/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v9.0}"

VIDEO="$ROOT/07_游戏/游戏本体/assets/ep2/ep2_01_main.mp4"
CHOIR="$ROOT/06_音频/第02集/E2_唱诗班_齐诵_前半_定稿.wav"
BISHOP="$ROOT/06_音频/第02集/达里奥_背条_模板C_2026-11-24/S2_Darius_背条_全段.wav"
STEPS="$ROOT/06_音频/第01集_失败段/foley_脚步.wav"

WAV="$ROOT/06_音频/第02集/_mix/第02集_主轨B_21.21s_v2.wav"
MP4="$ROOT/04_参考视频/互动分段/第02集/第02集_主段_主轨B_21.21s_v2.mp4"

"$FF" -y -hide_banner -loglevel warning \
  -i "$VIDEO" \
  -i "$CHOIR" \
  -i "$BISHOP" \
  -i "$STEPS" \
  -filter_complex "
    [1:a]aresample=48000,pan=stereo|c0=c0|c1=c0,volume=-4.5dB,
         afade=t=out:st=13.39:d=0.15,apad=whole_dur=21.21[c];
    [2:a]aresample=48000,atempo=1.30,pan=stereo|c0=c0|c1=c0,volume=-2dB,
         adelay=3000|3000,apad=whole_dur=21.21[b];
    [3:a]aresample=48000,atrim=0:2.5,pan=stereo|c0=c0|c1=c0,volume=-22dB,
         adelay=500|500,apad=whole_dur=21.21[s];
    [c][b][s]amix=inputs=3:duration=longest:normalize=0,
         volume=0.80,alimiter=limit=0.85,atrim=0:21.21[a]
  " \
  -map "[a]" -ar 48000 -ac 2 -c:a pcm_s16le "$WAV"

"$FF" -y -hide_banner -loglevel warning \
  -i "$VIDEO" -i "$WAV" \
  -map 0:v:0 -map 1:a:0 \
  -c:v copy -c:a aac -b:a 192k -t 21.21 -movflags +faststart "$MP4"

echo "WAV: $WAV"
echo "MP4: $MP4"
