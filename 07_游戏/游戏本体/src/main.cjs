'use strict';

/**
 * 《圣女必须自愿》桌面影游 — 主进程
 *
 * 职责：
 *  - 创建原生窗口（1280×720，16:9 内容区），F11/按钮全屏
 *  - 从 assets/epN/nodes_*.json 读取节点图（数据驱动，加集不改代码）
 *  - 素材全部走本地相对路径，完全离线
 *  - 极简存档（集数进度 / 本集已通关 / 分支记录 / 音量）
 */

const { app, BrowserWindow, Menu, dialog, ipcMain, session } = require('electron');
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const APP_NAME = '圣女必须自愿';
app.setName(APP_NAME);
if (process.env.SV_USER_DATA) {
  // 测试/便携场景可以指定独立存档目录
  app.setPath('userData', process.env.SV_USER_DATA);
}
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const isDev = !app.isPackaged;
const PROJECT_ROOT = path.join(__dirname, '..');
const ASSETS_ROOT = isDev
  ? path.join(PROJECT_ROOT, 'assets')
  : path.join(process.resourcesPath, 'assets');

let mainWindow = null;
let episodesCache = null;
let saveData = null;
let quitDialogOpen = false;
let writeChain = Promise.resolve();

/* ------------------------------------------------------------------ */
/* 存档                                                                */
/* ------------------------------------------------------------------ */

function defaultSave() {
  return {
    version: 2,
    lastEpisode: 1,
    completed: [],
    // 每一集一条存档：{ "1": { node: "e1_ask", completed: false, at: ISO } }
    episodes: {},
    flags: [],
    settings: { volume: 100, muted: false },
  };
}

function sanitizeEpisodeEntry(value) {
  if (!value || typeof value !== 'object') return null;
  return {
    node: typeof value.node === 'string' && value.node ? value.node : null,
    completed: value.completed === true,
    at: typeof value.at === 'string' ? value.at : null,
  };
}

function saveFile() {
  return path.join(app.getPath('userData'), 'save.json');
}

function sanitizeSave(raw) {
  const s = defaultSave();
  if (!raw || typeof raw !== 'object') return s;

  if (Number.isFinite(raw.lastEpisode) && raw.lastEpisode > 0) {
    s.lastEpisode = Math.floor(raw.lastEpisode);
  }
  if (Array.isArray(raw.completed)) {
    s.completed = Array.from(
      new Set(raw.completed.filter((n) => Number.isInteger(n) && n > 0))
    ).sort((a, b) => a - b);
  }
  if (Array.isArray(raw.flags)) {
    s.flags = raw.flags.filter((f) => f && typeof f === 'object').slice(-500);
  }
  if (raw.episodes && typeof raw.episodes === 'object') {
    for (const [key, value] of Object.entries(raw.episodes)) {
      const number = Number(key);
      if (!Number.isInteger(number) || number <= 0) continue;
      const entry = sanitizeEpisodeEntry(value);
      if (entry) s.episodes[String(number)] = entry;
    }
  }
  if (raw.settings && typeof raw.settings === 'object') {
    if (Number.isFinite(raw.settings.volume)) {
      s.settings.volume = Math.min(100, Math.max(0, Math.round(raw.settings.volume)));
    }
    if (typeof raw.settings.muted === 'boolean') {
      s.settings.muted = raw.settings.muted;
    }
  }
  return s;
}

async function loadSave() {
  try {
    const text = await fsp.readFile(saveFile(), 'utf8');
    return sanitizeSave(JSON.parse(text));
  } catch {
    return defaultSave();
  }
}

function persistSave() {
  const snapshot = JSON.stringify(saveData, null, 2);
  const file = saveFile();
  writeChain = writeChain
    .then(async () => {
      await fsp.mkdir(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      await fsp.writeFile(tmp, snapshot, 'utf8');
      await fsp.rename(tmp, file);
    })
    .catch((err) => {
      console.error('[save] 写入失败：', err);
    });
  return writeChain;
}

function persistSaveSync() {
  if (!saveData) return;
  try {
    const file = saveFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(saveData, null, 2), 'utf8');
  } catch (err) {
    console.error('[save] 同步写入失败：', err);
  }
}

