# QTE 游戏制作标准 v1

> **2026-11-28 警告：本文的“十二格旋转/第三格刻痕/early-marked-miss”已被 `07_游戏/游戏本体/qte/README.md`（2026-11-26）取代。第04集现实现是“固定十二格/逐格填充/first-second-miss/按钮‘清除’”；不要再按本文实现第04集。**

**项目：**《圣女必须自愿》  
**首个落地：**第04集《空白》环形 QTE  
**版本：**1.0 / 2026-11-25  
**用途：**可直接整份发给 DeepSeek，让它按统一接口实现 QTE 模块，不跑偏、不改数值、不重写播放器。

---

## 0. 这份文档怎么用

- 把第 1 节到第 10 节**整份**发给 DeepSeek，不要只发第 3 节的数值。
- 第 1 节是任务书；第 2–10 节是验收标准，同等有效。
- 如果 DeepSeek 要求项目源码，让它先按本文交付独立模块和接入 diff，不要让它直接改现有 `app.js`。
- 第04集只验收 `ring`（环形十二格）这一种 QTE；其他类型只保留接口，不实现。

---

## 1. 给 DeepSeek 的任务书（可直接复制）

```text
你是一名资深 Electron / 前端游戏交互工程师。请为《圣女必须自愿》实现一个可直接接入现有播放器的 QTE 模块。

项目环境：
- Electron 45，渲染进程是纯 JavaScript + CSS + SVG，没有 React / Vue，没有构建步骤。
- 舞台固定 1280×720，16:9；视频由现有播放器负责，QTE 只做覆盖层。
- 现有播放器已经负责：视频播放、节点跳转、存档、菜单、音量、失败分支。
- 你不要重写播放器，不要改剧情，不要生成视频，不要改现有节点文件的数值。

本次只实现第04集《空白》的环形 QTE：
- S4-04 视频停在最后一帧后，叠加十二格环。
- 十二格环顺时针转一圈 6 秒；第三格在约 1.5 秒时经过顶部固定刻线。
- 看到第三格的刻痕后再按：1.5–6.0 秒内按下 = 成功；1.5 秒前按 = 按早了；6.0 秒不按 = 错过。
- 画面里绝不能出现“第三格”“三秒”“3 秒”、数字、倒计时、滴答声、箭头指向刻痕。
- 第一次失败后回到 QTE，只把刻痕闪一下，并提示一次“看到刻痕再按”；第二次失败不再提示。
- 4-A / 4-B / 4-F 三条分支视频由播放器接，不由 QTE 模块播放。

交付物（全部放在 qte/ 目录）：
1. qte-core.js：纯状态机，不碰 DOM，可在 Node 里测试。
2. qte-view.js：SVG 渲染、输入、动画、无障碍；暴露 window.SacredQTE.mountRingQTE。
3. qte.css：覆盖层样式。
4. qte-demo.html：独立演示页，用 S4-04_last.png 做背景，能手动触发三种结果。
5. qte-core.test.js：Node 测试，不依赖第三方库，运行 `node qte-core.test.js` 必须全过。
6. README.md：文件说明、启动方式、接入 diff、测试输出。

硬约束：
- 判定只用 performance.now()，不用 CSS 动画进度、不用帧计数、不用 setInterval 猜时间。
- 所有数值以本文第 3 节为准，不得擅自“优化手感”。
- 不添加第三方依赖，不联网，不调用外部字体，不使用 eval。
- 不用 canvas 画环；用 SVG，保证缩放清晰。
- 先写 qte-core.js 和测试，测试全过后再写 UI。
- 不改现有 app.js；接入只给最小 diff 片段。
- 不做“自动失败”“失去焦点就判错过”“按住不放跳过”等额外规则。
```

---

## 2. 第04集 QTE 定义

### 2.1 位置与前后关系

- 前置：`S4-04_外圈浅痕_成片.mp4` 播完，画面停在红按钮微距最后一帧。
- QTE：覆盖层直接叠在这张停帧上，不重新生成视频，不重播 S4-04。
- 后置：
  - 按早了 → `4-A_按早了_成片.mp4` → 回到 QTE。
  - 看到刻痕后按 → `4-B_看到刻痕后_成片.mp4` → 离开 QTE，记「记住」，解锁第5集。
  - 十二格走完不按 → `4-F_小手覆上来_成片.mp4` → 回 QTE；可先垫一张“转旁听”字卡。
