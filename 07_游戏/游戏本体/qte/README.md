# 第04集 QTE：固定十二格 · 逐格填充 · 「清除」

> **2026-11-26 口径更新**：项目主策明确要求改为“格子不动、顺时针一格一格填充、按钮上写「清除」、前三格内按是第一结局、之后按是第二结局、12 格走完不按是失败”。  
> 因此 `docs/QTE游戏制作标准_v1.md` 里“十二格旋转 + 第三格刻痕 + 正常零文字”的旧口径**不再用于本实现**；本目录 README 以这次填充/按钮口径为准。  
> 仍然没有修改现有 `app.js`、现有节点或播放器；只交付独立 `qte/` 和接入 diff。

## 文件

| 文件 | 作用 |
|---|---|
| `qte-core.js` | 纯状态机、配置校验、计时/输入边界/暂停恢复/销毁；不碰 DOM |
| `qte-view.js` | SVG 固定十二格、逐格填充、按钮字、指针/键盘输入、无障碍；暴露 `window.SacredQTE.mountRingQTE` |
| `qte.css` | 覆盖层样式、填充态、按钮字、减少动效 |
| `qte-demo.html` | 独立演示页，背景为 `S4-04_last.png`；可试三种结果 |
| `qte-core.test.js` | Node 测试，无第三方依赖；`node qte-core.test.js` |
| `S4-04_last.png` | 演示停帧（从 `03_视频提示词/第04集_首尾帧/` 复制） |
| `screenshots/01…05` | 5 张 1280×720 验收截图 |
| `test-output.txt` | 测试完整输出 |

## 现在的玩法

- 红按钮上的字：**清除**（占位，后续可改）。
- 十二个金属外圈格子**固定不动**，从 12 点钟方向开始，顺时针**一格一格填充**，每格 500ms，6 秒填满。
- 判定：
  - 按下时已填 1–3 格（约 0.2–2.0s） → **第一正常结局** `first`；
  - 按下时已填 4–12 格（约 2.0–6.0s） → **第二正常结局** `second`；
  - 12 格填满仍没按（6.0s） → **失败结局** `miss`。
- 输入保护：开始后 200ms 内输入忽略；一次尝试只接受第一次有效按下。
- 没有“第三格刻痕”、没有旋转环、没有数字/倒计时/滴答/箭头、没有“QTE”字样。
- 失败后重试由播放器发起；QTE 不写存档、不跳剧情。

> 第一/第二窗口的边界按“前三格亮时算第一”实现为 **2000ms**：第 3 格在 1.5s 亮起，第一窗口持续到第 4 格亮起前（2.0s）；第 4–12 格是第二窗口。如果项目最终把边界定在 3 格亮起瞬间或第 6 格，只改 `firstEndMs` 一个数。

## 运行测试

```bash
cd qte
node qte-core.test.js
```

当前结果：**13/13 PASS**。完整输出见 `test-output.txt`。

## 打开演示

直接双击 `qte-demo.html`，或：

```bash
cd qte
python3 -m http.server 8080
# http://127.0.0.1:8080/qte-demo.html
```

参数：

- `?clean=1`：隐藏演示 HUD，只留 1280×720 舞台和 QTE（截图用）。
- `?manual=1`：结果后不自动重开，方便反复验证。
- `?autostart=0`：不自动开始，供自动化脚本调用 `window.__qteDemo.start(...)`。

演示页 `R` 重开。`window.__qteDemo.pause()` / `resume()` 只用于截图冻结，不是播放器契约。

## 验收截图

| 截图 | 状态 |
|---|---|
| [`01_0ms.png`](screenshots/01_0ms.png) | 0 格填充，按钮字「清除」 |
| [`02_1000ms.png`](screenshots/02_1000ms.png) | 2 格填充；仍在第一窗口 |
| [`03_1500ms.png`](screenshots/03_1500ms.png) | 3 格填充；第 3 格亮起，第一窗口 |
| [`04_3000ms.png`](screenshots/04_3000ms.png) | 6 格填充；第二窗口 |
| [`05_6000ms.png`](screenshots/05_6000ms.png) | 12 格填满未按，`miss` 反馈 |