/* ------------------------------------------------------------------ */
/* 节点图加载                                                          */
/* ------------------------------------------------------------------ */

function toFileUrl(epDir, relative, warnings, what) {
  if (typeof relative !== 'string' || !relative.trim()) return null;
  const abs = path.resolve(epDir, relative);
  if (!fs.existsSync(abs)) {
    warnings.push(`缺少素材：${path.relative(ASSETS_ROOT, abs)}（${what}）`);
  }
  return pathToFileURL(abs).href;
}


function finiteNumber(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function normalizePoint(value) {
  if (!value || typeof value !== 'object') return null;
  const x = Number(value.x);
  const y = Number(value.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

function normalizeRegion(value) {
  if (!value || typeof value !== 'object') return null;
  const x = Number(value.x);
  const y = Number(value.y);
  const w = Number(value.w);
  const h = Number(value.h);
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
  return { x, y, w, h };
}

function normalizeExits(value) {
  if (!value || typeof value !== 'object') return null;
  const exits = {};
  for (const [key, target] of Object.entries(value)) {
    if (typeof target === 'string' && target) exits[key] = target;
  }
  return Object.keys(exits).length ? exits : null;
}

function normalizePaper(value) {
  if (!value || typeof value !== 'object') return null;
  let lines = [];
  if (Array.isArray(value.lines)) {
    lines = value.lines.filter((line) => typeof line === 'string').map((line) => line.trim()).filter(Boolean);
  } else if (typeof value.text === 'string') {
    lines = value.text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  }
  if (!lines.length) return null;
  const at = Number(value.at);
  const until = Number(value.until);
  return {
    at: Number.isFinite(at) ? Math.max(0, at) : 0,
    until: Number.isFinite(until) ? Math.max(0, until) : null,
    lines,
  };
}

function normalizeTextLines(value) {
  if (!value || typeof value !== 'object') return [];
  if (Array.isArray(value.lines)) {
    return value.lines
      .filter((line) => typeof line === 'string')
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 4);
  }
  if (typeof value.text === 'string') {
    return value.text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 4);
  }
  return [];
}

function normalizeHexColor(value, fallback) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim())
    ? value.trim()
    : fallback;
}

function normalizeReviewLines(value, epDir, warnings, id) {
  if (!Array.isArray(value)) return null;
  return value
    .filter((line) => line && typeof line === 'object' && typeof line.text === 'string' && line.text.trim())
    .map((line, index) => ({
      text: line.text.trim(),
      color: normalizeHexColor(line.color, '#B9C0C6'),
      holdMs: Math.max(0, finiteNumber(Number(line.holdMs), 0)),
      pauseMs: Math.max(0, finiteNumber(Number(line.pauseMs), 0)),
      voice: typeof line.voice === 'string' && line.voice.trim()
        ? toFileUrl(epDir, line.voice, warnings, `${id}.reviewLines[${index}].voice`)
        : null,
      still: typeof line.still === 'string' && line.still.trim()
        ? toFileUrl(epDir, line.still, warnings, `${id}.reviewLines[${index}].still`)
        : null,
      stillFadeMs: Math.max(0, finiteNumber(Number(line.stillFadeMs), 0)),
      stillZoomMs: Math.max(0, finiteNumber(Number(line.stillZoomMs), 0)),
    }));
}

function normalizePostVoiceSubtitle(value) {
  if (!value || typeof value !== 'object') return null;
  const lines = normalizeTextLines(value);
  if (!lines.length) return null;
  return {
    lines,
    color: normalizeHexColor(value.color, '#B9C0C6'),
  };
}

