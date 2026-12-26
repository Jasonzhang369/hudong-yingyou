# 试听样例 / Samples

全部由本模型（`da_fei_yu-e12.ckpt` + `da_fei_yu_e15_s300.pth`）在 32 kHz 下合成，参考音频统一为 `../ref/dafeiyu_ref.wav`（4.35 s），
`seed=42`、`top_k=15`、`top_p=1`、`text_split_method=cut5`。

| 文件 | 时长 | 中位 f0 | 内容 | 用途 |
| --- | --- | --- | --- | --- |
| `sample1.wav` | 4.20 s | 278.4 Hz | 「你好呀，我是大肥鱼。今天也想和你说说话。」 | 短句、自我介绍 |
| `sample2.wav` | 4.92 s | 249.5 Hz | 「什么嘛，这么简单的事情，你居然专门跑来问我。」 | 训练集内文本，音色对照 |
| `sample3.wav` | 10.80 s | 253.8 Hz | 「算了算了，既然你都来了，我当然还是会好好告诉你的。这个答案我大概有把握，不过最好再检查一遍，免得留下小错误。」 | 复句与停顿 |
| `sample4_long.wav` | 13.96 s | 261.2 Hz | 关于海风与远处的两句话 | 长段落（自动切分拼接） |
| `sample5_speed115.wav` | 3.74 s | 283.3 Hz | 同 sample1 文本，`speed_factor=1.15` | 语速控制演示 |

参考音频本身的中位 f0 为 258.2 Hz（p10–p90：203–398 Hz），与以上样例一致，说明音色贴合原声。

## 复现

```bash
python infer.py --text "你好呀，我是大肥鱼。今天也想和你说说话。" --out out.wav --gpt-root /path/to/GPT-SoVITS
```