截图均为 1280×720。03 的实际冻结时刻约 1681ms、05 约 6869ms，是等待一帧填充/反馈落定后的画面；判定边界由核心测试单独覆盖。

## 对外接口

```js
const controller = window.SacredQTE.mountRingQTE(mountElement, config, {
  onResult(result, meta) {
    // result: 'first' | 'second' | 'miss'
    // meta: { attempt, elapsedMs, pressedAtMs, firstFailure }
    // firstFailure 只在 attempt=1 且 result='miss' 时为 true
  },
  onFeedback(event) {
    // type: start | mark | press | first | second | miss
  },
});

controller.start({ attempt: 1, showHint: false });
controller.abort();      // 静默销毁，不产生结果
controller.destroy();    // 取消 RAF / 事件 / DOM，不产生结果
controller.getSnapshot();// { state, elapsedMs, filledCount?, result, ... }
```

标准接口之外的 `pause()` / `resume()` 只用于演示页截图冻结；播放器正常接入不需要调用。

## 配置

```json
{
  "type": "ring",
  "durationMs": 6000,
  "segments": 12,
  "markAtMs": 1500,
  "firstEndMs": 2000,
  "inputGuardMs": 200,
  "hitPaddingPx": 48,
  "center": { "x": 488, "y": 344 },
  "radius": 320,
  "bandWidth": 26,
  "gapDeg": 1.2,
  "buttonLabel": "清除",
  "introMs": 150,
  "exitDelayMs": 160,
  "retry": {
    "prerollMs": 700,
    "hintOnFirstFailureOnly": false,
    "hintDurationMs": 0
  }
}
```

- `markAtMs=1500` 是第 3 格亮起/填充里程碑；`firstEndMs=2000` 是第一窗口结束、第二窗口开始。
- `buttonLabel` 是按钮字，当前占位「清除」。
- 没有旋转、没有刻痕；`notchAngleDeg` / `markSegmentBaseAngleDeg` 仅为兼容旧配置保留，当前不用于视觉。

## 实现要点

- 判定时钟：`performance.now()` 只传入 core；core 不读时钟、不读 CSS 动画、不使用 `setInterval`。
- 渲染：`qte-view.js` 用 `requestAnimationFrame` 只做画面；`core.tick(now)` 推进状态；CSS 过渡不参与判定。
- 12 个固定 `.qte-segment`，`data-index` 1..12；按 `elapsedMs / 500` 添加 `.is-filled`，从顶部顺时针填充。
- 按钮字在 `(488, 368)` 居中，字体 Songti，占位「清除」。
- 命中圆半径 `radius + hitPaddingPx = 368`；只接主指针左键 `pointerdown`；键盘 `Space` / `Enter` 与点击同权。
- 失焦/隐藏时暂停计时，恢复继续；不自动 miss。
- `first` / `second` 都是正常结局；`miss` 才失败。QTE 不决定后续视频，只返回 result + meta。
- 无第三方依赖、无 `eval`、无 Audio、无外部字体；环用 SVG。

## 接入 diff（未应用到现有文件）

### 1) HTML 层

```diff
   <div id="stage">
     ...
+    <div id="still-layer" aria-hidden="true"></div>
+    <div id="qte-layer" aria-hidden="true"></div>
```

```diff
+  <link rel="stylesheet" href="../../qte/qte.css">
...
+  <script src="../../qte/qte-core.js"></script>
+  <script src="../../qte/qte-view.js"></script>
```

### 2) CSS 层

```diff
+#still-layer {
+  position: absolute; inset: 0; z-index: 3; pointer-events: none;
+}
+#still-layer .qte-still {
+  position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover;
+}
+#qte-layer {
+  position: absolute; inset: 0; z-index: 4; pointer-events: none;
+}
```

### 3) 播放器 `app.js`