function normalizeVideoText(value) {
  if (!value || typeof value !== 'object') return null;
  const lines = normalizeTextLines(value);
  if (!lines.length) return null;
  const x = Number(value.x);
  const y = Number(value.y);
  const w = Number(value.w);
  const h = Number(value.h);
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;

  const at = Number(value.at);
  const until = Number(value.until);
  return {
    at: Number.isFinite(at) ? Math.max(0, at) : 0,
    until: Number.isFinite(until) ? Math.max(0, until) : null,
    x,
    y,
    w,
    h,
    lines,
    color: normalizeHexColor(value.color, '#F2E7D8'),
    fontPx: Math.max(10, finiteNumber(Number(value.fontPx), 22)),
    lineHeight: Math.max(1, finiteNumber(Number(value.lineHeight), 1.24)),
    letterSpacing: finiteNumber(Number(value.letterSpacing), 0.06),
    font: value.font === 'song' ? 'song' : 'ui',
    skewY: finiteNumber(Number(value.skewY), 0),
  };
}

function normalizeFeedbackAudio(epDir, value, warnings, what) {
  if (!value || typeof value !== 'object') return null;
  const result = {};
  for (const key of ['ok', 'off']) {
    if (typeof value[key] === 'string' && value[key]) {
      result[key] = toFileUrl(epDir, value[key], warnings, `${what}.${key}`);
    }
  }
  return Object.keys(result).length ? result : null;
}

function normalizeTrace(value) {
  if (!value || typeof value !== 'object') return null;
  const center = normalizePoint(value.center);
  if (!center) return null;

  const targetRadius = Number(value.targetRadius);
  const minRadius = Number(value.minRadius);
  const maxRadius = Number(value.maxRadius);
  const minCoverage = Number(value.minCoverage);
  const closeDistance = Number(value.closeDistance);
  if (![targetRadius, minRadius, maxRadius, minCoverage, closeDistance].every(Number.isFinite)) {
    return null;
  }
  if (minRadius <= 0 || maxRadius <= minRadius || targetRadius <= minRadius || targetRadius >= maxRadius) {
    return null;
  }
  if (minCoverage <= 0 || minCoverage > 1 || closeDistance <= 0) return null;

  return {
    center,
    targetRadius,
    minRadius,
    maxRadius,
    minCoverage,
    closeDistance,
    rowBand: normalizeRegion(value.rowBand),
    startLeashPx: Math.max(0, finiteNumber(Number(value.startLeashPx), 120)),
  };
}