- S4-02 的按键是教学，不计分、不分支，和本 QTE 无关。

### 2.2 唯一规则

> **看到刻痕再按。**

不是“第三格之后按”，不是“等三秒”，不是“数到三”。玩家只需要看见刻痕。

### 2.3 分支表

| 结果 | 触发条件 | 分支视频 | 是否记「记住」 | 是否回 QTE |
|---|---|---|---|---|
| `early` 按早了 | 按下时 < 1.5s | 4-A | 否 | 是 |
| `marked` 看到后按 | 1.5s ≤ 按下时 < 6.0s | 4-B | 是 | 否 |
| `miss` 没按 | 到 6.0s 仍无按下 | 4-F | 否 | 是 |

“第一次失败”包括 `early` 和 `miss`。第一次失败回 QTE 时提示一次；之后不再提示。

---

## 3. 判定数值（唯一真值）

| 项目 | 值 | 说明 |
|---|---:|---|
| 舞台 | 1280×720 | SVG viewBox 固定 |
| 总时长 | 6000ms | 十二格转一圈 |
| 格数 | 12 | 每格 30°；每格 500ms |
| 第三格 | 1-based，index=3 | 代码内部可用 0-based 2 |
| 刻痕完全出现 | 1500ms | 第三格中心到达顶部刻线 |
| 可按窗口 | 1500–6000ms | 含 1500，不含 6000 |
| 输入保护 | 200ms | 开始后 200ms 内的按下忽略，不判 early |
| 入场淡入 | 150ms | 环淡入完成后再开始 6s 计时 |
| 命中区 | 按钮 + 外圈 48px | 半径 = ringRadius + 48 |
| 结果淡出 | 160ms | 淡出结束后再回调播放器 |
| 重试预滚 | 700ms | 刻痕闪一下，然后重新 6s |
| 首次失败提示 | 1200ms | 只显示一次 |

边界定义：

- `elapsed < 1500` → `early`。
- `1500 ≤ elapsed < 6000` → `marked`。
- `elapsed ≥ 6000` 且未按 → `miss`。
- 正好 1500 算 `marked`；正好 6000 算 `miss`。
- 200ms 内的按下直接忽略，不算 early；200ms 后的第一次有效按下才判定。
- 一次尝试只接受一次有效按下；之后全部忽略。

---

## 4. 视觉与布局

### 4.1 总体

- 覆盖层绝对定位铺满舞台，`pointer-events: none`；只有命中圆接收事件。
- SVG：`viewBox="0 0 1280 720"`，`preserveAspectRatio="xMidYMid meet"`，随舞台缩放。
- 环是平面 HUD，不跟随按钮的透视椭圆变形；不要试图做成 3D 贴片。
- 环不遮住按钮中心：内半径 294，外半径 320，带宽 26。

### 4.2 默认几何（1280×720 坐标系）

```json
{
  "center": { "x": 488, "y": 344 },
  "radius": 320,
  "bandWidth": 26,
  "gapDeg": 1.2,
  "notchAngleDeg": -90,
  "markSegmentBaseAngleDeg": -180
}
```

- 圆心以 `S4-04_last.png` 的按钮圆顶中心为准，允许 ±8px 校准，但不得改判定。
- 顶部固定刻线在 `-90°`（12 点钟方向）。
- 第三格在 t=0 时中心位于 `-180°`（9 点钟方向），顺时针转 90° 后，在 1.5s 到达顶部。
- 转盘旋转角：`rotationDeg = elapsed / 6000 * 360`，顺时针。
- 12 格必须等分；每格填充角 `30° - gapDeg`，不要画成 11 格或 13 格。

### 4.3 视觉样式

