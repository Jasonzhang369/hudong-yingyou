#!/usr/bin/env bash
set -euo pipefail

# 第02集门版候选：24.83s 侧门版视频 0.92x -> 26.99s。
# 主教 1.15x / 2.95s 起；完整齐诵 0.92x；20.55s 门合上（慢版约 22.34s）加门 Foley。
# 只生成候选，不覆盖游戏资产。

ROOT="/Volumes/SSD/豆包/圣女必须自愿"
FF="${FF:-/Users/zhangjiazheng/.workbuddy/binaries/python/envs/fastmetal-video/lib/python3.12/site-packages/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v9.0}"

VIDEO="$ROOT/04_参考视频/互动分段/第02集/第02集_主段_字幕版_v3_角色色_修复.mp4"
CHOIR="$ROOT/06_配乐/唱诗班_五人音色/唱诗班_DTW齐诵.wav"
BISHOP="$ROOT/06_音频/第02集/达里奥_背条_模板C_2026-11-24/S2_Darius_背条_全段.wav"
STEPS="$ROOT/06_音频/第01集_失败段/foley_脚步.wav"
DOOR="$ROOT/06_音频/第01集_失败段/foley_门.wav"
GIRL="$ROOT/06_音频/第02集/E2_小女孩_诵声须齐_门后半句.wav"

WAV="$ROOT/06_音频/第02集/_mix/第02集_门版_慢版092_26.99s_v1.wav"
MP4="$ROOT/04_参考视频/互动分段/第02集/第02集_门版_慢版092_26.99s_v1.mp4"

"$FF" -y -hide_banner -loglevel warning \
  -i "$VIDEO" \
  -i "$CHOIR" \
  -i "$BISHOP" \
  -i "$STEPS" \
  -i "$DOOR" \
  -f lavfi -i "aevalsrc=0.22*exp(-t*26)*sin(2*PI*68*t):d=0.24:s=48000" \
  -i "$GIRL" \
  -filter_complex "
    [0:v]setpts=1.0869565*PTS,fps=24,format=yuv420p[v];
    [1:a]aresample=48000,atempo=0.92,pan=stereo|c0=c0|c1=c0,volume=-4.5dB,
         afade=t=out:st=26.55:d=0.44,apad=whole_dur=26.99[c];
    [2:a]aresample=48000,atempo=1.15,pan=stereo|c0=c0|c1=c0,volume=-2dB,
         adelay=2950|2950,apad=whole_dur=26.99[b];
    [3:a]aresample=48000,atrim=0:2.5,atempo=0.92,pan=stereo|c0=c0|c1=c0,volume=-22dB,
         adelay=500|500,apad=whole_dur=26.99[s];
    [4:a]asplit=2[creak][slam];
    [creak]aresample=48000,atrim=0.00:0.30,asetpts=PTS-STARTPTS,atempo=0.92,
         lowpass=f=2600,volume=-8dB,pan=stereo|c0=c0|c1=c0,
         adelay=19570|19570,apad=whole_dur=26.99[dc];
    [slam]aresample=48000,atrim=3.58:4.00,asetpts=PTS-STARTPTS,atempo=0.92,
         lowpass=f=12000,volume=16dB,pan=stereo|c0=c0|c1=c0,
         aecho=0.55:0.22:35|80:0.35|0.2,
         adelay=21980|21980,apad=whole_dur=26.99[ds];
    [5:a]aresample=48000,volume=-4dB,pan=stereo|c0=c0|c1=c0,
         adelay=21970|21970,apad=whole_dur=26.99[th];
    [6:a]aresample=48000,lowpass=f=3000,volume=-6dB,pan=stereo|c0=c0|c1=c0,
         adelay=22510|22510,apad=whole_dur=26.99[g];
    [c][b][s][dc][ds][th][g]amix=inputs=7:duration=longest:normalize=0,
         volume=0.80,alimiter=limit=0.88,atrim=0:26.99[a]
  " \
  -map "[v]" -map "[a]" \
  -c:v libx264 -crf 18 -preset medium -pix_fmt yuv420p -r 24 \
  -c:a aac -b:a 192k -t 26.99 -movflags +faststart "$MP4"

"$FF" -y -hide_banner -loglevel warning \
  -i "$MP4" -vn -ar 48000 -ac 2 -c:a pcm_s16le "$WAV"

echo "WAV: $WAV"
echo "MP4: $MP4"