function normalizeEpisode(raw, epDir, dirName, dirNumber, warnings) {
  if (!raw || typeof raw !== 'object' || !raw.nodes || typeof raw.nodes !== 'object') {
    throw new Error('配置缺少 nodes');
  }

  const number = Number.isFinite(raw.episode) ? raw.episode : dirNumber;
  const nodes = {};

  for (const [id, src] of Object.entries(raw.nodes)) {
    if (!src || typeof src !== 'object') continue;
    const node = {
      id,
      next: typeof src.next === 'string' ? src.next : null,
      back: typeof src.back === 'string' ? src.back : null,
      placeholder: src.placeholder === true,
      text: typeof src.text === 'string' ? src.text : '',
      cardSeconds: Number.isFinite(src.cardSeconds) ? src.cardSeconds : 3,
      video: null,
      still: null,
      qte: null,
      trace: null,
      traceStory: src.traceStory && typeof src.traceStory === 'object' ? src.traceStory : null,
      // 第05集批阅段：逐句字幕（回到第一条 / 念完 / 呈批 / 合格）
      reviewLines: normalizeReviewLines(src.reviewLines, epDir, warnings, id),
      nextEpisodeEntry: typeof src.nextEpisodeEntry === 'string' ? src.nextEpisodeEntry : null,
      passVideo: typeof src.passVideo === 'string' ? src.passVideo : null,
      failVideo: typeof src.failVideo === 'string' ? src.failVideo : null,
      noProgress: src.noProgress === true,
      paper: normalizePaper(src.paper),
      postVoice: null,
      postVoiceSubtitle: null,
      postVoiceDelay: 0,
      postVoiceHoldMs: 0,
      videoText: null,
      audio: null,
      frame: null,
      terminal: false,
      choices: null,
      // 新增互动形态。旧节点没有这些字段，行为与旧版完全一致。
      kind: typeof src.kind === 'string' && src.kind ? src.kind : null,
      paperRegion: null,
      stampAnchor: null,
      stampStart: null,
      thresholdSeconds: 0.8,
      interactionAt: 0,
      resumeAt: 0,
      pauseVideo: false,
      assets: null,
      exits: null,
      retryable: true,
      beats: 4,
      beatDuration: 0.9,
      toleranceMs: 150,
      leadHalfBeat: 0.5,
      cueAudio: null,
      cueOffsetMs: 0,
      startDelayMs: 600,
      feedbackAudio: null,
      ignoreOutsideWindow: true,
    };
    if (src.video) node.video = toFileUrl(epDir, src.video, warnings, `${id}.video`);
    if (src.still) node.still = toFileUrl(epDir, src.still, warnings, `${id}.still`);
    if (src.audio) node.audio = toFileUrl(epDir, src.audio, warnings, `${id}.audio`);
    if (src.frame) node.frame = toFileUrl(epDir, src.frame, warnings, `${id}.frame`);
    if (src.postVoice) node.postVoice = toFileUrl(epDir, src.postVoice, warnings, `${id}.postVoice`);
    node.postVoiceSubtitle = normalizePostVoiceSubtitle(src.postVoiceSubtitle);
    node.videoText = normalizeVideoText(src.videoText);
    node.postVoiceDelay = Math.max(0, finiteNumber(Number(src.postVoiceDelay), 0));
    node.postVoiceHoldMs = Math.max(0, finiteNumber(Number(src.postVoiceHoldMs), 0));
    node.terminal = src.terminal === true;
    if (Array.isArray(src.choices) && src.choices.length) {
      node.choices = src.choices
        .filter((c) => c && typeof c === 'object')
        .map((c, i) => ({
          label: typeof c.label === 'string' ? c.label : `选项 ${i + 1}`,
          to: typeof c.to === 'string' ? c.to : null,
          voice: c.voice ? toFileUrl(epDir, c.voice, warnings, `${id}.choices[${i}].voice`) : null,
        }));
    }

    if (node.kind === 'stamp') {
      node.paperRegion = normalizeRegion(src.paperRegion);
      node.stampAnchor = normalizePoint(src.stampAnchor);
      node.stampStart = normalizePoint(src.stampStart);
      node.thresholdSeconds = finiteNumber(Number(src.thresholdSeconds), 0.8);
      node.interactionAt = Math.max(0, finiteNumber(Number(src.interactionAt), 0));
      node.resumeAt = Math.max(0, finiteNumber(Number(src.resumeAt), 0));
      node.retryable = src.retryable !== false;
      node.exits = normalizeExits(src.exits);

      const assets = {};
      const sourceAssets = src.assets && typeof src.assets === 'object' ? src.assets : {};
      for (const key of ['idle', 'held', 'pressed', 'dentStrong', 'dentWeak', 'paper']) {
        if (typeof sourceAssets[key] === 'string' && sourceAssets[key].trim()) {
          assets[key] = toFileUrl(epDir, sourceAssets[key], warnings, `${id}.assets.${key}`);
        } else if (key !== 'paper') {
          warnings.push(`互动节点 ${id} 缺少 assets.${key}`);
        }
      }
      node.assets = assets;
      if (typeof src.audioPress === 'string' && src.audioPress.trim()) {
        node.audioPress = toFileUrl(epDir, src.audioPress, warnings, `${id}.audioPress`);
      }
      if (typeof src.audioDent === 'string' && src.audioDent.trim()) {
        node.audioDent = toFileUrl(epDir, src.audioDent, warnings, `${id}.audioDent`);
      }
      if (!node.paperRegion) warnings.push(`互动节点 ${id} 缺少有效的 paperRegion`);
      if (!node.stampAnchor) warnings.push(`互动节点 ${id} 缺少有效的 stampAnchor`);
      if (!node.exits || !node.exits.success) warnings.push(`互动节点 ${id} 缺少 exits.success`);
    }

    if (node.kind === 'answer' && !node.frame) {
      warnings.push(`答复节点 ${id} 缺少有效的 frame`);
    }

    if (node.kind === 'qte') {
      node.qte = src.qte && typeof src.qte === 'object' ? src.qte : null;
      node.exits = normalizeExits(src.exits);
      if (!node.still) warnings.push(`QTE 节点 ${id} 缺少有效的 still`);
      if (!node.qte) warnings.push(`QTE 节点 ${id} 缺少 qte 配置`);
      if (!node.exits || !node.exits.first || !node.exits.second || !node.exits.miss) {
        warnings.push(`QTE 节点 ${id} 缺少 exits.first / second / miss`);
      }
    }

    if (node.kind === 'choiceStill') {
      if (!node.still) warnings.push(`静帧选项节点 ${id} 缺少有效的 still`);
      if (!node.choices) warnings.push(`静帧选项节点 ${id} 缺少 choices`);
    }

    if (node.kind === 'trace') {
      node.trace = normalizeTrace(src.trace);
      node.exits = normalizeExits(src.exits);
      if (!node.still) warnings.push(`画圈节点 ${id} 缺少有效的 still`);
      if (!node.trace) warnings.push(`画圈节点 ${id} 缺少有效的 trace 配置`);
    }

    if (node.kind === 'rhythm') {
      node.interactionAt = Math.max(0, finiteNumber(Number(src.interactionAt), 0));
      node.resumeAt = Math.max(0, finiteNumber(Number(src.resumeAt), 0));
      node.pauseVideo = src.pauseVideo === true;
      node.beats = Math.max(1, Math.floor(finiteNumber(Number(src.beats), 4)));
      node.beatDuration = Math.max(0.1, finiteNumber(Number(src.beatDuration), 0.9));
      node.toleranceMs = Math.max(0, finiteNumber(Number(src.toleranceMs), 150));
      node.leadHalfBeat = finiteNumber(Number(src.leadHalfBeat), 0.5);
      node.cueAudio = typeof src.cueAudio === 'string' && src.cueAudio.trim()
        ? toFileUrl(epDir, src.cueAudio, warnings, `${id}.cueAudio`)
        : null;
      node.cueOffsetMs = Math.max(0, finiteNumber(Number(src.cueOffsetMs), 0));
      node.startDelayMs = Math.max(0, finiteNumber(Number(src.startDelayMs), 600));
      node.ignoreOutsideWindow = src.ignoreOutsideWindow !== false;
      node.exits = normalizeExits(src.exits);
      node.feedbackAudio = normalizeFeedbackAudio(epDir, src.feedbackAudio, warnings, `${id}.feedbackAudio`);
      if (!node.exits || !node.exits.aligned || !node.exits.offbeat) {
        warnings.push(`互动节点 ${id} 缺少 exits.aligned / exits.offbeat`);
      }
    }

    nodes[id] = node;
  }

  // 校验引用关系：配置写错时在启动阶段就报出来，而不是播到一半黑屏
  for (const node of Object.values(nodes)) {
    if (node.next && !nodes[node.next]) {
      warnings.push(`节点 ${node.id} 的 next 指向不存在的 ${node.next}`);
    }
    if (node.back && !nodes[node.back]) {
      warnings.push(`节点 ${node.id} 的 back 指向不存在的 ${node.back}`);
    }
    if (node.choices) {
      for (const c of node.choices) {
        if (!c.to || !nodes[c.to]) {
          warnings.push(`节点 ${node.id} 的选项「${c.label}」指向不存在的节点 ${c.to}`);
        }
      }
    }
    if (node.exits) {
      for (const [name, target] of Object.entries(node.exits)) {
        if (!nodes[target]) {
          warnings.push(`互动节点 ${node.id} 的 exits.${name} 指向不存在的节点 ${target}`);
        }
      }
    }
    if (node.passVideo && !nodes[node.passVideo]) {
      warnings.push(`节点 ${node.id} 的 passVideo 指向不存在的 ${node.passVideo}`);
    }
    if (node.failVideo && !nodes[node.failVideo]) {
      warnings.push(`节点 ${node.id} 的 failVideo 指向不存在的 ${node.failVideo}`);
    }
    if (node.kind && !['stamp', 'rhythm', 'answer', 'answer-pass', 'answer-fail', 'qte', 'choiceStill', 'trace'].includes(node.kind)) {
      warnings.push(`节点 ${node.id} 的 kind 未知：${node.kind}`);
    }
  }

  const start = typeof raw.start === 'string' && nodes[raw.start]
    ? raw.start
    : Object.keys(nodes)[0];
  const defaultEntry = typeof raw.defaultEntry === 'string' && nodes[raw.defaultEntry]
    ? raw.defaultEntry
    : null;

  const cover = typeof raw.cover === 'string' && raw.cover.trim()
    ? toFileUrl(epDir, raw.cover, warnings, `${dirName}.cover`)
    : null;

  return {
    number,
    title: typeof raw.title === 'string' ? raw.title : '',
    quote: typeof raw.quote === 'string' ? raw.quote : '',
    quoteBy: typeof raw.quoteBy === 'string' ? raw.quoteBy : '',
    cover,
    dir: dirName,
    start,
    defaultEntry,
    nodes,
    nextEpisode: Number.isFinite(raw.nextEpisode) ? raw.nextEpisode : null,
  };
}