| 元素 | 规格 |
|---|---|
| 格底 | 深灰半透明 `rgba(12,14,16,0.34)`，描边 `rgba(214,222,226,0.30)` 1px |
| 环外缘 | 1px `rgba(230,236,238,0.22)`，可加极轻内阴影 |
| 顶部刻线 | 2px 短线，`rgba(242,232,212,0.55)`，长 12px，位于环外 6px |
| 第三格刻痕 | 1px 锯齿折线，暖白 `rgba(246,236,216,0.92)`，横跨带宽，不画成数字/箭头 |
| 刻痕未出现 | opacity 0；1.5s 时用 120ms 淡入到 0.92，之后保持 |
| 刻痕脉冲 | 出现时一次 180ms 暖光 `drop-shadow(0 0 6px rgba(255,205,140,0.55))`，不循环 |
| Hover | 环整体亮度 +6%，光标 pointer；不出现 tooltip |
| 按下 | 环整体 scale 0.985，80ms；按钮中心不缩放 |
| `early` | 环闪暗红 `rgba(255,42,28,0.30)` 120ms，随后整体去饱和；不写字 |
| `marked` | 刻痕格转暖白，环一次 220ms 脉冲；不加对勾、不加绿光 |
| `miss` | 环降到 20% 亮度，260ms 内收暗；不写字 |

### 4.4 文字

- 正常跑 QTE 时：**零文字**。
- 第一次失败回 QTE：底部居中一行 `看到刻痕再按`，14px，字距 0.08em，`rgba(238,232,220,0.88)`，显示 1.2s 后淡出。
- 提示不指位置、不带箭头、不说“第三格”，不说秒数。
- 不要显示“QTE”“点击”“Space”“倒计时”“剩余”等字样。

### 4.5 动效与安全

- 不使用频闪；任何闪烁不超过 2 次/秒。
- `prefers-reduced-motion: reduce`：取消脉冲和缩放，保留环的逐格高亮与刻痕出现；判定时间不变。
- 环旋转用 JS 每帧设置 `transform: rotate(...)`；不要用 CSS animation 作为判定时钟。

---

## 5. 输入

### 5.1 鼠标 / 触摸

- 只用 `pointerdown`，不用 `click`，避免点击延迟和双触发。
- 只接受主指针、左键：`event.isPrimary === true && event.button === 0`。
- 命中区：以按钮中心为圆心、`radius + 48` 为半径的透明圆；点击按钮中心、环、环外 48px 都算。
- 命中圆外不拦截，事件穿透给播放器。
- `preventDefault()`，`touch-action: none`，避免滚动/缩放。
- 按下后立即锁定本次尝试，后续 pointerdown 全部忽略。

### 5.2 键盘

- `Space` 和 `Enter` 与点击同权。
- 只处理 `keydown`；忽略 `event.repeat`。
- 带 `Ctrl / Meta / Alt` 时不处理。
- 命中区可聚焦：`tabindex="0"`，`role="button"`，`aria-label="按下红按钮"`。
- 仅在 `:focus-visible` 时显示细描边，不要一直显示焦点框。

### 5.3 输入保护

- QTE 开始后 200ms 内的输入忽略；这 200ms 不消耗判定，也不产生 early。
- 200ms 后第一次有效输入才进入判定。
- 窗口失焦 / 页面隐藏：暂停计时，冻结环角；回来从同一 elapsed 继续，不自动判 miss。
- 暂停期间输入不判定；恢复后不重置输入保护。

---

## 6. 状态机与计时

```text
IDLE
  └─ start(attempt, showHint)
       ├─ 第一次尝试：INTRO 150ms → RUNNING
       └─ 重试：PREROLL 700ms（刻痕闪一下）→ RUNNING
RUNNING
  ├─ pointerdown / Space / Enter
  │    ├─ elapsed < 200ms        → 忽略
  │    ├─ elapsed < 1500ms       → EARLY
  │    └─ 1500 ≤ elapsed < 6000  → MARKED
  ├─ elapsed ≥ 1500ms            → 触发一次 mark 事件
  └─ elapsed ≥ 6000ms            → MISS
RESOLVING（160ms，锁输入，播放反馈）
  └─ onResult(result, meta) → DONE
```

- `start()` 记录 `startedAt`；`t0 = startedAt + introMs`；`elapsed = now - t0`。INTRO 期间 `elapsed` 为负，输入全部忽略。
- 渲染用 `requestAnimationFrame`；判定用 `performance.now()`，两者不互相依赖。
- `mark` 事件只触发一次；即使用户在 1.5s 前已经按下（early），也不再触发。
- 结果回调必须晚于淡出：`onResult` 在 160ms 反馈结束后调用。
- `destroy()` 必须取消 RAF、计时器、事件监听，移除 DOM；不得再回调。
- `abort()` 用于菜单/退出：静默销毁，不产生结果。

