import subprocess, re, os, glob, wave, numpy as np

FF = "/tmp/venv/lib/python3.14/site-packages/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v9.0"
B = "/Volumes/SSD/豆包/圣女必须自愿/06_音频/第01集"
TARGET = {"主教": -3.0, "克劳德": -8.5}

def run(a):
    return subprocess.run(a, capture_output=True, text=True).stderr

def peak(path):
    m = re.search(r"max_volume: (-?\d+\.?\d*) dB",
                  run([FF, "-hide_banner", "-i", path, "-af", "volumedetect", "-f", "null", "-"]))
    return float(m.group(1)) if m else None

def edges(path, step=0.02, rel=0.08, pad=0.05):
    """只裁掉首尾静音，句内停顿一律保留。"""
    w = wave.open(path); n = w.getnframes(); sr = w.getframerate(); sw = w.getsampwidth()
    d = np.frombuffer(w.readframes(n), dtype=np.int16)
    if w.getnchannels() == 2:
        d = d.reshape(-1, 2).mean(axis=1)
    d = d.astype(np.float64)
    chunk = int(sr * step)
    rms = np.array([np.sqrt((d[i:i+chunk] ** 2).mean()) for i in range(0, len(d), chunk)])
    thr = rms.max() * rel
    voiced = np.where(rms > thr)[0]
    start = max(0.0, voiced[0] * step - pad)
    end = min(len(d) / sr, (voiced[-1] + 1) * step + pad)
    return start, end

for raw in sorted(glob.glob(os.path.join(B, "_raw_*.wav"))):
    name = os.path.basename(raw)[5:-4]
    who = "主教" if name.startswith("主教") else "克劳德"
    p = peak(raw)
    gain = TARGET[who] - p
    tmp = os.path.join(B, f"_g_{name}.wav")
    run([FF, "-hide_banner", "-y", "-i", raw, "-af",
         f"highpass=70, volume={gain:.2f}dB", "-ar", "48000", "-ac", "1", tmp])
    s, e = edges(tmp)
    out = os.path.join(B, f"{name}.wav")
    run([FF, "-hide_banner", "-y", "-i", tmp, "-af",
         f"atrim={s:.3f}:{e:.3f},asetpts=PTS-STARTPTS", "-ar", "48000", "-ac", "1", out])
    print(f"{name:10s} 峰值 {p:6.1f}→{peak(out):6.1f} | 起 {s:.2f}s 止 {e:.2f}s | 时长 {e-s:.2f}s")