async function loadEpisodes() {
  const result = { episodes: [], warnings: [] };

  let entries;
  try {
    entries = await fsp.readdir(ASSETS_ROOT, { withFileTypes: true });
  } catch (err) {
    result.warnings.push(`无法读取素材目录：${ASSETS_ROOT}（${err.message}）`);
    return result;
  }

  const dirs = entries
    .filter((e) => e.isDirectory() && /^ep\d+$/i.test(e.name))
    .map((e) => ({ name: e.name, number: Number(e.name.replace(/\D/g, '')) }))
    .filter((e) => Number.isFinite(e.number) && e.number > 0)
    .sort((a, b) => a.number - b.number);

  for (const dir of dirs) {
    const epDir = path.join(ASSETS_ROOT, dir.name);
    let files;
    try {
      files = await fsp.readdir(epDir);
    } catch {
      result.warnings.push(`无法读取 ${dir.name}`);
      continue;
    }
    const nodeFile = files.find((f) => /^nodes_.*\.json$/i.test(f));
    if (!nodeFile) {
      result.warnings.push(`${dir.name} 缺少 nodes_*.json`);
      continue;
    }
    try {
      const raw = JSON.parse(await fsp.readFile(path.join(epDir, nodeFile), 'utf8'));
      result.episodes.push(normalizeEpisode(raw, epDir, dir.name, dir.number, result.warnings));
    } catch (err) {
      result.warnings.push(`${dir.name}/${nodeFile} 读取失败：${err.message}`);
    }
  }

  if (!result.episodes.length) {
    result.warnings.push(`素材目录里没有可用的剧集：${ASSETS_ROOT}`);
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* 窗口                                                                */
/* ------------------------------------------------------------------ */

function sendFullscreenState(value) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('window:fullscreen', value);
  }
}