---

## 7. 数据契约

### 7.1 配置

```json
{
  "type": "ring",
  "durationMs": 6000,
  "segments": 12,
  "markSegment": 3,
  "markAtMs": 1500,
  "inputGuardMs": 200,
  "hitPaddingPx": 48,
  "center": { "x": 488, "y": 344 },
  "radius": 320,
  "bandWidth": 26,
  "gapDeg": 1.2,
  "notchAngleDeg": -90,
  "markSegmentBaseAngleDeg": -180,
  "introMs": 150,
  "exitDelayMs": 160,
  "retry": {
    "prerollMs": 700,
    "hintOnFirstFailureOnly": true,
    "hintDurationMs": 1200
  }
}
```

字段说明：

- `markSegment` 是 1-based，第三格写 3；代码内部可转 0-based。
- `markAtMs` 是刻痕完全出现、可按窗口打开的绝对时间；不要用 `markSegment * 500` 自动算成 1000。
- `markSegmentBaseAngleDeg` 只影响画面上第三格的初始方位，不影响判定。
- `retry` 是表现配置；重试由播放器发起，QTE 模块不自己循环剧情。

### 7.2 对外接口

```js
const controller = window.SacredQTE.mountRingQTE(mountElement, config, {
  onResult(result, meta) {
    // result: 'early' | 'marked' | 'miss'
    // meta: { attempt, elapsedMs, pressedAtMs, firstFailure }
  },
  onFeedback(event) {
    // event.type: 'start' | 'mark' | 'press' | 'early' | 'success' | 'miss' | 'hint'
    // event.atMs: 发生时刻
  }
});

controller.start({ attempt: 1, showHint: false });
// controller.abort(); controller.destroy(); controller.getSnapshot();
```

规则：

- `onResult` 每次尝试只调用一次，且在视觉反馈结束后。
- `meta.elapsedMs` 是判定时刻（按下或 6.0s）的 elapsed；`pressedAtMs` 是实际按下时刻，miss 时为 `null`。
- `onFeedback` 可以多次，用于播放器放音效；QTE 模块自己不创建 `Audio`。
- `attempt` 由播放器传入，1-based；`firstFailure = attempt === 1 && result !== 'marked'`。
- `showHint` 由播放器决定，只在第一次失败后的重试传 true。
- `destroy()` 不产生结果；`abort()` 也不产生结果。
- 配置非法时抛出 `QTEConfigError`，不要静默降级。

### 7.3 配置校验

必须拒绝：

- `durationMs <= 0`
- `segments < 3`
- `markSegment` 不是 1..segments 的整数
- `markAtMs <= 0` 或 `>= durationMs`
- `inputGuardMs < 0` 或 `>= markAtMs`
- `introMs < 0`；`exitDelayMs < 0`；`retry.prerollMs < 0`
- `radius <= bandWidth` 或 `bandWidth <= 0`
- `hitPaddingPx < 0`

---

## 8. 现有 Electron 引擎接入

### 8.1 节点建议

```json
{
  "e4_qte": {
    "kind": "qte",
    "still": "ep4_s4_04_last.png",
    "qte": {
      "type": "ring",
      "durationMs": 6000,
      "segments": 12,
      "markSegment": 3,
      "markAtMs": 1500,
      "inputGuardMs": 200,
      "hitPaddingPx": 48,
      "center": { "x": 488, "y": 344 },
      "radius": 320,
      "bandWidth": 26,
      "gapDeg": 1.2,
      "notchAngleDeg": -90,
      "markSegmentBaseAngleDeg": -180,
      "introMs": 150
    },
    "exits": {
      "early": "e4_4a",
      "marked": "e4_4b",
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
  },
  "e4_end": {
    "placeholder": true,
    "text": "第04集 · 空白\n记住。",
    "cardSeconds": 2.4,
    "terminal": true
  }
}
```

要点：