```js
// playNode() 视频分支之前
if (node.kind === 'qte') {
  (async () => {
    if (node.still) await showStill(node.still);
    startQteNode(node);
  })();
  return;
}

async function showStill(src) {
  dom.stillLayer.innerHTML = '';
  const img = new Image();
  img.src = src;
  img.className = 'qte-still';
  dom.stillLayer.appendChild(img);
  if (img.decode) await img.decode().catch(() => {});
}

function startQteNode(node) {
  const attempt = (state.qteAttempts[node.id] || 0) + 1;
  state.qteAttempts[node.id] = attempt;

  const qte = window.SacredQTE.mountRingQTE(dom.qteLayer, node.qte, {
    onResult(result, meta) {
      recordInteractionFlag(
        node,
        `ep4_qte_result:${result}`,
        node.exits && node.exits[result]
      );

      // 第一正常 / 第二正常 / 失败三个分支由节点图接。
      // QTE 不写存档、不决定是否 completed，由播放器按分支视频处理。
      const exit = node.exits && node.exits[result];
      if (exit) playNode(exit);
      else showError('QTE 出口缺失：' + result);
    },
    onFeedback(event) {
      // 接现有音频层；QTE 不创建 Audio。
    },
  });

  qte.start({ attempt, showHint: false });
}
```

- `state.qteAttempts`、`state.qteHintShown` 在进入第04集时清零（当前版本不用 hint，保留字段以便后续）。
- `4-A` / `4-F` 播完回 `e4_qte`；`4-B` 播完离开；由节点图的 `next` 决定。
- 重试时用 `still` 静帧，不重播 S4-04。
- 成功后是否 `completedInteractions.add` 由第一条/第二条正常分支持有，QTE 模块不写。

### 4) 节点建议

```json
{
  "e4_qte": {
    "kind": "qte",
    "still": "ep4_s4_04_last.png",
    "qte": {
      "type": "ring",
      "durationMs": 6000,
      "segments": 12,
      "markAtMs": 1500,
      "firstEndMs": 2000,
      "inputGuardMs": 200,
      "hitPaddingPx": 48,
      "center": { "x": 488, "y": 344 },
      "radius": 320,
      "bandWidth": 26,
      "gapDeg": 1.2,
      "buttonLabel": "清除",
      "introMs": 150,
      "exitDelayMs": 160,
      "retry": {
        "prerollMs": 700,
        "hintOnFirstFailureOnly": false,
        "hintDurationMs": 0
      }
    },
    "exits": {
      "first": "e4_4a",
      "second": "e4_4b",
      "miss": "e4_4f"
    }
  },
  "e4_4a": { "video": "ep4_4a.mp4", "next": "e4_qte" },
  "e4_4b": { "video": "ep4_4b.mp4", "next": "e4_end" },
  "e4_4f": { "video": "ep4_4f.mp4", "next": "e4_card_f" },
  "e4_card_f": {
    "placeholder": true,
    "text": "转旁听",
    "cardSeconds": 1.2,
    "next": "e4_qte"
  }
}
```

> 三个视频分支的具体映射按当前口径先写成 `first → 4-A`、`second → 4-B`、`miss → 4-F`；主策说“到时候不对再改”，所以只改 `exits` 即可。

## 测试与验收

- `node qte-core.test.js`：13/13 PASS。
- 边界：199ms 忽略；200ms `first`；1999ms `first`；2000ms `second`；5999ms `second`；6000ms `miss`。
- 一次尝试只接受第一次有效按下；`onResult` 只一次。
- `mark` 在 1500ms 只触发一次；first/second 后不再触发。
- 暂停 2s 后 elapsed 不增加，恢复继续。
- `destroy()` / `abort()` 不产生结果。
- UI：12 个固定 `.qte-segment`；0ms 0 格、约 1000ms 2 格、约 1500ms 3 格、约 3000ms 6 格、约 6000ms 12 格；按钮字「清除」；正常 DOM 无数字/倒计时/箭头。

## 未做/边界

- 没有合入现有播放器（按标准只交独立模块和接入 diff）。
- 未实现 `mash` / `hold` / `trace`。
- 第04集正式 S4-04 / 4-A / 4-B / 4-F 视频由播放器接；本目录只用 `S4-04_last.png` 演示。
- 按钮字当前为占位「清除」，后续可只改 `buttonLabel`。
- 第一/第二窗口边界按“第 3 格亮起后仍算第一、直到第 4 格亮起”实现；若最终要改成第 3 格瞬间切第二，只改 `firstEndMs: 1500`。
