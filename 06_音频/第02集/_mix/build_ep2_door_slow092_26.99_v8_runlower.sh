#!/usr/bin/env bash
set -euo pipefail

# 第02集门版 v4：无字幕底片 + 重新对齐的慢版字幕 + 跑进大堂脚步 + 门版音轨。
# 视频：24.83s 侧门版 0.92x -> 26.99s；字幕按人声重排；齐诵 10.87s 起；门 22.29s 合上。

ROOT="/Volumes/SSD/豆包/圣女必须自愿"
cd "$ROOT/04_参考视频/互动分段/第02集"
FF="${FF:-/Users/zhangjiazheng/.workbuddy/binaries/python/envs/fastmetal-video/lib/python3.12/site-packages/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v9.0}"

VIDEO="$ROOT/04_参考视频/互动分段/第02集/第02集_主段_拼接预览_v3_侧门_修复.mp4"
SRT="$ROOT/04_参考视频/互动分段/第02集/第02集_门版_对白字幕_慢版v4.srt"
CHOIR="$ROOT/06_音频/第02集/E2_唱诗班_齐诵_前半_定稿.wav"
BISHOP="$ROOT/06_音频/第02集/达里奥_背条_模板C_2026-11-24/S2_Darius_背条_全段.wav"
RUN="$ROOT/06_音频/第02集/_mix/foley_跑进大堂_fast_26.99s.wav"
DOOR="$ROOT/06_音频/第01集_失败段/foley_门.wav"
GIRL="$ROOT/06_音频/第02集/E2_小女孩_诵声须齐_门后半句.wav"
OFFBEAT="$ROOT/06_音频/第02集/E2_小女孩_错拍起音_诵声须齐.wav"

WAV="$ROOT/06_音频/第02集/_mix/第02集_门版_慢版092_26.99s_v8.wav"
MP4="$ROOT/04_参考视频/互动分段/第02集/第02集_门版_慢版092_26.99s_v8.mp4"

"$FF" -y -hide_banner -loglevel warning \
  -i "$VIDEO" \
  -i "$CHOIR" \
  -i "$BISHOP" \
  -i "$RUN" \
  -i "$DOOR" \
  -f lavfi -i "aevalsrc=0.55*exp(-t*12)*sin(2*PI*58*t):d=0.50:s=48000" \
  -f lavfi -i "anoisesrc=color=white:duration=0.16:sample_rate=48000:amplitude=0.30" \
  -i "$GIRL" \
  -i "$OFFBEAT" \
  -filter_complex "
    [0:v]setpts=1.0869565*PTS,fps=24,
         subtitles=第02集_门版_对白字幕_慢版v4.srt:force_style='FontName=Songti SC,FontSize=24,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=2,Shadow=1,Alignment=2,MarginV=28',
         format=yuv420p[v];
    [1:a]aresample=48000,atempo=0.92,pan=stereo|c0=c0|c1=c0,volume=-4.5dB,
         adelay=10870|10870,afade=t=out:st=17.15:d=0.25,apad=whole_dur=26.99[c];
    [2:a]aresample=48000,atempo=1.15,pan=stereo|c0=c0|c1=c0,volume=-2dB,
         adelay=2950|2950,apad=whole_dur=26.99[b];
    [3:a]aresample=48000,highpass=f=80,pan=stereo|c0=c0|c1=c0,volume=-16dB,
         apad=whole_dur=26.99[f];
    [4:a]aresample=48000,atrim=3.84:4.00,asetpts=PTS-STARTPTS,volume=26dB,
         lowpass=f=12000,pan=stereo|c0=c0|c1=c0,
         adelay=22210|22210[wood];
    [5:a]aresample=48000,volume=-2dB,pan=stereo|c0=c0|c1=c0,
         adelay=22300|22300[low];
    [6:a]aresample=48000,lowpass=f=2800,afade=t=out:st=0.04:d=0.10,volume=-6dB,
         pan=stereo|c0=c0|c1=c0,adelay=22300|22300[nz];
    [wood][low][nz]amix=inputs=3:duration=longest:normalize=0,
         aecho=0.55:0.22:45|105:0.35|0.18,apad=whole_dur=26.99[door];
    [7:a]aresample=48000,lowpass=f=3000,volume=-6dB,pan=stereo|c0=c0|c1=c0,
         adelay=22510|22510,apad=whole_dur=26.99[g];
    [8:a]aresample=48000,volume=-4dB,pan=stereo|c0=c0|c1=c0,
         adelay=15550|15550,apad=whole_dur=26.99[o];
    [c][b][f][door][g][o]amix=inputs=6:duration=longest:normalize=0,
         volume=0.82,alimiter=limit=0.90,atrim=0:26.99[a]
  " \
  -map "[v]" -map "[a]" \
  -c:v libx264 -crf 18 -preset medium -pix_fmt yuv420p -r 24 \
  -c:a aac -b:a 192k -t 26.99 -movflags +faststart "$MP4"

"$FF" -y -hide_banner -loglevel warning \
  -i "$MP4" -vn -ar 48000 -ac 2 -c:a pcm_s16le "$WAV"

echo "WAV: $WAV"
echo "MP4: $MP4"