- 首次 QTE 由 `S4-04` 视频 `ended` 进入，覆盖在停帧上。
- 重试时 `e4_qte` 用 `still` 静帧，**不要重播 S4-04**；否则玩家会先看 3 秒视频再回到 QTE。
- `4-A`、`4-F` 播完回 `e4_qte`；`4-B` 播完离开。
- `4-F` 前的“转旁听”字卡可选；如果播放器已有这个字卡，就删掉 `e4_card_f`。

### 8.2 播放器改动（最小 diff）

```js
// playNode() 里，视频分支之前：
if (node.kind === 'qte') {
  // 重试时用静帧；等图 onload 后再 startQteNode，避免先黑一下
  (async () => {
    if (node.still) await showStill(node.still);
    startQteNode(node);
  })();
  return;
}

// 如果 QTE 节点自带 video，才需要这一段；当前 e4_qte 用 still，不需要：
// handleVideoEnded() 里，choices 分支之前：
// if (node.kind === 'qte' && !state.completedInteractions.has(node.id)) {
//   startQteNode(node);
//   return;
// }

function startQteNode(node) {
  const attempt = (state.qteAttempts[node.id] || 0) + 1;
  state.qteAttempts[node.id] = attempt;
  const showHint = attempt > 1 && !state.qteHintShown;

  const qte = window.SacredQTE.mountRingQTE(dom.qteLayer, node.qte, {
    onResult(result, meta) {
      recordInteractionFlag(node, `ep4_qte_result:${result}`, node.exits[result]);

      if (result === 'marked') {
        recordInteractionFlag(node, 'ep4_remember', node.exits.marked);
        state.completedInteractions.add(node.id);
        state.qteHintShown = false;
        playNode(node.exits.marked);
        return;
      }

      if (!state.qteHintShown) state.qteHintShown = true;
      playNode(node.exits[result]);
    },
    onFeedback(event) {
      // 接现有音频层：mark / press / early / success / miss
    }
  });

  qte.start({ attempt, showHint });
}
```

- 新增 `dom.stillLayer`：视频上方、QTE 下方的静帧层；重试时只换这张图。
- 新增 `dom.qteLayer`：静帧上方、工具栏下方的空层，`pointer-events:none`。
- `showStill(src)` 必须等 `img.decode()` / `onload` 后再开始 QTE；否则重试会先黑一下。
- `state.qteAttempts`、`state.qteHintShown` 在进入第04集时清零。
- `remember` 只写进现有 flag/存档，不要 QTE 模块自己写 localStorage。
- 只有 `marked` 才 `completedInteractions.add`；`early/miss` 不锁死。

```js
async function showStill(src) {
  dom.stillLayer.innerHTML = '';
  const img = new Image();
  img.src = src;
  img.className = 'qte-still';
  dom.stillLayer.appendChild(img);
  if (img.decode) await img.decode().catch(() => {});
}
```

---

## 9. 测试与验收

### 9.1 纯逻辑测试（必须全过）

用假时钟，不等待真实 6 秒。纯逻辑测试可把 `introMs` 设为 0，下列时间均相对 RUNNING 的 `t0`：

1. 配置合法：标准配置创建成功。
2. 非法配置：`segments=0`、`markSegment=13`、`markAtMs=0`、`markAtMs>=duration` 均抛出 `QTEConfigError`。
3. 输入保护：199ms 按下被忽略；200ms 按下判 `early`（因为 <1500）。
4. 边界：1499ms → `early`；1500ms → `marked`；5999ms → `marked`；6000ms → `miss`。
5. 只触发一次：连续按 3 次，只有第一次有效；`onResult` 只调用一次。
6. `mark` 事件：1500ms 触发一次；1499ms 不触发；early 后不再触发。
7. `tick(6000)` 无按下 → `miss`；`tick(5999)` 仍 running。
8. `meta`：`attempt`、`elapsedMs`、`pressedAtMs`、`firstFailure` 正确。
9. 重试：attempt=2 时失败，`firstFailure=false`；attempt=1 失败，`firstFailure=true`。
10. `destroy()` 后不再有 RAF/定时器/回调；`onResult` 不触发。
11. 暂停/恢复：隐藏 2s 后再回来，elapsed 不增加；恢复到原剩余时间，不 auto miss。
12. 结果后再按：忽略，不产生第二个结果。

### 9.2 UI 验收