function toggleFullscreen() {
  if (!mainWindow) return false;
  if (process.platform === 'darwin') {
    const next = !mainWindow.isSimpleFullScreen();
    mainWindow.setSimpleFullScreen(next);
    sendFullscreenState(next);
    return next;
  }
  const next = !mainWindow.isFullScreen();
  mainWindow.setFullScreen(next);
  sendFullscreenState(next);
  return next;
}

function isFullscreen() {
  if (!mainWindow) return false;
  return process.platform === 'darwin'
    ? mainWindow.isSimpleFullScreen()
    : mainWindow.isFullScreen();
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 720,
    useContentSize: true,
    minWidth: 720,
    minHeight: 405,
    show: false,
    backgroundColor: '#000000',
    title: APP_NAME,
    icon: path.join(ASSETS_ROOT, 'ui', 'app_icon.png'),
    autoHideMenuBar: true,
    fullscreenable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
      devTools: !app.isPackaged,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
    if (process.env.SV_TEST_OFFSCREEN) {
      // 仅用于自动化验收：把窗口移到屏幕外，避免测试时被人误点
      mainWindow.setPosition(-3200, -3200);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());

  // 拦截无关的浏览器快捷键：刷新/查找/打印/开发者工具/另存为。
  // 播放本身没有任何跳转快捷键。
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const key = String(input.key || '').toLowerCase();
    const mod = input.control || input.meta;
    if (mod && ['r', 'f', 'i', 'j', 'p', 's', 'u', 'g'].includes(key)) {
      event.preventDefault();
    }
    if (key === 'f5') event.preventDefault();
  });

  mainWindow.on('enter-full-screen', () => sendFullscreenState(true));
  mainWindow.on('leave-full-screen', () => sendFullscreenState(false));
  mainWindow.on('resize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:resized');
    }
  });

  if (process.env.SV_LOG) {
    mainWindow.webContents.on('console-message', (...args) => {
      const details = args[1];
      const message = details && typeof details === 'object' ? details.message : args[2];
      console.log('[renderer]', message);
    });
    mainWindow.on('close', () => console.log('[main] window close'));
    mainWindow.on('closed', () => console.log('[main] window closed'));
    mainWindow.webContents.on('render-process-gone', (_e, details) =>
      console.log('[main] render-process-gone', JSON.stringify(details))
    );
    mainWindow.webContents.on('unresponsive', () => console.log('[main] unresponsive'));
  }
}