- DOM 里正好 12 个 `.qte-segment`，`data-index` 从 1 到 12。
- 第三格内有且只有一个 `.qte-scratch`。
- 0ms 时 scratch 不可见；1500ms 时可见；之后保持可见。
- 1500ms 时转盘旋转角为 90°（容差 2°）。
- 命中圆半径 = 368（320 + 48），在 1280×720 坐标系内。
- 正常跑动时 DOM 中没有 `第三格`、`三秒`、`3秒`、`倒计时`、`QTE` 这些文字。
- 点击按钮中心、环上、环外 48px 内都能触发；环外 49px 不触发。
- Space 和 Enter 都能触发；`event.repeat` 不触发。
- 第一次失败重试显示一次“看到刻痕再按”，1.2s 后消失；第二次失败不再出现。
- `prefers-reduced-motion` 下无脉冲/缩放，但刻痕仍按时出现。
- 窗口缩放后环仍对齐按钮中心；SVG 不模糊、不拉伸。

### 9.3 视觉截图

交付时附 5 张 1280×720 截图；时间均相对 RUNNING 的 `t0`，不含 150ms 入场：

1. 0ms：十二格环，无刻痕，无文字。
2. 1000ms：第三格接近顶部，刻痕仍未出现。
3. 1500ms：第三格在顶部，刻痕出现，暖光一次。
4. 3000ms：环继续转，刻痕可见，无文字。
5. 6000ms：环走完，进入 miss 反馈，无文字。

### 9.4 手动验收流程

1. 打开 `qte-demo.html`，确认背景是 `S4-04_last.png`。
2. 0.5s 内点 → `early`；看 4-A 分支（demo 用提示代替）。
3. 等到刻痕出现再点 → `marked`；看 4-B 分支。
4. 什么都不点，6s → `miss`；看 4-F 分支。
5. 第一次失败后重开，确认提示只出现一次。
6. 第二次失败后重开，确认不再提示。
7. 缩放窗口到 50% / 150%，环仍对齐。

---

## 10. 交付清单

DeepSeek 最终必须交出：

- [ ] `qte/qte-core.js`
- [ ] `qte/qte-view.js`
- [ ] `qte/qte.css`
- [ ] `qte/qte-demo.html`
- [ ] `qte/qte-core.test.js`
- [ ] `qte/README.md`（启动方式、接入 diff、测试命令）
- [ ] `node qte-core.test.js` 的完整 PASS 输出
- [ ] 5 张验收截图
- [ ] 一份不改现有文件的接入 diff

缺任何一项，都算未交付。

---

## 11. 禁止项

- 不要重播 S4-04 视频来重置 QTE。
- 不要用 CSS `animation-duration` 当判定时钟。
- 不要用 `setInterval` 做逐帧渲染。
- 不要出现数字、倒计时、滴答、箭头、指向第三格的圆圈。
- 不要加“完美 / 优秀 / 失败”文字。
- 不要把 `early` 改成自动重试而不播 4-A。
- 不要把 `miss` 改成自动成功。
- 不要让 QTE 自己写存档、自己跳剧情。
- 不要捕获 `Escape`、`Ctrl`、`Meta`、`Alt` 组合键。
- 不要在失焦时自动判 miss。
- 不要用随机刻痕位置或随机时长。
- 不要引入 React / Vue / jQuery / GSAP / 任何第三方库。

---

## 12. 可复用约定

以后新增 QTE（连打、长按、划线等）也必须复用同一套生命周期，不得另起一套：

```text
mountQTE(mount, config, callbacks)
  → start({ attempt, showHint })
  → onFeedback(event)
  → onResult(result, meta)
  → destroy() / abort()
```

- 输入、计时、暂停/恢复、失焦处理、结果回调、销毁清理，全部按第 5–7 节执行。
- 新类型只增加 `type` 对应的配置字段和视觉层，不改判定边界、结果结构、存档方式。
- 本次只实现 `ring`；`mash` / `hold` / `trace` 只保留 `type` 路由，DeepSeek 不要自行实现。

---

## 13. 版本记录

- **v1 / 2026-11-25**：第04集环形 QTE 标准；十二格 6s，第三格 1.5s，窗口 1.5–6.0s；A/B/F 三分支；首次失败提示一次。