function buildMenu() {
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null);
    return;
  }
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: APP_NAME,
        submenu: [
          { role: 'about', label: `关于 ${APP_NAME}` },
          { type: 'separator' },
          {
            label: '退出',
            accelerator: 'Command+Q',
            click: () => {
              askQuit(saveData ? saveData.lastEpisode : 1);
            },
          },
        ],
      },
    ])
  );
}

async function askQuit(episode) {
  if (!mainWindow || quitDialogOpen) return false;
  quitDialogOpen = true;
  try {
    const ep = Number.isFinite(episode) ? episode : 1;
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      buttons: ['继续观看', '退出游戏'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
      title: '退出',
      message: '确定要退出《圣女必须自愿》吗？',
      detail: `下次打开会从第 ${ep} 集开始。`,
    });
    if (response === 1) {
      persistSaveSync();
      app.quit();
    }
    return response === 1;
  } finally {
    quitDialogOpen = false;
  }
}

/* ------------------------------------------------------------------ */
/* IPC                                                                 */
/* ------------------------------------------------------------------ */

function registerIpc() {
  ipcMain.handle('app:bootstrap', async () => {
    if (!episodesCache) episodesCache = await loadEpisodes();
    if (!saveData) saveData = await loadSave();
    return {
      episodes: episodesCache.episodes,
      warnings: episodesCache.warnings,
      save: saveData,
      platform: process.platform,
      version: app.getVersion(),
      assetsRoot: ASSETS_ROOT,
      assetsRootUrl: pathToFileURL(ASSETS_ROOT).href,
    };
  });

  ipcMain.handle('save:update', (_event, patch) => {
    if (!saveData || !patch || typeof patch !== 'object') return saveData;
    if (Number.isInteger(patch.lastEpisode) && patch.lastEpisode > 0) {
      saveData.lastEpisode = patch.lastEpisode;
    }
    if (Array.isArray(patch.completed)) {
      saveData.completed = Array.from(
        new Set(patch.completed.filter((n) => Number.isInteger(n) && n > 0))
      ).sort((a, b) => a - b);
    }
    persistSave();
    return saveData;
  });

  ipcMain.handle('save:progress', (_event, patch) => {
    if (!saveData || !patch || typeof patch !== 'object') return saveData;
    const number = Number(patch.episode);
    if (!Number.isInteger(number) || number <= 0) return saveData;

    const key = String(number);
    const prev = saveData.episodes[key] || { node: null, completed: false, at: null };
    const alreadyCompleted = prev.completed === true
      || (saveData.completed || []).includes(number);
    const completed = typeof patch.completed === 'boolean' ? patch.completed : alreadyCompleted;
    const node = typeof patch.node === 'string' && patch.node
      ? patch.node
      : (completed ? null : prev.node);

    saveData.episodes[key] = {
      node: node || null,
      completed,
      at: new Date().toISOString(),
    };

    if (completed) {
      saveData.completed = Array.from(
        new Set([...(saveData.completed || []), number])
      ).sort((a, b) => a - b);
    }

    persistSave();
    return saveData;
  });

  ipcMain.handle('save:append-flag', (_event, flag) => {
    if (!saveData || !flag || typeof flag !== 'object') return saveData;
    const clean = {
      episode: Number.isFinite(flag.episode) ? flag.episode : 0,
      node: String(flag.node || ''),
      label: String(flag.label || ''),
      to: String(flag.to || ''),
      at: new Date().toISOString(),
    };
    saveData.flags.push(clean);
    if (saveData.flags.length > 500) saveData.flags.shift();
    persistSave();
    return saveData;
  });

  ipcMain.handle('save:settings', (_event, settings) => {
    if (!saveData || !settings || typeof settings !== 'object') return saveData;
    if (Number.isFinite(settings.volume)) {
      saveData.settings.volume = Math.min(100, Math.max(0, Math.round(settings.volume)));
    }
    if (typeof settings.muted === 'boolean') {
      saveData.settings.muted = settings.muted;
    }
    persistSave();
    return saveData;
  });

  ipcMain.handle('save:reset', () => {
    if (!saveData) saveData = defaultSave();
    saveData.lastEpisode = 1;
    saveData.completed = [];
    saveData.episodes = {};
    saveData.flags = [];
    persistSave();
    return saveData;
  });

  ipcMain.handle('window:toggle-fullscreen', () => toggleFullscreen());
  ipcMain.handle('window:is-fullscreen', () => isFullscreen());

  ipcMain.handle('app:request-quit', async (_event, info) => {
    const episode = info && Number.isFinite(info.episode) ? info.episode : 1;
    return askQuit(episode);
  });

  ipcMain.handle('app:quit', () => {
    persistSaveSync();
    app.quit();
  });
}

/* ------------------------------------------------------------------ */
/* 生命周期                                                            */
/* ------------------------------------------------------------------ */

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    // 完全离线：任何 http(s) / ws 请求一律拒绝，素材只从本地文件读取
    session.defaultSession.webRequest.onBeforeRequest(
      { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
      (_details, callback) => callback({ cancel: true })
    );

    buildMenu();
    registerIpc();
    createWindow();
  });

  app.on('window-all-closed', () => {
    if (process.env.SV_LOG) console.log('[main] window-all-closed');
    persistSaveSync();
    app.quit();
  });

  app.on('before-quit', () => {
    if (process.env.SV_LOG) console.log('[main] before-quit');
    persistSaveSync();
  });

  app.on('will-quit', () => {
    if (process.env.SV_LOG) console.log('[main] will-quit');
  });

  app.on('child-process-gone', (_event, details) => {
    if (process.env.SV_LOG) console.log('[main] child-process-gone', JSON.stringify(details));
  });
}
