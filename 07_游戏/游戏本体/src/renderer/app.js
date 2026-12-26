'use strict';

/**
 * 《圣女必须自愿》播放引擎（渲染进程）
 *
 * 规则固化在这里，剧情结构全部来自 assets/epN/nodes_*.json：
 *  - 段与段硬切，绝不快进 / 跳过 / 拖动
 *  - 视频播完停在最后一帧；选项节点停 0.6s 后淡入三个按钮
 *  - 选项一律同权，无默认选中、无序号
 *  - 失败占位：3 秒黑场字卡 + 主教一句 + 回到原选项
 */

const STAGE_W = 1280;
const STAGE_H = 720;
const CHOICE_DELAY_MS = 600;
const CARD_DEFAULT_SECONDS = 3;
const FADE_MS = 200;
const CHOICE_GUARD_MS = 260;

const api = window.gameAPI;

const dom = {
  viewport: document.getElementById('viewport'),
  stage: document.getElementById('stage'),
  mediaLayer: document.getElementById('media-layer'),
  audioLayer: document.getElementById('audio-layer'),
  stillLayer: document.getElementById('still-layer'),
  qteLayer: document.getElementById('qte-layer'),
  videoTextLayer: document.getElementById('video-text-layer'),
  subtitleLayer: document.getElementById('subtitle-layer'),
  answerWrap: document.getElementById('answer-frame-wrap'),
  answerFrame: document.getElementById('answer-frame'),
  choices: document.getElementById('choices'),
  interaction: document.getElementById('interaction'),
  card: document.getElementById('card'),
  cardText: document.getElementById('card-text'),
  paperInsert: document.getElementById('paper-insert'),
  paperInsertLines: document.getElementById('paper-insert-lines'),
  toolbar: document.getElementById('toolbar'),
  mute: document.getElementById('btn-mute'),
  volume: document.getElementById('volume'),
  volumeValue: document.getElementById('volume-value'),
  fullscreen: document.getElementById('btn-fullscreen'),
  menuWrap: document.getElementById('menu-wrap'),
  menu: document.getElementById('menu'),
  menuButton: document.getElementById('btn-menu'),
  restart: document.getElementById('btn-restart'),
  quit: document.getElementById('btn-quit'),
  menuHome: document.getElementById('btn-home'),
  home: document.getElementById('home'),
  homePhoto: document.getElementById('home-photo'),
  homeMetaEp: document.getElementById('home-meta-ep'),
  homeMetaName: document.getElementById('home-meta-name'),
  homeMetaEn: document.getElementById('home-meta-en'),
  homeRailEp: document.getElementById('home-rail-ep'),
  homeRailEn: document.getElementById('home-rail-en'),
  homeFolio: document.getElementById('home-folio'),
  homeFoot: document.getElementById('home-foot-text'),
  homeContinue: document.getElementById('btn-home-continue'),
  labelHomeContinue: document.getElementById('label-home-continue'),
  homeStart: document.getElementById('btn-home-start'),
  labelHomeStart: document.getElementById('label-home-start'),
  homeChapters: document.getElementById('btn-home-chapters'),
  homeQuit: document.getElementById('btn-home-quit'),
  chapters: document.getElementById('chapters'),
  book: document.getElementById('chapter-book'),
  bookLeftInner: document.querySelector('#chapter-book .page-left .page-inner'),
  bookRightInner: document.querySelector('#chapter-book .page-right .page-inner'),
  bookTabs: document.getElementById('book-tabs'),
  bookCounter: document.getElementById('book-counter'),
  bookPrev: document.getElementById('book-prev'),
  bookNext: document.getElementById('book-next'),
  bookBack: document.getElementById('book-back'),
  bookmark: document.getElementById('bookmark-no'),
  choiceStack: document.getElementById('choice-stack'),
  error: document.getElementById('error'),
  errorMessage: document.getElementById('error-message'),
  traceLayer: document.getElementById('trace-layer'),
  returnHome: document.getElementById('btn-return-home'),
  returnMask: document.getElementById('return-home-mask'),
  returnDialog: document.getElementById('return-home-dialog'),
  returnCancel: document.getElementById('btn-return-cancel'),
  returnConfirm: document.getElementById('btn-return-confirm'),
};

const state = {
  episodes: [],
  warnings: [],
  assetsRootUrl: null,
  book: {
    entries: [],
    spread: 0,
    turning: false,
  },
  ep: null,
  save: null,
  videos: new Map(),
  audios: new Map(),
  activeVideo: null,
  currentId: null,
  choicesNode: null,
  choicesVisible: false,
  choosing: false,
  choiceReadyAt: 0,
  choiceTimer: null,
  chainTimer: null,
  epoch: 0,
  episodeDone: false,
  volume: 100,
  muted: false,
  audioCancel: null,
  currentAudio: null,
  interaction: null,
  completedInteractions: new Set(),
  timedCue: null,
  overlayRaf: null,
  overlayPaperKey: null,
  overlayTextKey: null,
  postVoiceAudio: null,
  postVoiceTimer: null,
  reviewAudio: null,
  reviewSeq: 0,
  errorShown: false,
  answerHandled: false,
  qteController: null,
  qteAttempts: {},
  stillSrc: null,
  trace: null,
  reviewTimer: null,
  returnMaskOpen: false,
  returnWasPlaying: false,
  returnPendingEnded: null,
  returnFocusBack: null,
};

/* ------------------------------------------------------------------ */
/* 小工具                                                              */
/* ------------------------------------------------------------------ */

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 播放 / 选项 / 画圈 / 字卡 阶段都要有稳定的中途回首页入口
const RETURN_HOME_PHASES = new Set(['playing', 'choices', 'trace', 'card', 'ended']);

function setPhase(phase) {
  dom.stage.dataset.phase = phase;
  updateReturnHome(phase);
}

function updateReturnHome(phase) {
  if (!dom.returnHome) return;
  const visible = RETURN_HOME_PHASES.has(phase) && !state.returnMaskOpen;
  dom.returnHome.hidden = !visible;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/* ------------------------------------------------------------------ */
/* 舞台尺寸 / 窗口                                                     */
/* ------------------------------------------------------------------ */

function layout() {
  const vw = dom.viewport.clientWidth || window.innerWidth;
  const vh = dom.viewport.clientHeight || window.innerHeight;
  const scale = Math.min(vw / STAGE_W, vh / STAGE_H);
  dom.stage.style.transform = `scale(${scale})`;
  dom.stage.style.left = `${(vw - STAGE_W * scale) / 2}px`;
  dom.stage.style.top = `${(vh - STAGE_H * scale) / 2}px`;
}

/* ------------------------------------------------------------------ */
/* 音量 / 静音                                                         */
/* ------------------------------------------------------------------ */

function applyVolume() {
  for (const video of state.videos.values()) {
    video.volume = state.volume / 100;
    video.muted = state.muted;
  }
  for (const audio of state.audios.values()) {
    audio.volume = state.volume / 100;
    audio.muted = state.muted;
  }
}

let settingsTimer = null;

function saveSettingsSoon() {
  clearTimeout(settingsTimer);
  settingsTimer = setTimeout(() => {
    if (!state.save) return;
    api.save
      .settings({ volume: state.volume, muted: state.muted })
      .then((save) => {
        state.save = save;
      })
      .catch(() => {});
  }, 300);
}

function renderMuteButton() {
  dom.mute.classList.toggle('is-muted', state.muted);
  dom.mute.title = state.muted ? '取消静音（M）' : '静音（M）';
  dom.mute.setAttribute('aria-label', state.muted ? '取消静音' : '静音');
}

function setMuted(value, { persist = true } = {}) {
  state.muted = Boolean(value);
  renderMuteButton();
  applyVolume();
  if (persist) saveSettingsSoon();
}

function setVolume(value, { persist = true } = {}) {
  state.volume = clamp(Math.round(Number(value)), 0, 100);
  dom.volume.value = String(state.volume);
  dom.volumeValue.textContent = `${state.volume}%`;
  if (state.volume > 0 && state.muted) {
    state.muted = false;
    renderMuteButton();
  }
  applyVolume();
  if (persist) saveSettingsSoon();
}

/* ------------------------------------------------------------------ */
/* 媒体准备                                                            */
/* ------------------------------------------------------------------ */

function createVideoElement(node) {
  const video = document.createElement('video');
  video.className = 'media';
  video.preload = 'auto';
  video.playsInline = true;
  video.controls = false;
  video.disablePictureInPicture = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('disablepictureinpicture', '');
  video.setAttribute('controlslist', 'nodownload noplaybackrate nofullscreen');
  video.dataset.node = node.id;
  video.src = node.video;
  video.volume = state.volume / 100;
  video.muted = state.muted;

  video.addEventListener('ended', () => handleVideoEnded(node.id, video));
  video.addEventListener('error', () => {
    if (state.currentId === node.id && state.activeVideo === video) {
      showError(`视频无法播放：${node.id}`);
    }
  });
  video.addEventListener('contextmenu', (event) => event.preventDefault());

  dom.mediaLayer.appendChild(video);
  state.videos.set(node.id, video);
  try {
    video.load();
  } catch {
    /* 忽略：play 时会再次报错 */
  }
  return video;
}

function createAudioElement(url, key) {
  if (!url || state.audios.has(url)) return;
  const audio = new Audio();
  audio.preload = 'auto';
  audio.src = url;
  audio.volume = state.volume / 100;
  audio.muted = state.muted;
  audio.dataset.key = key;
  dom.audioLayer.appendChild(audio);
  state.audios.set(url, audio);
}

function prepareEpisode(episode) {
  clearVideoOverlays();
  stopPostVoice();
  clearQte();
  state.qteAttempts = {};
  cancelCurrentAudio();
  clearTimeout(state.choiceTimer);
  state.choiceTimer = null;

  for (const video of state.videos.values()) {
    video.pause();
    video.removeAttribute('src');
    try {
      video.load();
    } catch {
      /* 忽略 */
    }
    video.remove();
  }
  state.videos.clear();
  state.activeVideo = null;

  for (const audio of state.audios.values()) {
    audio.pause();
    audio.removeAttribute('src');
    audio.remove();
  }
  state.audios.clear();

  for (const node of Object.values(episode.nodes)) {
    if (node.video) createVideoElement(node);
    if (node.audio) createAudioElement(node.audio, node.id);
    if (node.choices) {
      node.choices.forEach((choice, index) => {
        if (choice.voice) {
          createAudioElement(choice.voice, `${node.id}:choice${index}`);
        }
      });
    }
  }

  // 预加载本集所有停帧：节点切换时 showStill 可直接命中缓存，
  // 不再让上一张 Claude 停帧多挂一帧等新图解码。
  const stills = new Set();
  for (const node of Object.values(episode.nodes)) {
    if (node.still) stills.add(node.still);
    if (Array.isArray(node.reviewLines)) {
      for (const line of node.reviewLines) {
        if (line.still) stills.add(line.still);
      }
    }
  }
  for (const src of stills) {
    const img = new Image();
    img.decoding = 'async';
    img.src = src;
  }
}

/* ------------------------------------------------------------------ */
/* 音频播放                                                            */
/* ------------------------------------------------------------------ */

function cancelCurrentAudio() {
  if (state.currentAudio) {
    try {
      state.currentAudio.pause();
    } catch {
      /* 忽略 */
    }
    state.currentAudio = null;
  }
  if (state.audioCancel) {
    const cancel = state.audioCancel;
    state.audioCancel = null;
    cancel();
  }
}

function playAudioOnce(url) {
  return new Promise((resolve) => {
    const audio = state.audios.get(url);
    if (!audio) {
      resolve();
      return;
    }

    let done = false;
    let timer = null;

    const finish = () => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      audio.removeEventListener('ended', finish);
      audio.removeEventListener('error', finish);
      if (state.audioCancel === finish) state.audioCancel = null;
      if (state.currentAudio === audio) state.currentAudio = null;
      resolve();
    };

    state.audioCancel = finish;
    state.currentAudio = audio;

    try {
      audio.pause();
      audio.currentTime = 0;
    } catch {
      /* 忽略 */
    }
    audio.volume = state.volume / 100;
    audio.muted = state.muted;
    audio.addEventListener('ended', finish, { once: true });
    audio.addEventListener('error', finish, { once: true });
    timer = setTimeout(finish, 30000);
    audio.play().catch(() => finish());
  });
}

/* ------------------------------------------------------------------ */
/* 画面                                                                */
/* ------------------------------------------------------------------ */

function activateVideo(video) {
  if (state.activeVideo && state.activeVideo !== video) {
    state.activeVideo.pause();
    state.activeVideo.classList.remove('active');
  }
  state.activeVideo = video;
  video.classList.add('active');
}

function showChoices(node) {
  state.choicesNode = node;
  state.choicesVisible = true;
  state.choosing = false;
  state.choiceReadyAt = performance.now() + CHOICE_GUARD_MS;

  const stack = dom.choiceStack || dom.choices;
  stack.innerHTML = '';
  node.choices.forEach((choice, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn choice';
    button.dataset.index = String(index);
    button.dataset.to = choice.to || '';
    button.innerHTML = '<svg class="crest" aria-hidden="true"><use href="#claude-mark"></use></svg>';
    const label = document.createElement('span');
    label.textContent = choice.label;
    button.appendChild(label);
    button.addEventListener('click', () => {
      choose(index);
    });
    stack.appendChild(button);
  });

  dom.choices.classList.add('visible');
  dom.choices.setAttribute('aria-hidden', 'false');
  setPhase('choices');
}

function hideChoices() {
  state.choicesVisible = false;
  dom.choices.classList.remove('visible');
  dom.choices.setAttribute('aria-hidden', 'true');
}

function showCard(text) {
  clearVideoOverlays();
  dom.cardText.textContent = text || '转旁听';
  dom.card.classList.add('visible');
  dom.card.setAttribute('aria-hidden', 'false');
}

function hideCard() {
  dom.card.classList.remove('visible');
  dom.card.setAttribute('aria-hidden', 'true');
}

/* ------------------------------------------------------------------ */
/* 视频内纸条卡面特写                                                  */
/* ------------------------------------------------------------------ */

function hidePaperInsert() {
  if (!dom.paperInsert) return;
  dom.paperInsert.hidden = true;
  if (dom.paperInsertLines) dom.paperInsertLines.textContent = '';
  state.overlayPaperKey = null;
}

function showPaperInsert(lines) {
  if (!dom.paperInsert || !dom.paperInsertLines) return;
  if (!Array.isArray(lines) || !lines.length) {
    hidePaperInsert();
    return;
  }
  const key = lines.join('|');
  if (state.overlayPaperKey === key && !dom.paperInsert.hidden) return;
  state.overlayPaperKey = key;
  dom.paperInsertLines.textContent = lines.join('\n');
  dom.paperInsert.hidden = false;
}

function clearVideoOverlays() {
  if (state.overlayRaf) {
    cancelAnimationFrame(state.overlayRaf);
    state.overlayRaf = null;
  }
  hidePaperInsert();
  hideVideoText();
}

function hideVideoText() {
  if (!dom.videoTextLayer) return;
  dom.videoTextLayer.hidden = true;
  dom.videoTextLayer.innerHTML = '';
  state.overlayTextKey = null;
}

function showVideoText(text) {
  if (!dom.videoTextLayer || !text || !Array.isArray(text.lines) || !text.lines.length) {
    hideVideoText();
    return;
  }

  const key = [
    text.at, text.until, text.x, text.y, text.w, text.h,
    text.fontPx, text.lineHeight, text.letterSpacing, text.color, text.font,
    text.skewY, text.lines.join('|'),
  ].join('|');
  if (state.overlayTextKey === key && !dom.videoTextLayer.hidden) return;
  state.overlayTextKey = key;

  dom.videoTextLayer.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'video-text-box';
  box.style.left = `${text.x}px`;
  box.style.top = `${text.y}px`;
  box.style.width = `${text.w}px`;
  box.style.height = `${text.h}px`;
  box.style.color = text.color;
  box.style.fontFamily = text.font === 'song' ? 'var(--song)' : 'var(--ui)';
  box.style.fontSize = `${text.fontPx}px`;
  box.style.lineHeight = String(text.lineHeight);
  box.style.letterSpacing = `${text.letterSpacing}em`;
  if (Number.isFinite(text.skewY) && text.skewY !== 0) {
    box.style.transform = `perspective(560px) rotateY(2.6deg) skewY(${text.skewY}deg)`;
  }

  for (const line of text.lines) {
    const span = document.createElement('span');
    span.className = 'video-text-line';
    span.textContent = line;
    box.appendChild(span);
  }
  dom.videoTextLayer.appendChild(box);
  dom.videoTextLayer.hidden = false;
}

function updateVideoOverlays(node, video) {
  if (!node || !video) return;
  const t = Number(video.currentTime) || 0;

  const paper = node.paper || null;
  const until = paper && paper.until != null && Number.isFinite(Number(paper.until))
    ? Number(paper.until)
    : Infinity;
  if (paper && t >= Number(paper.at) && t < until) {
    showPaperInsert(paper.lines || []);
  } else if (state.overlayPaperKey !== null) {
    hidePaperInsert();
  }

  const text = node.videoText || null;
  if (text) {
    const textUntil = text.until != null && Number.isFinite(Number(text.until))
      ? Number(text.until)
      : Infinity;
    if (t >= Number(text.at) && t < textUntil) {
      showVideoText(text);
    } else if (state.overlayTextKey !== null) {
      hideVideoText();
    }
  }
}

function attachVideoOverlays(node, video) {
  clearVideoOverlays();
  if (!node || (!node.paper && !node.videoText)) return;

  const tick = () => {
    if (state.currentId !== node.id || state.activeVideo !== video) return;
    updateVideoOverlays(node, video);
    state.overlayRaf = requestAnimationFrame(tick);
  };
  state.overlayRaf = requestAnimationFrame(tick);
}

/* ------------------------------------------------------------------ */
/* 第03集：答复页                                                      */
/* ------------------------------------------------------------------ */

function showAnswerFrame(node) {
  clearVideoOverlays();
  stopPostVoice();
  if (!dom.answerWrap || !dom.answerFrame) {
    showError('找不到答复页容器');
    return;
  }
  state.answerHandled = false;
  dom.answerWrap.hidden = false;
  dom.answerFrame.src = node.frame;
  setPhase('answer');
}

function hideAnswerFrame() {
  state.answerHandled = true;
  stopPostVoice();
  if (!dom.answerWrap) return;
  dom.answerWrap.hidden = true;
  if (dom.answerFrame) dom.answerFrame.src = 'about:blank';
}

// 答复页的出结果视频：先盖住 iframe（保留页面里的结案/转旁听字卡），
// 播完再揭开，避免黑场，也避免父层再叠一张同句字卡。
function coverAnswerFrame() {
  if (!dom.answerWrap) return;
  dom.answerWrap.hidden = true;
}

function revealAnswerFrame() {
  if (!dom.answerWrap) return;
  dom.answerWrap.hidden = false;
}

function hidePostVoiceSubtitle() {
  if (!dom.subtitleLayer) return;
  dom.subtitleLayer.innerHTML = '';
  dom.subtitleLayer.classList.remove('is-visible');
}

function showPostVoiceSubtitle(node) {
  if (!dom.subtitleLayer) return;
  const subtitle = node && node.postVoiceSubtitle ? node.postVoiceSubtitle : null;
  if (!subtitle || !Array.isArray(subtitle.lines) || !subtitle.lines.length) {
    hidePostVoiceSubtitle();
    return;
  }

  dom.subtitleLayer.innerHTML = '';
  const line = document.createElement('div');
  line.className = 'post-voice-subtitle';
  line.style.color = subtitle.color || '#B9C0C6';
  for (const text of subtitle.lines) {
    const span = document.createElement('span');
    span.className = 'post-voice-subtitle-line';
    span.textContent = text;
    line.appendChild(span);
  }
  dom.subtitleLayer.appendChild(line);
  // 下一帧再挂可见类，保证淡入过渡从 0 开始
  requestAnimationFrame(() => {
    if (dom.subtitleLayer && dom.subtitleLayer.contains(line)) {
      dom.subtitleLayer.classList.add('is-visible');
    }
  });
}

function stopPostVoice() {
  clearTimeout(state.postVoiceTimer);
  state.postVoiceTimer = null;
  hidePostVoiceSubtitle();
  if (state.postVoiceAudio) {
    state.postVoiceAudio.onended = null;
    state.postVoiceAudio.onerror = null;
    state.postVoiceAudio.pause();
    state.postVoiceAudio.currentTime = 0;
    state.postVoiceAudio = null;
  }
}

function playPostVoice(node) {
  stopPostVoice();
  if (!node || !node.postVoice) return;
  const delayMs = Math.max(0, Number(node.postVoiceDelay) || 0) * 1000;
  state.postVoiceTimer = setTimeout(() => {
    const audio = new Audio(node.postVoice);
    audio.volume = state.volume / 100;
    audio.muted = state.muted;
    state.postVoiceAudio = audio;

    const finish = () => {
      if (state.postVoiceAudio !== audio) return;
      hidePostVoiceSubtitle();
    };
    audio.onended = finish;
    audio.onerror = finish;

    showPostVoiceSubtitle(node);
    audio.play().catch(() => {
      finish();
      if (state.postVoiceAudio === audio) state.postVoiceAudio = null;
    });
  }, delayMs);
}

/* ------------------------------------------------------------------ */
/* 第04集：QTE                                                        */
/* ------------------------------------------------------------------ */

function clearQte() {
  if (state.qteController) {
    try {
      state.qteController.abort();
    } catch {
      /* 忽略 */
    }
    state.qteController = null;
  }
  if (dom.qteLayer) dom.qteLayer.innerHTML = '';
  clearStill();
}

function showStill(src, { dim = false, fadeMs = 0, zoomMs = 0 } = {}) {
  return new Promise((resolve) => {
    if (!dom.stillLayer) {
      resolve();
      return;
    }
    const layer = dom.stillLayer;
    const prev = Array.from(layer.querySelectorAll('.qte-still')).pop() || null;
    layer.classList.toggle('is-choice-still', Boolean(dim));

    // 同一张图不重复解码；批阅段靠 still 变化做切镜，不在这里硬切。
    if (prev && state.stillSrc === src) {
      resolve();
      return;
    }

    // 先加载新图，再换掉旧图。否则旧图已经清空、新图还没解码，
    // 底下仍在 active 的上一条视频会露出一帧（第05集表现为 Claude 在桌前闪一下）。
    const img = new Image();
    img.className = 'qte-still';
    img.alt = '';
    if (zoomMs > 0) {
      img.style.animation = `review-still-zoom ${Math.max(0, Number(zoomMs) || 0)}ms ease-out both`;
    }
    let settled = false;
    const commit = () => {
      if (settled) return;
      settled = true;
      if (!dom.stillLayer) {
        resolve();
        return;
      }
      const fade = Math.max(0, Number(fadeMs) || 0);
      if (!prev || fade <= 0) {
        layer.innerHTML = '';
        layer.appendChild(img);
        img.style.opacity = '1';
        state.stillSrc = src;
        resolve();
        return;
      }

      // 双图叠化：旧图保持不透明，新图从 0 淡到 1，避免中间露出底下的视频。
      img.style.opacity = '0';
      img.style.transition = `opacity ${fade}ms ease`;
      layer.appendChild(img);
      void img.offsetWidth;
      requestAnimationFrame(() => {
        img.style.opacity = '1';
      });
      setTimeout(() => {
        if (prev.parentNode === layer) prev.remove();
        img.style.transition = '';
      }, fade + 80);
      state.stillSrc = src;
      resolve();
    };
    img.onload = commit;
    img.onerror = commit;
    img.src = src;
    // 本集停帧在 prepareEpisode 已预加载；缓存命中时同步 commit，
    // 避免上一张 Claude 停帧再挂一帧。
    if (img.complete && img.naturalWidth) commit();
  });
}

function clearStill() {
  if (!dom.stillLayer) return;
  dom.stillLayer.innerHTML = '';
  dom.stillLayer.classList.remove('is-choice-still');
  state.stillSrc = null;
}

async function showQteNode(node) {
  clearQte();
  if (node.still) await showStill(node.still);
  if (!state.ep || state.currentId !== node.id) return;
  if (!window.SacredQTE) {
    showError('QTE 模块没有加载');
    return;
  }

  const attempt = (state.qteAttempts[node.id] || 0) + 1;
  state.qteAttempts[node.id] = attempt;

  let controller;
  try {
    controller = window.SacredQTE.mountRingQTE(dom.qteLayer, node.qte || {}, {
      onResult(result) {
        const exit = node.exits && node.exits[result] ? node.exits[result] : null;
        recordInteractionFlag(node, `ep4_qte_result:${result}`, exit || '');
        if (result === 'second') recordInteractionFlag(node, 'remember', exit || '');
        if (exit) {
          playNode(exit);
        } else {
          showError(`QTE 出口缺失：${result}`);
        }
      },
      onFeedback() {
        // 判定音效暂由视频/现场声承担；不在这里叠滴答。
      },
    });
  } catch (err) {
    showError(`QTE 无法启动：${err && err.message ? err.message : err}`);
    return;
  }

  state.qteController = controller;
  controller.start({ attempt, showHint: false });
}

/* ------------------------------------------------------------------ */
/* 第 05 集：静帧选项（choiceStill）                                   */
/* ------------------------------------------------------------------ */

// 失败段回到这里时只重新显示停帧，不重播前面 5 秒的视频
async function showChoiceStill(node) {
  clearTrace();
  if (node.still) await showStill(node.still, { dim: true });
  if (!state.ep || state.currentId !== node.id) return;

  setPhase('choices');
  const epoch = state.epoch;
  clearTimeout(state.choiceTimer);
  state.choiceTimer = setTimeout(() => {
    if (state.epoch !== epoch) return;
    if (state.currentId !== node.id) return;
    showChoices(node);
  }, CHOICE_DELAY_MS);
}

/* ------------------------------------------------------------------ */
/* 第 05 集：批阅段（review）                                          */
/* 回到第一条 / 念完 / 批评日记 / 呈批 / 批阅合格，再进日课纸。         */
/* ------------------------------------------------------------------ */

function clearReview() {
  state.reviewSeq += 1;
  clearTimeout(state.reviewTimer);
  state.reviewTimer = null;
  if (state.reviewAudio) {
    try {
      state.reviewAudio.onended = null;
      state.reviewAudio.onerror = null;
      state.reviewAudio.pause();
      state.reviewAudio.currentTime = 0;
    } catch {
      /* 忽略 */
    }
    state.reviewAudio = null;
  }
  hidePostVoiceSubtitle();
}

function playReviewLine(item, token) {
  return new Promise((resolve) => {
    if (token !== state.reviewSeq) {
      resolve();
      return;
    }
    const minimum = Math.max(0, Number(item.holdMs) || 0);
    const pause = Math.max(0, Number(item.pauseMs) || 0);
    if (!item.voice) {
      state.reviewTimer = setTimeout(resolve, Math.max(600, minimum) + pause);
      return;
    }

    const audio = new Audio(item.voice);
    audio.volume = state.volume / 100;
    audio.muted = state.muted;
    state.reviewAudio = audio;
    const started = performance.now();
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (state.reviewAudio === audio) state.reviewAudio = null;
      const remaining = Math.max(0, minimum - (performance.now() - started));
      state.reviewTimer = setTimeout(resolve, remaining + pause);
    };
    audio.onended = finish;
    audio.onerror = finish;
    audio.play().catch(finish);
  });
}

async function showReviewNode(node) {
  clearReview();
  const lines = Array.isArray(node.reviewLines) ? node.reviewLines : [];
  const first = lines[0] || null;
  if (node.still) {
    await showStill(node.still, {
      zoomMs: first && first.still === node.still ? Math.max(0, Number(first.stillZoomMs) || 0) : 0,
    });
  }
  if (!state.ep || state.currentId !== node.id) return;

  setPhase('review');
  const epoch = state.epoch;
  const token = ++state.reviewSeq;

  for (const item of lines) {
    if (epoch !== state.epoch || state.currentId !== node.id || token !== state.reviewSeq) return;
    if (item.still && item.still !== state.stillSrc) {
      await showStill(item.still, {
        fadeMs: Math.max(0, Number(item.stillFadeMs) || 0),
        zoomMs: Math.max(0, Number(item.stillZoomMs) || 0),
      });
      if (epoch !== state.epoch || state.currentId !== node.id || token !== state.reviewSeq) return;
    }
    showPostVoiceSubtitle({
      postVoiceSubtitle: {
        lines: [item.text],
        color: item.color || '#B9C0C6',
      },
    });
    await playReviewLine(item, token);
  }

  if (epoch !== state.epoch || state.currentId !== node.id || token !== state.reviewSeq) return;
  hidePostVoiceSubtitle();
  if (node.next) playNode(node.next);
}

/* ------------------------------------------------------------------ */
/* 第 05 集：日课纸手画圈（trace）                                     */
/* ------------------------------------------------------------------ */

const SVG_NS = 'http://www.w3.org/2000/svg';
const TRACE_RAYS = 36;

function tracePencilLoop(loop, index) {
  const points = [];
  for (let i = 0; i <= 40; i += 1) {
    const angle = (Math.PI * 2 * i) / 40;
    const wobble = 1
      + 0.022 * Math.sin(angle * 3 + index * 1.7)
      + 0.012 * Math.sin(angle * 5 + index * 2.3);
    points.push({
      x: loop.cx + loop.rx * wobble * Math.cos(angle) + 0.5,
      y: loop.cy + loop.ry * wobble * Math.sin(angle) + 0.3,
    });
  }
  return points;
}

function buildTracePaper(story, layer) {
  const box = document.createElement('div');
  box.className = 'trace-paper-meta';

  if (story.title) {
    const title = document.createElement('div');
    title.className = 'trace-paper-title';
    title.style.left = `${story.titleX || 350}px`;
    title.style.top = `${story.titleY || 252}px`;
    title.textContent = story.title;
    box.appendChild(title);
  }
  if (story.number) {
    const number = document.createElement('div');
    number.className = 'trace-paper-number';
    number.style.left = `${story.numberX || 890}px`;
    number.style.top = `${story.numberY || 255}px`;
    number.textContent = story.number;
    box.appendChild(number);
  }
  for (const row of story.rows || []) {
    const label = document.createElement('div');
    label.className = 'trace-paper-row';
    label.style.left = `${row.x}px`;
    label.style.top = `${row.y}px`;
    label.textContent = row.text;
    box.appendChild(label);
  }

  if (Array.isArray(story.progress) && story.progress.length) {
    const progress = document.createElementNS(SVG_NS, 'svg');
    progress.setAttribute('class', 'trace-progress-svg');
    progress.setAttribute('viewBox', `0 0 ${STAGE_W} ${STAGE_H}`);
    progress.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    story.progress.forEach((loop, index) => {
      const path = document.createElementNS(SVG_NS, 'path');
      const points = tracePencilLoop(loop, index);
      let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
      for (let i = 1; i < points.length; i += 1) {
        d += ` L ${points[i].x.toFixed(1)} ${points[i].y.toFixed(1)}`;
      }
      path.setAttribute('d', d);
      progress.appendChild(path);
    });
    layer.appendChild(progress);
  }

  layer.appendChild(box);
}

function hideTraceCaption(layer) {
  if (!layer) return;
  const caption = layer.querySelector('.trace-caption');
  if (!caption) return;
  if (caption.hideTimer) clearTimeout(caption.hideTimer);
  caption.classList.remove('visible');
  caption.setAttribute('aria-hidden', 'true');
}

function showTraceCaption(layer, line, holdMs) {
  if (!layer || !line) return;
  let caption = layer.querySelector('.trace-caption');
  if (!caption) {
    caption = document.createElement('div');
    caption.className = 'trace-caption';
    caption.setAttribute('aria-hidden', 'true');
    layer.appendChild(caption);
  }
  // 与第 01–04 集字幕同口径：不写人名前缀，只按角色色区分说话人
  caption.innerHTML = '';
  const text = document.createElement('div');
  text.className = 'post-voice-subtitle';
  for (const item of String(line).split('\n')) {
    const row = document.createElement('span');
    row.className = 'post-voice-subtitle-line';
    row.textContent = item;
    text.appendChild(row);
  }
  caption.appendChild(text);
  if (caption.hideTimer) clearTimeout(caption.hideTimer);
  caption.classList.add('visible');
  caption.setAttribute('aria-hidden', 'false');
  if (holdMs > 0) {
    caption.hideTimer = setTimeout(() => {
      caption.classList.remove('visible');
      caption.setAttribute('aria-hidden', 'true');
    }, holdMs);
  }
}

function clearTrace() {
  const st = state.trace;
  state.trace = null;
  if (st) {
    if (st.timer) clearTimeout(st.timer);
    if (st.layer) hideTraceCaption(st.layer);
    if (st.layer) {
      st.layer.removeEventListener('pointerdown', st.onDown);
      st.layer.removeEventListener('pointermove', st.onMove);
      st.layer.removeEventListener('pointerup', st.onUp);
      st.layer.removeEventListener('pointercancel', st.onCancel);
      st.layer.removeEventListener('lostpointercapture', st.onCancel);
    }
  }
  if (dom.traceLayer) {
    dom.traceLayer.hidden = true;
    dom.traceLayer.innerHTML = '';
  }
}

function scheduleTraceComplete(st) {
  const story = st.node && st.node.traceStory;
  let delay = 600;
  if (story && story.tailLine) {
    showTraceCaption(
      st.layer,
      story.tailLine,
      0,
    );
    delay = Math.max(900, Number(story.tailHoldMs) || 1100);
  }
  st.timer = setTimeout(() => {
    if (state.trace !== st) return;
    clearTrace();
    completeEpisode();
  }, delay);
}

async function showTraceNode(node) {
  clearTrace();
  if (node.still) await showStill(node.still);
  if (!state.ep || state.currentId !== node.id) return;
  startTraceInteraction(node);
}

function traceCoverage(points, cfg) {
  const hits = new Uint8Array(TRACE_RAYS);
  let inBand = 0;
  for (const p of points) {
    const dx = p.x - cfg.center.x;
    const dy = p.y - cfg.center.y;
    const radius = Math.hypot(dx, dy);
    if (radius < cfg.minRadius || radius > cfg.maxRadius) continue;
    inBand += 1;
    let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (angle < 0) angle += 360;
    hits[Math.min(TRACE_RAYS - 1, Math.floor(angle / (360 / TRACE_RAYS)))] = 1;
  }
  let covered = 0;
  for (let i = 0; i < TRACE_RAYS; i += 1) {
    if (hits[i]) covered += 1;
  }
  return { coverage: covered / TRACE_RAYS, inBand };
}

function startTraceInteraction(node) {
  const cfg = node.trace;
  if (!cfg || !dom.traceLayer) {
    showError('画圈互动缺少配置');
    return;
  }

  clearTrace();
  const layer = dom.traceLayer;
  layer.hidden = false;
  layer.innerHTML = '';

  const band = cfg.rowBand || {
    x: 368,
    y: cfg.center.y - 46,
    w: 600,
    h: 92,
  };

  // 其余三行压暗，第四行提亮一档；不画任何提示虚线和箭头
  const top = document.createElement('div');
  top.className = 'trace-band trace-band-top';
  top.style.top = '0px';
  top.style.height = `${Math.max(0, band.y)}px`;
  const bottom = document.createElement('div');
  bottom.className = 'trace-band trace-band-bottom';
  bottom.style.top = `${band.y + band.h}px`;
  bottom.style.height = `${Math.max(0, STAGE_H - band.y - band.h)}px`;
  const row = document.createElement('div');
  row.className = 'trace-row';
  row.style.left = `${band.x}px`;
  row.style.top = `${band.y}px`;
  row.style.width = `${band.w}px`;
  row.style.height = `${band.h}px`;
  layer.append(top, bottom, row);

  if (node.traceStory) buildTracePaper(node.traceStory, layer);

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'trace-svg');
  svg.setAttribute('viewBox', `0 0 ${STAGE_W} ${STAGE_H}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('class', 'trace-stroke');
  path.setAttribute('d', '');
  const dot = document.createElementNS(SVG_NS, 'circle');
  dot.setAttribute('class', 'trace-dot');
  dot.setAttribute('r', '4');
  dot.setAttribute('cx', '-20');
  dot.setAttribute('cy', '-20');
  svg.append(path, dot);
  layer.appendChild(svg);

  const st = {
    node,
    layer,
    svg,
    path,
    dot,
    cfg,
    band,
    drawing: false,
    done: false,
    points: [],
    pointerId: null,
    stray: false,
    timer: null,
    onDown: null,
    onMove: null,
    onUp: null,
    onCancel: null,
  };

  const insidePaper = (p) => p.x >= band.x - 30 && p.x <= band.x + band.w + 30
    && p.y >= band.y - 40 && p.y <= band.y + band.h + 80;

  const redraw = () => {
    if (!st.points.length) {
      path.setAttribute('d', '');
      return;
    }
    let d = `M ${st.points[0].x.toFixed(1)} ${st.points[0].y.toFixed(1)}`;
    for (let i = 1; i < st.points.length; i += 1) {
      d += ` L ${st.points[i].x.toFixed(1)} ${st.points[i].y.toFixed(1)}`;
    }
    path.setAttribute('d', d);
  };

  const evaluate = () => {
    if (st.points.length < 6) return false;
    if (st.stray) return false;
    const { coverage, inBand } = traceCoverage(st.points, cfg);
    if (inBand < 12) return false;
    if (coverage < cfg.minCoverage) return false;
    const first = st.points[0];
    const last = st.points[st.points.length - 1];
    return Math.hypot(first.x - last.x, first.y - last.y) <= cfg.closeDistance;
  };

  const finishOk = () => {
    if (st.done) return;
    st.done = true;
    path.classList.add('is-success');
    dot.setAttribute('cx', '-20');
    try {
      layer.releasePointerCapture(st.pointerId);
    } catch {
      /* 忽略 */
    }
    scheduleTraceComplete(st);
  };

  const finishFail = () => {
    if (st.done) return;
    path.classList.add('is-fading');
    st.timer = setTimeout(() => {
      if (state.trace !== st) return;
      path.classList.remove('is-fading');
      st.points = [];
      st.drawing = false;
      st.timer = null;
      redraw();
    }, 320);
  };

  st.onDown = (event) => {
    if (st.done || st.drawing) return;
    if (event.button !== 0 || event.isPrimary === false) return;
    const p = stagePoint(event);
    if (Math.hypot(p.x - cfg.center.x, p.y - cfg.center.y) > cfg.startLeashPx) return;
    if (!insidePaper(p)) return;
    event.preventDefault();
    st.drawing = true;
    st.points = [p];
    st.stray = false;
    st.pointerId = event.pointerId;
    try {
      layer.setPointerCapture(event.pointerId);
    } catch {
      /* 忽略 */
    }
    dot.setAttribute('cx', p.x);
    dot.setAttribute('cy', p.y);
    redraw();
  };

  st.onMove = (event) => {
    const p = stagePoint(event);
    dot.setAttribute('cx', p.x);
    dot.setAttribute('cy', p.y);
    if (!st.drawing || st.done) return;
    const last = st.points[st.points.length - 1];
    if (last && Math.hypot(p.x - last.x, p.y - last.y) < 2) return;
    if (!insidePaper(p)) st.stray = true;
    st.points.push(p);
    redraw();
  };

  st.onUp = () => {
    if (!st.drawing || st.done) return;
    st.drawing = false;
    try {
      layer.releasePointerCapture(st.pointerId);
    } catch {
      /* 忽略 */
    }
    if (evaluate()) finishOk();
    else finishFail();
  };

  st.onCancel = () => {
    if (!st.drawing || st.done) return;
    st.drawing = false;
    finishFail();
  };

  layer.addEventListener('pointerdown', st.onDown);
  layer.addEventListener('pointermove', st.onMove);
  layer.addEventListener('pointerup', st.onUp);
  layer.addEventListener('pointercancel', st.onCancel);

  state.trace = st;
  setPhase('trace');
  if (node.traceStory && node.traceStory.headLine) {
    showTraceCaption(
      layer,
      node.traceStory.headLine,
      Number(node.traceStory.headHoldMs) || 3200,
    );
  }
}

// Enter：不用鼠标也能完成，播放同一个圈上动画
function autoCompleteTrace() {
  const st = state.trace;
  if (!st || st.done) return;
  const { center, targetRadius } = st.cfg;
  const r = targetRadius;
  const d = `M ${center.x + r} ${center.y}`
    + ` A ${r} ${r} 0 1 1 ${center.x - r} ${center.y}`
    + ` A ${r} ${r} 0 1 1 ${center.x + r} ${center.y}`;
  st.done = true;
  st.dot.setAttribute('cx', '-20');
  st.path.setAttribute('d', d);
  st.path.classList.add('is-success');
  scheduleTraceComplete(st);
}

/* ------------------------------------------------------------------ */
/* 全局：中途回首页                                                    */
/* ------------------------------------------------------------------ */

function setReturnDefault(which) {
  if (!dom.returnCancel || !dom.returnConfirm) return;
  const cancelDefault = which !== 'confirm';
  dom.returnCancel.classList.toggle('is-default', cancelDefault);
  dom.returnConfirm.classList.toggle('is-default', !cancelDefault);
}

function openReturnHome() {
  if (!state.ep || !dom.returnMask || state.returnMaskOpen) return;
  if (!dom.home.hidden) return;

  clearReview();
  state.returnMaskOpen = true;
  state.returnWasPlaying = false;
  state.returnPendingEnded = null;

  const video = state.activeVideo;
  if (video && !video.paused && !video.ended) {
    state.returnWasPlaying = true;
    try {
      video.pause();
    } catch {
      /* 忽略 */
    }
  }

  state.returnFocusBack = document.activeElement instanceof HTMLElement
    ? document.activeElement
    : dom.returnHome;
  dom.returnMask.hidden = false;
  updateReturnHome(dom.stage.dataset.phase);

  setReturnDefault('cancel');
  if (dom.returnCancel) {
    try {
      dom.returnCancel.focus({ preventScroll: true });
    } catch {
      /* 忽略 */
    }
  }
}

function closeReturnHome({ silent = false } = {}) {
  if (!state.returnMaskOpen) return;
  state.returnMaskOpen = false;
  if (dom.returnMask) dom.returnMask.hidden = true;
  updateReturnHome(dom.stage.dataset.phase);

  setReturnDefault('cancel');
  const wasPlaying = state.returnWasPlaying;
  state.returnWasPlaying = false;
  const pending = state.returnPendingEnded;
  state.returnPendingEnded = null;

  if (!silent) {
    if (pending) {
      handleVideoEnded(pending.nodeId, pending.video);
    } else if (wasPlaying && state.activeVideo) {
      try {
        state.activeVideo.play().catch(() => {});
      } catch {
        /* 忽略 */
      }
    }
    const focusBack = state.returnFocusBack;
    if (focusBack && typeof focusBack.focus === 'function') {
      try {
        focusBack.focus({ preventScroll: true });
      } catch {
        /* 忽略 */
      }
    }
  }
  state.returnFocusBack = null;
}

async function confirmReturnHome() {
  const episode = state.ep;
  if (!episode) {
    closeReturnHome();
    return;
  }

  const nodeId = state.currentId || episode.defaultEntry || episode.start || null;

  // 先摘掉确认层，再保存；保存失败也要能回首页
  dom.returnMask.hidden = true;
  state.returnMaskOpen = false;
  state.returnWasPlaying = false;
  state.returnPendingEnded = null;
  state.returnFocusBack = null;

  try {
    if (nodeId) {
      await api.save.progress({ episode: episode.number, node: nodeId, completed: false });
    }
    const save = await api.save.update({ lastEpisode: episode.number });
    if (save) state.save = save;
  } catch {
    /* 存档失败不影响回首页 */
  }

  showHome();
}

function onAnswerFrameMessage(event) {
  if (!dom.answerFrame || event.source !== dom.answerFrame.contentWindow) return;
  if (!event.data || event.data.type !== 'sv-answer-end') return;
  if (state.answerHandled) return;

  const node = state.ep && state.currentId ? state.ep.nodes[state.currentId] : null;
  if (!node || node.kind !== 'answer') return;

  const result = event.data.result === 'pass' ? 'pass' : 'fail';
  state.answerHandled = true;

  const resultVideo = result === 'pass' ? node.passVideo : node.failVideo;
  const resultNode = resultVideo && state.ep.nodes[resultVideo] ? resultVideo : null;

  if (result === 'pass') {
    recordInteractionFlag(node, 'pass', resultNode || node.next || '');
    if (resultNode) {
      coverAnswerFrame();
      playNode(resultNode, { preserveAnswer: true });
      return;
    }
    // 无收尾视频时保留原行为：让「结案」字卡留到回首页，不再叠父层卡。
    const token = state.epoch;
    clearTimeout(state.chainTimer);
    state.chainTimer = setTimeout(() => {
      if (state.epoch !== token) return;
      completeEpisode({ silent: true });
    }, 2400);
    return;
  }

  recordInteractionFlag(node, 'fail', resultNode || '');
  if (resultNode) {
    coverAnswerFrame();
    playNode(resultNode, { preserveAnswer: true });
    return;
  }
  // 无收尾视频时保留原行为：转旁听字卡停一会儿直接回首页。
  const token = state.epoch;
  clearTimeout(state.chainTimer);
  state.chainTimer = setTimeout(() => {
    if (state.epoch !== token) return;
    hideAnswerFrame();
    showHome();
  }, 2600);
}


/* ------------------------------------------------------------------ */
/* 新增互动：第一章盖章 / 第二章唱诗                                   */
/* ------------------------------------------------------------------ */

function recordInteractionFlag(node, label, to) {
  if (!api || !state.ep || !node) return;
  api.save
    .appendFlag({
      episode: state.ep.number,
      node: node.id,
      label,
      to: to || '',
    })
    .then((save) => {
      if (save) state.save = save;
    })
    .catch(() => {});
}

function stagePoint(event) {
  const rect = dom.stage.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) / (rect.width || 1) * STAGE_W,
    y: (event.clientY - rect.top) / (rect.height || 1) * STAGE_H,
  };
}

function pointInRect(x, y, region) {
  return Boolean(region)
    && x >= region.x
    && x <= region.x + region.w
    && y >= region.y
    && y <= region.y + region.h;
}

function clearTimedCue() {
  const cue = state.timedCue;
  if (!cue) return;
  if (cue.timer) clearInterval(cue.timer);
  if (cue.handler) {
    try {
      cue.video.removeEventListener('timeupdate', cue.handler);
    } catch {
      /* 忽略 */
    }
  }
  state.timedCue = null;
}

function cancelInteraction() {
  clearReview();
  const inter = state.interaction;
  if (!inter) return;
  state.interaction = null;

  if (inter.type === 'stamp') {
    clearTimeout(inter.holdTimer);
    clearTimeout(inter.successTimer);
    inter.holdTimer = null;
    inter.successTimer = null;
    if (inter.pointerId != null && inter.stamp && inter.stamp.hasPointerCapture) {
      try {
        if (inter.stamp.hasPointerCapture(inter.pointerId)) {
          inter.stamp.releasePointerCapture(inter.pointerId);
        }
      } catch {
        /* 忽略 */
      }
    }
  }

  if (inter.type === 'rhythm') {
    clearTimeout(inter.endTimer);
    inter.endTimer = null;
    if (inter.root) inter.root.onpointerdown = null;
    if (inter.audio) {
      try {
        inter.audio.pause();
        inter.audio.removeAttribute('src');
        inter.audio.load();
      } catch {
        /* 忽略 */
      }
      inter.audio = null;
    }
  }

  if (inter.feedback) {
    clearTimeout(inter.feedbackTimer);
    inter.feedbackTimer = null;
  }

  if (dom.interaction) {
    dom.interaction.classList.remove('is-active', 'stamp-interaction', 'rhythm-interaction');
    dom.interaction.hidden = true;
    dom.interaction.innerHTML = '';
    dom.interaction.onpointerdown = null;
  }
}

function showInteractionFeedback(inter, text) {
  if (!inter || !inter.feedback) return;
  inter.feedback.textContent = text;
  inter.feedback.classList.add('is-visible');
  clearTimeout(inter.feedbackTimer);
  inter.feedbackTimer = setTimeout(() => {
    if (inter.feedback) inter.feedback.classList.remove('is-visible');
  }, 420);
}

function setStampVisual(inter, stateName) {
  if (!inter || !inter.stamp || !inter.node.assets) return;
  const url = inter.node.assets[stateName];
  if (url) inter.stamp.style.backgroundImage = `url("${url}")`;
}

function setStampPosition(inter) {
  if (!inter || !inter.stamp) return;
  inter.stamp.style.left = `${inter.x}px`;
  inter.stamp.style.top = `${inter.y}px`;
}

function stampAnchorPoint(inter) {
  const scale = inter.scale;
  return {
    x: inter.x + inter.anchor.x * scale,
    y: inter.y + inter.anchor.y * scale,
  };
}

function placeStampDent(inter, kind, anchorX, anchorY) {
  if (!inter || !inter.paper || !inter.node.assets || !inter.node.assets[kind]) return;
  if (inter.dentEl) inter.dentEl.remove();
  const dent = document.createElement('div');
  dent.className = 'interaction-dent';
  dent.style.backgroundImage = `url("${inter.node.assets[kind]}")`;
  dent.style.left = `${anchorX - inter.region.x - 90}px`;
  dent.style.top = `${anchorY - inter.region.y - 90}px`;
  inter.paper.appendChild(dent);
  inter.dentEl = dent;
}

function stampStartHold(inter) {
  if (!inter || inter.holdStart != null) return;
  inter.holdStart = performance.now();
  inter.holdReady = false;
  clearTimeout(inter.holdTimer);
  const threshold = Math.max(0, Number(inter.node.thresholdSeconds) || 0.8);
  inter.holdTimer = setTimeout(() => {
    if (state.interaction === inter && inter.pressed) inter.holdReady = true;
  }, threshold * 1000);
}

function stampStopHold(inter) {
  if (!inter) return;
  clearTimeout(inter.holdTimer);
  inter.holdTimer = null;
  inter.holdStart = null;
  inter.holdReady = false;
}

function updateStampPress(inter) {
  if (!inter || !inter.region) return false;
  const anchor = stampAnchorPoint(inter);
  const inside = pointInRect(anchor.x, anchor.y, inter.region);

  if (inside && !inter.pressed) {
    inter.pressed = true;
    setStampVisual(inter, 'pressed');
    if (inter.weakVisible) {
      // 进入纸面后，上一轮浅痕被本轮覆盖；若本轮中断则恢复。
      inter.previousWeak = inter.weakAnchor ? { ...inter.weakAnchor } : null;
      inter.weakVisible = false;
      inter.weakAnchor = null;
      if (inter.dentEl) {
        inter.dentEl.remove();
        inter.dentEl = null;
      }
    }
    stampStartHold(inter);
  } else if (!inside && inter.pressed) {
    inter.pressed = false;
    setStampVisual(inter, 'held');
    stampStopHold(inter);
  }
  return inside;
}

function stampAbortRound(inter, restoreWeak) {
  if (!inter || inter.type !== 'stamp') return;
  const pointerId = inter.pointerId;
  if (pointerId != null && inter.stamp && inter.stamp.hasPointerCapture) {
    try {
      if (inter.stamp.hasPointerCapture(pointerId)) {
        inter.stamp.releasePointerCapture(pointerId);
      }
    } catch {
      /* 忽略 */
    }
  }
  inter.pointerId = null;
  inter.held = false;
  inter.pressed = false;
  stampStopHold(inter);
  inter.stamp.classList.remove('is-held');
  setStampVisual(inter, 'idle');
  inter.x = inter.start.x;
  inter.y = inter.start.y;
  setStampPosition(inter);

  if (restoreWeak && inter.previousWeak) {
    placeStampDent(inter, 'dentWeak', inter.previousWeak.x, inter.previousWeak.y);
    inter.weakVisible = true;
    inter.weakAnchor = { ...inter.previousWeak };
  }
  inter.previousWeak = null;
}

function stampPointerDown(inter, event) {
  if (!inter || state.interaction !== inter || inter.locked) return;
  if (event.button !== 0) return;
  if (performance.now() - (inter.lastRelease || 0) < 120) return;
  event.preventDefault();
  event.stopPropagation();

  const p = stagePoint(event);
  inter.offsetX = p.x - inter.x;
  inter.offsetY = p.y - inter.y;
  inter.held = true;
  inter.dragging = false;
  inter.pressed = false;
  inter.pointerId = event.pointerId;
  inter.down = p;
  inter.moved = 0;
  inter.previousWeak = null;
  inter.stamp.classList.add('is-held');
  setStampVisual(inter, 'held');

  try {
    inter.stamp.setPointerCapture(event.pointerId);
  } catch {
    /* 忽略 */
  }
  updateStampPress(inter);
}

function stampPointerMove(inter, event) {
  if (!inter || state.interaction !== inter || !inter.held) return;
  event.preventDefault();
  event.stopPropagation();

  const p = stagePoint(event);
  inter.dragging = true;
  inter.moved = Math.max(
    inter.moved || 0,
    Math.hypot(p.x - inter.down.x, p.y - inter.down.y)
  );
  inter.x = clamp(p.x - inter.offsetX, 0, STAGE_W - 160);
  inter.y = clamp(p.y - inter.offsetY, 0, STAGE_H - 160);
  setStampPosition(inter);
  updateStampPress(inter);
}

function stampPointerUp(inter, event) {
  if (!inter || state.interaction !== inter || !inter.held) return;
  event.preventDefault();
  event.stopPropagation();

  const p = stagePoint(event);
  inter.x = clamp(p.x - inter.offsetX, 0, STAGE_W - 160);
  inter.y = clamp(p.y - inter.offsetY, 0, STAGE_H - 160);
  setStampPosition(inter);

  const inside = updateStampPress(inter);
  const holdStart = inter.holdStart;
  const duration = holdStart != null ? (performance.now() - holdStart) / 1000 : 0;
  const anchor = stampAnchorPoint(inter);
  const wasHolding = inside && holdStart != null;

  const pointerId = inter.pointerId;
  if (pointerId != null && inter.stamp.hasPointerCapture) {
    try {
      if (inter.stamp.hasPointerCapture(pointerId)) {
        inter.stamp.releasePointerCapture(pointerId);
      }
    } catch {
      /* 忽略 */
    }
  }
  inter.pointerId = null;
  inter.held = false;
  inter.dragging = false;
  inter.pressed = false;
  stampStopHold(inter);
  inter.stamp.classList.remove('is-held');
  setStampVisual(inter, 'idle');

  const threshold = Math.max(0, Number(inter.node.thresholdSeconds) || 0.8);
  const exit = inter.node.exits && inter.node.exits.success
    ? inter.node.exits.success
    : inter.node.next;

  if (wasHolding && duration >= threshold) {
    // 达标：强凹痕，锁定
    inter.locked = true;
    inter.weakVisible = false;
    inter.previousWeak = null;
    placeStampDent(inter, 'dentStrong', anchor.x, anchor.y);
    inter.stamp.style.pointerEvents = 'none';
    inter.x = inter.start.x;
    inter.y = inter.start.y;
    setStampPosition(inter);
    recordInteractionFlag(inter.node, 'ep1_stamp_result:strong', exit);
    inter.successTimer = setTimeout(() => {
      if (state.interaction !== inter) return;
      if (inter.timedVideo) {
        state.completedInteractions.add(inter.node.id);
        const video = inter.timedVideo;
        cancelInteraction();
        try {
          video.currentTime = Number(inter.node.resumeAt) || Number(inter.node.interactionAt) || 0;
        } catch {
          /* 忽略 */
        }
        video.play().catch(() => {});
        setPhase('playing');
        return;
      }
      cancelInteraction();
      if (exit) playNode(exit);
      else showError('盖章成功出口缺失');
    }, 900);
    return;
  }

  if (wasHolding) {
    // 轻按：弱压痕，保留，允许重试
    inter.weakVisible = true;
    inter.weakAnchor = { x: anchor.x, y: anchor.y };
    inter.previousWeak = null;
    placeStampDent(inter, 'dentWeak', anchor.x, anchor.y);
    recordInteractionFlag(inter.node, 'ep1_stamp_result:light', inter.node.next || '');
  } else {
    // 不盖：纸面保持本轮开始前状态
    recordInteractionFlag(inter.node, 'ep1_stamp_result:miss', inter.node.next || '');
  }

  inter.lastRelease = performance.now();
  inter.x = inter.start.x;
  inter.y = inter.start.y;
  setStampPosition(inter);
}

function stampPointerCancel(inter) {
  if (!inter || state.interaction !== inter || !inter.held) return;
  stampAbortRound(inter, true);
}

function startStampInteraction(node, { timedVideo = null } = {}) {
  cancelInteraction();
  if (!dom.interaction) {
    showError('互动层缺失');
    return;
  }
  const region = node.paperRegion;
  const anchor = node.stampAnchor;
  const assets = node.assets || {};
  if (!region || !anchor || !assets.idle || !assets.held || !assets.pressed
      || !assets.dentStrong || !assets.dentWeak) {
    showError('盖章互动缺少纸面区域或必需素材');
    return;
  }

  const root = dom.interaction;
  root.hidden = false;
  root.className = 'interaction is-active stamp-interaction';
  root.innerHTML = '';

  if (timedVideo) {
    const scrim = document.createElement('div');
    scrim.className = 'interaction-scrim';
    root.appendChild(scrim);
  }

  const paper = document.createElement('div');
  paper.className = 'interaction-paper';
  paper.style.left = `${region.x}px`;
  paper.style.top = `${region.y}px`;
  paper.style.width = `${region.w}px`;
  paper.style.height = `${region.h}px`;
  if (assets.paper) {
    paper.style.backgroundImage = `url("${assets.paper}")`;
  }

  const stamp = document.createElement('div');
  stamp.className = 'interaction-stamp';
  stamp.setAttribute('role', 'button');
  stamp.setAttribute('aria-label', '拿起木章');

  const hint = document.createElement('div');
  hint.className = 'interaction-hint';
  hint.textContent = '拿起木章 · 拖到纸上 · 按住片刻';

  root.append(paper, stamp, hint);

  const start = node.stampStart || {
    x: region.x - 180,
    y: region.y + region.h - 150,
  };
  const st = {
    type: 'stamp',
    node,
    root,
    paper,
    stamp,
    hint,
    feedback: null,
    region,
    anchor: { x: anchor.x, y: anchor.y },
    scale: 160 / 256,
    start: {
      x: clamp(Number(start.x) || 0, 0, STAGE_W - 160),
      y: clamp(Number(start.y) || 0, 0, STAGE_H - 160),
    },
    x: 0,
    y: 0,
    held: false,
    pressed: false,
    dragging: false,
    pointerId: null,
    offsetX: 0,
    offsetY: 0,
    down: { x: 0, y: 0 },
    moved: 0,
    holdStart: null,
    holdTimer: null,
    holdReady: false,
    successTimer: null,
    locked: false,
    weakVisible: false,
    weakAnchor: null,
    previousWeak: null,
    dentEl: null,
    lastRelease: 0,
  };
  st.x = st.start.x;
  st.y = st.start.y;
  st.timedVideo = timedVideo;
  state.interaction = st;

  setStampVisual(st, 'idle');
  setStampPosition(st);

  stamp.addEventListener('pointerdown', (event) => stampPointerDown(st, event));
  stamp.addEventListener('pointermove', (event) => stampPointerMove(st, event));
  stamp.addEventListener('pointerup', (event) => stampPointerUp(st, event));
  stamp.addEventListener('pointercancel', () => stampPointerCancel(st));
  stamp.addEventListener('lostpointercapture', () => {
    if (st.held && state.interaction === st) stampPointerCancel(st);
  });

  setPhase('stamp');
}

function handleRhythmInput(inter, now) {
  if (!inter || state.interaction !== inter || inter.type !== 'rhythm') return;
  if (!inter.started || !inter.active || inter.p0 == null || inter.done) return;

  const elapsed = now - inter.p0;
  const beatMs = inter.node.beatDuration * 1000;
  const tolerance = inter.node.toleranceMs;
  const total = inter.node.beats * beatMs;
  if (elapsed < -tolerance || elapsed > total + tolerance) return;

  let best = null;
  for (let i = 0; i < inter.node.beats; i += 1) {
    if (inter.results[i]) continue;
    const aligned = i * beatMs;
    const early = aligned - inter.node.leadHalfBeat * beatMs;
    const da = Math.abs(elapsed - aligned);
    const de = Math.abs(elapsed - early);
    if (da <= tolerance) {
      if (!best || da < best.diff) best = { index: i, result: 'aligned', diff: da };
    } else if (de <= tolerance) {
      if (!best || de < best.diff) best = { index: i, result: 'offbeat', diff: de };
    }
  }

  if (!best) return;
  inter.results[best.index] = best.result;
  const hitEl = inter.noteEls && inter.noteEls[best.index];
  if (hitEl) hitEl.classList.add(best.result);
  showInteractionFeedback(inter, best.result === 'aligned' ? '对齐' : '错拍');
}

function finishRhythm(inter) {
  if (!inter || state.interaction !== inter || inter.done) return;
  inter.done = true;
  clearTimeout(inter.endTimer);
  inter.endTimer = null;

  if (inter.noteEls) {
    inter.noteEls.forEach((el, index) => {
      if (!inter.results[index]) el.classList.add('miss');
    });
  }
  const aligned = inter.results.every((result) => result === 'aligned');
  const result = aligned ? 'aligned' : 'offbeat';
  const exit = (inter.node.exits && inter.node.exits[result]) || inter.node.next;
  recordInteractionFlag(inter.node, `ep2_rhythm_result:${result}`, exit || '');

  if (inter.timedVideo) {
    state.completedInteractions.add(inter.node.id);
    const video = inter.timedVideo;
    const paused = inter.pausedVideo;
    const resumeAt = Number(inter.node.resumeAt) || 0;
    cancelInteraction();
    if (paused) {
      try {
        if (resumeAt > 0) video.currentTime = resumeAt;
      } catch {
        /* 忽略 */
      }
      video.play().catch(() => {});
    }
    setPhase('playing');
    return;
  }

  const exitNode = state.ep && exit && state.ep.nodes ? state.ep.nodes[exit] : null;
  cancelInteraction();

  if (exitNode && exitNode.choices) {
    // 互动只是主段后的插曲：不重播主段、不改变后续选项；
    // 保持当前停帧，直接把原有选项重新显示出来。
    state.currentId = exit;
    state.choicesNode = exitNode;
    state.choicesVisible = true;
    state.choosing = false;
    state.choiceReadyAt = performance.now() + CHOICE_GUARD_MS;
    state.episodeDone = false;
    dom.stage.dataset.node = exit;
    hideCard();
    recordProgress(state.ep, exit, exitNode);
    showChoices(exitNode);
    return;
  }

  if (exit) playNode(exit);
  else showError('唱诗互动出口缺失');
}

function startRhythmInteraction(node, { timedVideo = null, pausedVideo = false } = {}) {
  cancelInteraction();
  if (!dom.interaction) {
    showError('互动层缺失');
    return;
  }
  const exits = node.exits || {};
  if (!exits.aligned && !exits.offbeat) {
    showError('唱诗互动缺少出口');
    return;
  }

  const root = dom.interaction;
  root.hidden = false;
  root.className = 'interaction is-active rhythm-interaction';
  root.innerHTML = '';

  const hint = document.createElement('div');
  hint.className = 'interaction-hint';
  hint.textContent = pausedVideo ? '跟着节拍 · 空格 / 点击' : (timedVideo ? '跟着唱诗 · 空格 / 点击' : '跟着拍点 · 空格 / 点击');

  const feedback = document.createElement('div');
  feedback.className = 'interaction-feedback';

  let noteEls = [];
  let wheelEl = null;
  let handEl = null;
  let guide = null;

  if (pausedVideo) {
    const scrim = document.createElement('div');
    scrim.className = 'interaction-scrim';
    root.appendChild(scrim);
  }

  if (timedVideo) {
    const wheel = document.createElement('div');
    wheel.className = 'rhythm-wheel';
    wheelEl = wheel;

    const center = document.createElement('div');
    center.className = 'rhythm-center';
    center.textContent = '判定';
    wheel.appendChild(center);

    const count = Math.max(1, Math.floor(node.beats || 4));
    for (let i = 0; i < count; i += 1) {
      const note = document.createElement('div');
      note.className = `rhythm-note rhythm-note-${i}`;
      note.innerHTML = '<span>♪</span>';
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / count;
      note.style.left = `${130 + Math.cos(angle) * 104}px`;
      note.style.top = `${130 + Math.sin(angle) * 104}px`;
      wheel.appendChild(note);
      noteEls.push(note);
    }

    const hand = document.createElement('div');
    hand.className = 'rhythm-hand';
    hand.style.setProperty('--spin-duration', `${count * Number(node.beatDuration || 0.9)}s`);
    hand.style.animationPlayState = 'paused';
    wheel.appendChild(hand);
    handEl = hand;

    root.appendChild(wheel);
  }

  root.append(hint, feedback);

  if (pausedVideo && wheelEl) {
    wheelEl.hidden = true;
    hint.hidden = true;
    guide = document.createElement('div');
    guide.className = 'rhythm-guide';
    guide.innerHTML = `
      <div class="rhythm-guide-title">玩法说明</div>
      <p>视频会停在达里奥说「开始」的地方。</p>
      <ul>
        <li>指针转到<span class="rhythm-gold">金色音符</span>时，按 <b>空格</b> 或 <b>点击</b>。</li>
        <li>一圈 <b>八枚音符</b>，每拍 <b>1.1 秒</b>；指针走完一圈结束。</li>
        <li>绿色 = 对齐，黄色 = 错半拍，红色 = 漏拍。</li>
        <li>判定结束后，继续播放她们的唱诗片段。</li>
      </ul>
    `;
    const startButton = document.createElement('button');
    startButton.type = 'button';
    startButton.className = 'rhythm-guide-start';
    startButton.textContent = '开始判定';
    const sub = document.createElement('div');
    sub.className = 'rhythm-guide-sub';
    sub.textContent = '按空格也可开始';
    guide.append(startButton, sub);
    root.appendChild(guide);
  }

  const inter = {
    type: 'rhythm',
    node,
    root,
    hint,
    feedback,
    noteEls,
    feedbackTimer: null,
    results: new Array(Math.max(1, Math.floor(node.beats || 4))).fill(''),
    p0: null,
    active: true,
    done: false,
    started: false,
    endTimer: null,
    audio: null,
    timedVideo,
    pausedVideo,
    startJudgment: null,
  };
  state.interaction = inter;

  root.onpointerdown = (event) => {
    if (event.button !== 0) return;
    if (!inter.started) return;
    event.preventDefault();
    event.stopPropagation();
    handleRhythmInput(inter, performance.now());
  };

  if (guide) {
    const button = guide.querySelector('.rhythm-guide-start');
    if (button) {
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        event.stopPropagation();
        inter.startJudgment();
      });
    }
  }

  const begin = (p0) => {
    if (state.interaction !== inter || inter.done || inter.p0 != null) return;
    inter.p0 = p0;
    const total = inter.node.beats * inter.node.beatDuration * 1000
      + inter.node.toleranceMs
      + 240;
    inter.endTimer = setTimeout(() => finishRhythm(inter), total);
  };

  const startJudgment = () => {
    if (state.interaction !== inter || inter.done || inter.started) return;
    inter.started = true;
    if (guide) guide.remove();
    guide = null;
    if (wheelEl) wheelEl.hidden = false;
    hint.hidden = false;
    if (handEl) handEl.style.animationPlayState = 'running';

    if (pausedVideo && node.cueAudio) {
      const audio = new Audio(node.cueAudio);
      audio.volume = state.volume / 100;
      audio.muted = state.muted;
      inter.audio = audio;
      audio.addEventListener('error', () => {
        if (inter.p0 == null) begin(performance.now() + (node.startDelayMs || 600));
      }, { once: true });
      audio.play()
        .then(() => begin(performance.now()))
        .catch(() => begin(performance.now() + (node.startDelayMs || 600)));
    } else if (pausedVideo) {
      begin(performance.now() + (node.startDelayMs || 600));
    } else if (timedVideo) {
      const already = Math.max(0, (Number(timedVideo.currentTime) - Number(node.interactionAt)) * 1000);
      begin(performance.now() - already);
    } else if (node.cueAudio) {
      const audio = new Audio(node.cueAudio);
      audio.volume = state.volume / 100;
      audio.muted = state.muted;
      inter.audio = audio;
      audio.addEventListener('error', () => {
        if (inter.p0 == null) begin(performance.now() + (node.startDelayMs || 600));
      }, { once: true });
      audio.play()
        .then(() => begin(performance.now()))
        .catch(() => begin(performance.now() + (node.startDelayMs || 600)));
    } else {
      begin(performance.now() + (node.startDelayMs || 600));
    }
  };
  inter.startJudgment = startJudgment;

  if (!pausedVideo) startJudgment();
  setPhase(timedVideo ? 'playing' : 'rhythm');
}

function showError(message) {
  if (state.errorShown) return;
  state.errorShown = true;
  state.epoch += 1;
  closeReturnHome({ silent: true });
  state.returnPendingEnded = null;
  clearTimedCue();
  cancelInteraction();
  clearTrace();
  cancelCurrentAudio();
  clearTimeout(state.choiceTimer);
  clearTimeout(state.chainTimer);
  state.choiceTimer = null;
  state.chainTimer = null;
  hideChoices();
  hideCard();

  if (state.activeVideo) {
    state.activeVideo.pause();
  }

  const details = [message];
  if (state.warnings && state.warnings.length) {
    details.push('', '素材检查：', ...state.warnings.slice(0, 20));
  }
  dom.errorMessage.textContent = details.join('\n');
  dom.error.hidden = false;
  setPhase('error');
}

/* ------------------------------------------------------------------ */
/* 选项                                                                */
/* ------------------------------------------------------------------ */

async function choose(index) {
  if (!state.choicesVisible || state.choosing) return;
  if (performance.now() < state.choiceReadyAt) return;

  const node = state.choicesNode;
  const choice = node && node.choices ? node.choices[index] : null;
  if (!choice || !choice.to) return;

  const epoch = state.epoch;
  state.choosing = true;
  hideChoices();

  for (const button of dom.choices.querySelectorAll('button')) {
    button.disabled = true;
  }

  if (state.ep && state.save) {
    api.save
      .appendFlag({
        episode: state.ep.number,
        node: node.id,
        label: choice.label,
        to: choice.to,
      })
      .then((save) => {
        state.save = save;
      })
      .catch(() => {});
  }

  // 点选后立刻播该选项语音；语音结束紧接分支段。
  // 静音时仍然按语音原时长等待，保证静音/非静音的画面节奏一致。
  // 没有选项语音时不再等淡出：淡出期间 old still/active video 会在
  // 新画面前露出约一帧（第05集表现为 Claude 在桌前闪一下）。
  if (choice.voice) {
    await playAudioOnce(choice.voice);
  } else {
    if (epoch !== state.epoch) return;
    playNode(choice.to);
    return;
  }

  if (epoch !== state.epoch) return;
  playNode(choice.to);
}

/* ------------------------------------------------------------------ */
/* 首页 / 章节 / 存档                                                  */
/* ------------------------------------------------------------------ */

function pad2(number) {
  return String(number).padStart(2, '0');
}

function episodeTitle(episode) {
  if (!episode) return '';
  return episode.title || '';
}

function episodeRecord(number) {
  if (!state.save || !state.save.episodes) return null;
  return state.save.episodes[String(number)] || null;
}

function episodeSummary(number) {
  const record = episodeRecord(number);
  const completed = Boolean(record && record.completed)
    || Boolean(state.save && Array.isArray(state.save.completed)
      && state.save.completed.includes(number));
  // 旧存档可能把第一段当成暂停点，这类不算「续玩」
  const episode = state.episodes.find((item) => item.number === number);
  const saved = record && record.node ? record.node : null;
  const node = saved && episode && episode.nodes[saved] && saved !== episode.start ? saved : null;
  return { record, completed, node };
}

// 每次进入节点都把进度写进该集自己的存档条目；失败段不记，避免下次从这里续上
function recordProgress(episode, nodeId, node) {
  if (!api || !episode) return;
  if (node && (node.placeholder || node.back || node.noProgress)) return;
  // 从第一段重新开播不等于「暂停点」，不写进存档，免得首页出现多余的「继续」
  if (nodeId === episode.start) return;

  const record = episodeRecord(episode.number);
  if (record && record.node === nodeId) return;

  api.save
    .progress({ episode: episode.number, node: nodeId })
    .then((save) => {
      if (save) state.save = save;
    })
    .catch(() => {});
}

function markEpisodeDone(episode) {
  if (!api || !episode) return;
  api.save
    .progress({ episode: episode.number, completed: true })
    .then((save) => {
      if (save) state.save = save;
    })
    .catch(() => {});
}

function renderHome() {
  const episodes = state.episodes;
  if (!episodes.length) return;

  const last = state.save && state.save.lastEpisode
    ? state.save.lastEpisode
    : episodes[0].number;
  const episode = episodes.find((item) => item.number === last) || episodes[0];
  const summary = episodeSummary(episode.number);
  const number = pad2(episode.number);
  const title = episodeTitle(episode) || '未命名';

  if (dom.homeMetaEp) dom.homeMetaEp.textContent = `第 ${number} 集`;
  if (dom.homeMetaName) dom.homeMetaName.textContent = title;
  if (dom.homeMetaEn) dom.homeMetaEn.textContent = `EPISODE ${number}`;
  if (dom.homeRailEp) dom.homeRailEp.textContent = `第 ${number} 集`;
  if (dom.homeRailEn) dom.homeRailEn.textContent = `EPISODE ${number}`;
  if (dom.homeFolio) dom.homeFolio.textContent = number;
  if (dom.homeFoot) dom.homeFoot.textContent = `档案 001 · 第 ${number} 集 / ${title}`;

  if (dom.labelHomeStart) dom.labelHomeStart.textContent = '新游戏';

  if (summary.node) {
    dom.homeContinue.hidden = false;
    if (dom.labelHomeContinue) {
      dom.labelHomeContinue.textContent = `继续 · 第 ${number} 集`;
    }
  } else {
    dom.homeContinue.hidden = true;
    if (dom.labelHomeContinue) dom.labelHomeContinue.textContent = '继续';
  }
}

/* ------------------------------------------------------------------ */
/* 章节：书页                                                          */
/* ------------------------------------------------------------------ */

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(value) {
  return escapeHtml(value);
}

function bookStatusFor(summary) {
  if (summary.completed) {
    return { status: 'completed', statusText: '已完成 · 可重看', enter: '重看本章' };
  }
  if (summary.node) {
    return { status: 'progress', statusText: '进行中 · 可继续', enter: '继续本章' };
  }
  return { status: 'unstarted', statusText: '未开始', enter: '开始本章' };
}

function buildBookEntries() {
  const entries = state.episodes.map((episode) => {
    const summary = episodeSummary(episode.number);
    const labels = bookStatusFor(summary);
    return {
      placeholder: false,
      episode,
      number: episode.number,
      title: episodeTitle(episode) || '未命名',
      status: labels.status,
      statusText: labels.statusText,
      enter: labels.enter,
      summary,
      quote: episode.quote || '本章台词待补。',
      quoteBy: episode.quoteBy || '— 待续',
      cover: episode.cover || null,
    };
  });

  // 书页是左右各一章；实际章数为奇数时，右页补一张“待制作”占位，
  // 不增加实际集数，也不出现在页数统计里。
  if (entries.length && entries.length % 2 !== 0) {
    const last = entries[entries.length - 1];
    entries.push({
      placeholder: true,
      episode: null,
      number: last.number + 1,
      title: '待制作',
      status: 'locked',
      statusText: '未开放',
      enter: '未开放',
      summary: null,
      quote: '尚未写下的一页。',
      quoteBy: '— 待续',
      cover: null,
    });
  }

  return entries;
}

function bookPageHTML(entry, pageNo) {
  const locked = entry.placeholder || entry.status === 'locked';
  const hasPhoto = !locked && Boolean(entry.cover);
  const photo = hasPhoto
    ? `<img src="${escapeAttr(entry.cover)}" alt="">`
    : `<div class="photo-locked"><span class="photo-diamond"></span><span>${locked ? '待公开' : '待补'}</span></div>`;

  return `
    <div class="page-top">
      <span class="page-ep">第 ${pad2(entry.number)} 集</span>
      <span class="page-seal" aria-hidden="true">卷</span>
    </div>
    <p class="page-kicker">CHAPTER ${pad2(entry.number)}</p>
    <h2 class="page-title">${escapeHtml(entry.title)}</h2>
    <p class="page-status" data-status="${entry.status}"><i></i><span>${escapeHtml(entry.statusText)}</span></p>
    <div class="page-rule"></div>
    <figure class="page-photo ${hasPhoto ? '' : 'is-locked'}">
      ${photo}
      <figcaption class="photo-tag">${locked ? '本章图鉴 · 待公开' : (hasPhoto ? `本章图鉴 · ${pad2(entry.number)}` : '本章图鉴 · 待补')}</figcaption>
    </figure>
    <blockquote class="page-quote ${locked ? 'is-locked' : ''}">
      <p>${escapeHtml(entry.quote)}</p>
      <cite>${escapeHtml(entry.quoteBy)}</cite>
    </blockquote>
    <button class="book-enter" type="button" data-chapter="${entry.number}" ${locked ? 'disabled' : ''}>
      <svg class="crest" aria-hidden="true"><use href="#claude-mark"></use></svg>
      <span>${escapeHtml(entry.enter)}</span>
    </button>
    <div class="page-foot">
      <span>档案 ${pad2(entry.number)}</span>
      <span>${pad2(pageNo)}</span>
    </div>
  `;
}

function renderBookTabs() {
  if (!dom.bookTabs) return;
  const entries = state.book.entries;
  dom.bookTabs.innerHTML = '';

  entries.forEach((entry, index) => {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'book-tab';
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-label', `第 ${pad2(entry.number)} 集：${entry.title}`);
    tab.textContent = pad2(entry.number);

    const targetSpread = Math.floor(index / 2);
    if (entry.placeholder) tab.classList.add('is-locked');
    if (!entry.placeholder && targetSpread === state.book.spread) {
      tab.classList.add('is-open');
    }
    tab.setAttribute('aria-selected', String(!entry.placeholder && targetSpread === state.book.spread));
    tab.addEventListener('click', () => {
      if (targetSpread !== state.book.spread) flipBookTo(targetSpread);
    });
    dom.bookTabs.appendChild(tab);
  });
}

function renderBookCounter(left, right) {
  if (!dom.bookCounter) return;
  const total = state.episodes.length;
  if (left.placeholder) {
    dom.bookCounter.textContent = `待制作 / ${pad2(total)} 集`;
    return;
  }
  if (right && !right.placeholder) {
    dom.bookCounter.textContent = `第 ${pad2(left.number)}–${pad2(right.number)} / ${pad2(total)} 集`;
  } else {
    dom.bookCounter.textContent = `第 ${pad2(left.number)} / ${pad2(total)} 集`;
  }
}

function renderBook() {
  const entries = state.book.entries;
  if (!entries.length || !dom.bookLeftInner || !dom.bookRightInner) return;

  const spread = clamp(state.book.spread, 0, Math.ceil(entries.length / 2) - 1);
  state.book.spread = spread;
  const leftIndex = spread * 2;
  const left = entries[leftIndex];
  const right = entries[leftIndex + 1];
  if (!left || !right) return;

  dom.bookLeftInner.innerHTML = bookPageHTML(left, leftIndex + 1);
  dom.bookRightInner.innerHTML = bookPageHTML(right, leftIndex + 2);
  if (dom.bookmark) {
    dom.bookmark.textContent = left.placeholder
      ? '--'
      : `${pad2(left.number)}${right && !right.placeholder ? `–${pad2(right.number)}` : ''}`;
  }
  renderBookCounter(left, right);
  if (dom.bookPrev) dom.bookPrev.disabled = spread === 0;
  if (dom.bookNext) dom.bookNext.disabled = spread >= Math.ceil(entries.length / 2) - 1;
  if (dom.book) dom.book.dataset.spread = String(spread);
  renderBookTabs();
}

function openChapters() {
  if (!state.episodes.length) return;
  state.book.entries = buildBookEntries();
  state.book.spread = 0;
  state.book.turning = false;
  renderBook();
  dom.chapters.hidden = false;
}

function closeChapters() {
  if (!dom.chapters) return;
  dom.chapters.hidden = true;
  state.book.turning = false;
  if (dom.book) {
    dom.book.querySelectorAll('.flip-page').forEach((page) => page.remove());
  }
}

function flipBookTo(index) {
  if (!dom.book || state.book.turning) return;
  const spreads = Math.ceil(state.book.entries.length / 2);
  if (!Number.isInteger(index) || index < 0 || index >= spreads) return;
  if (index === state.book.spread) return;

  const direction = index > state.book.spread ? 1 : -1;
  const source = dom.book.querySelector(direction > 0 ? '.page-right' : '.page-left');
  if (!source) {
    state.book.spread = index;
    renderBook();
    return;
  }

  const clone = source.cloneNode(true);
  clone.querySelectorAll('[id]').forEach((element) => element.removeAttribute('id'));
  clone.classList.add('flip-page', direction > 0 ? 'is-next' : 'is-prev');
  dom.book.appendChild(clone);

  state.book.turning = true;
  setTimeout(() => {
    state.book.spread = index;
    renderBook();
  }, 170);
  setTimeout(() => {
    clone.remove();
    state.book.turning = false;
  }, 580);
}

function showHome() {
  closeReturnHome({ silent: true });
  state.returnPendingEnded = null;
  clearTimedCue();
  cancelInteraction();
  clearTrace();
  state.epoch += 1;
  clearTimeout(state.choiceTimer);
  clearTimeout(state.chainTimer);
  state.choiceTimer = null;
  state.chainTimer = null;
  cancelCurrentAudio();
  if (state.activeVideo) {
    try {
      state.activeVideo.pause();
    } catch {
      /* 忽略 */
    }
  }
  hideChoices();
  hideCard();
  hideAnswerFrame();
  stopPostVoice();
  clearVideoOverlays();
  clearQte();
  closeMenu();
  closeChapters();
  state.currentId = null;
  state.choicesNode = null;
  state.choicesVisible = false;
  state.choosing = false;
  setPhase('home');
  renderHome();
  dom.home.hidden = false;
}

function hideHome() {
  dom.home.hidden = true;
  closeChapters();
}

/* ------------------------------------------------------------------ */
/* 节点推进                                                            */
/* ------------------------------------------------------------------ */

function handleVideoEnded(nodeId, video) {
  if (state.currentId !== nodeId) return;
  if (state.activeVideo !== video) return;

  // 确认层打开时视频刚好播完：先记下来，取消或确认后再继续
  if (state.returnMaskOpen) {
    state.returnPendingEnded = { nodeId, video };
    return;
  }

  clearTimedCue();
  clearVideoOverlays();
  const node = state.ep && state.ep.nodes ? state.ep.nodes[nodeId] : null;
  if (!node) return;

  if (node.kind === 'stamp' && !state.completedInteractions.has(node.id)) {
    startStampInteraction(node);
    return;
  }

  if (node.kind === 'rhythm' && !state.completedInteractions.has(node.id)) {
    startRhythmInteraction(node);
    return;
  }

  if (node.kind === 'answer-pass' || node.kind === 'answer-fail') {
    // 收尾视频播完，再揭开答复页自己的「结案」/「转旁听」字卡。
    revealAnswerFrame();
    setPhase('answer');
    playPostVoice(node);
    const token = state.epoch;
    const baseHoldMs = node.kind === 'answer-pass' ? 2400 : 2600;
    const holdMs = Math.max(baseHoldMs, Number(node.postVoiceHoldMs) || 0);
    clearTimeout(state.chainTimer);
    state.chainTimer = setTimeout(() => {
      if (state.epoch !== token) return;
      if (node.kind === 'answer-pass') {
        completeEpisode({ silent: true });
      } else {
        hideAnswerFrame();
        showHome();
      }
    }, holdMs);
    return;
  }

  if (node.postVoice) {
    playPostVoice(node);
    const token = state.epoch;
    const holdMs = Math.max(1200, Number(node.postVoiceHoldMs) || 0);
    clearTimeout(state.chainTimer);
    state.chainTimer = setTimeout(() => {
      if (state.epoch !== token) return;
      if (node.next) playNode(node.next);
      else completeEpisode();
    }, holdMs);
    return;
  }

  if (node.choices) {
    // 停在最后一帧，约 0.6 秒后选项淡入（0.2s）
    setPhase('ended');
    const epoch = state.epoch;
    clearTimeout(state.choiceTimer);
    state.choiceTimer = setTimeout(() => {
      if (state.epoch !== epoch) return;
      if (state.currentId !== nodeId) return;
      showChoices(node);
    }, CHOICE_DELAY_MS);
    return;
  }

  if (node.back) {
    // 失败段播完回原选项：不重播问题段，直接露出它停住的那一帧
    playNode(node.back, { returnToChoices: true });
    return;
  }

  if (node.next) {
    playNode(node.next);
    return;
  }

  completeEpisode();
}

async function runPlaceholder(node, epoch) {
  showCard(node.text || '转旁听');
  setPhase('card');

  const seconds = Number.isFinite(node.cardSeconds) ? node.cardSeconds : CARD_DEFAULT_SECONDS;
  await delay(Math.max(0, seconds * 1000));
  if (epoch !== state.epoch) return;

  if (node.audio) {
    await playAudioOnce(node.audio);
    if (epoch !== state.epoch) return;
  }

  hideCard();
  await delay(FADE_MS);
  if (epoch !== state.epoch) return;

  const back = node.back || node.next;
  if (back) {
    playNode(back, { returnToChoices: true });
  } else if (node.terminal) {
    completeEpisode();
  } else {
    showError('失败段缺少 back 节点');
  }
}

async function playNode(nodeId, { returnToChoices = false, preserveAnswer = false } = {}) {
  const episode = state.ep;
  if (!episode) return;

  const node = episode.nodes[nodeId];
  if (!node) {
    showError(`节点不存在：${nodeId}`);
    return;
  }

  const epoch = ++state.epoch;
  clearTimeout(state.choiceTimer);
  state.choiceTimer = null;
  clearTimedCue();
  clearVideoOverlays();
  state.completedInteractions.delete(nodeId);
  if (state.interaction) cancelInteraction();
  cancelCurrentAudio();
  stopPostVoice();
  clearReview();
  clearQte();
  clearTrace();

  state.currentId = nodeId;
  state.choicesNode = null;
  state.choicesVisible = false;
  state.choosing = false;
  state.episodeDone = false;
  dom.stage.dataset.node = nodeId;
  hideChoices();
  hideCard();
  if (!preserveAnswer) hideAnswerFrame();

  if (!returnToChoices) recordProgress(episode, nodeId, node);

  if (node.kind === 'answer' && node.frame) {
    showAnswerFrame(node);
    return;
  }

  if (node.kind === 'qte') {
    showQteNode(node).catch((err) => {
      showError(`QTE 无法启动：${err && err.message ? err.message : err}`);
    });
    return;
  }

  if (node.kind === 'choiceStill') {
    showChoiceStill(node).catch((err) => {
      showError(`静帧选项无法显示：${err && err.message ? err.message : err}`);
    });
    return;
  }

  if (node.kind === 'review') {
    showReviewNode(node).catch((err) => {
      showError(`批阅段无法启动：${err && err.message ? err.message : err}`);
    });
    return;
  }

  if (node.kind === 'trace') {
    showTraceNode(node).catch((err) => {
      showError(`画圈互动无法启动：${err && err.message ? err.message : err}`);
    });
    return;
  }

  // 失败段回到原选项：复用已经停住的定格帧，不重播、不倒退
  if (returnToChoices && node.video && node.choices) {
    const frozen = state.videos.get(nodeId);
    if (frozen && frozen.ended) {
      activateVideo(frozen);
      showChoices(node);
      return;
    }
  }

  if (node.video) {
    const video = state.videos.get(nodeId);
    if (!video) {
      showError(`找不到视频元素：${nodeId}`);
      return;
    }
    activateVideo(video);
    try {
      video.currentTime = 0;
    } catch {
      /* 忽略 */
    }
    attachVideoOverlays(node, video);
    video.volume = state.volume / 100;
    video.muted = state.muted;
    setPhase('playing');

    if ((node.kind === 'stamp' || node.kind === 'rhythm') && Number(node.interactionAt) > 0) {
      const handler = () => {
        if (state.currentId !== nodeId || state.activeVideo !== video || state.interaction) return;
        if (video.currentTime >= Number(node.interactionAt)) {
          if (state.timedCue && state.timedCue.timer) clearInterval(state.timedCue.timer);
          state.timedCue = null;
          if (node.kind === 'stamp') {
            video.pause();
            startStampInteraction(node, { timedVideo: video });
          } else if (node.pauseVideo) {
            video.pause();
            startRhythmInteraction(node, { timedVideo: video, pausedVideo: true });
          } else {
            startRhythmInteraction(node, { timedVideo: video });
          }
        }
      };
      const timer = setInterval(handler, 40);
      state.timedCue = { video, handler, timer };
    }

    try {
      await video.play();
    } catch (err) {
      if (epoch !== state.epoch) return;
      if (err && err.name === 'AbortError') return;
      showError(`视频无法播放：${nodeId}（${err && err.message ? err.message : err}）`);
    }
    return;
  }

  if (node.kind === 'stamp') {
    startStampInteraction(node);
    return;
  }

  if (node.kind === 'rhythm' && !state.completedInteractions.has(node.id)) {
    startRhythmInteraction(node);
    return;
  }

  if (node.placeholder) {
    await runPlaceholder(node, epoch);
    return;
  }

  if (node.choices) {
    // 没有视频的选项节点：保留当前帧，直接出选项
    showChoices(node);
    return;
  }

  if (node.next) {
    playNode(node.next);
    return;
  }

  completeEpisode();
}

function completeEpisode({ silent = false } = {}) {
  if (state.episodeDone) return;
  state.episodeDone = true;
  setPhase('done');

  const episode = state.ep;
  if (!episode || !state.save) return;

  // 分支段结束时，把下一集要进的入口节点带过去；否则下一集按默认入口播。
  const currentNode = state.currentId && episode.nodes ? episode.nodes[state.currentId] : null;
  const nextEntry = currentNode && currentNode.nextEpisodeEntry
    ? currentNode.nextEpisodeEntry
    : null;

  const completed = Array.from(
    new Set([...(state.save.completed || []), episode.number])
  ).sort((a, b) => a - b);

  // 预留跨集串联：只要 assets/ 里放下下一集的 nodes_*.json，
  // 本集最后一帧停一下就会自动接上，不用改代码。
  let nextNumber = null;
  if (Number.isFinite(episode.nextEpisode)
      && state.episodes.some((item) => item.number === episode.nextEpisode)) {
    nextNumber = episode.nextEpisode;
  } else if (state.episodes.some((item) => item.number === episode.number + 1)) {
    nextNumber = episode.number + 1;
  }

  api.save
    .update({
      completed,
      lastEpisode: nextNumber || episode.number,
    })
    .then((save) => {
      state.save = save;
    })
    .catch(() => {});

  markEpisodeDone(episode);

  if (nextNumber) {
    const token = state.epoch;
    clearTimeout(state.chainTimer);
    state.chainTimer = setTimeout(() => {
      if (state.epoch !== token || !state.episodeDone) return;
      startEpisode(nextNumber, { entryNode: nextEntry });
    }, 1200);
    return;
  }

  // 本集没有下一集。
  // 第03集由答复页自己的「结案」字卡收尾，静默回首页，避免再叠一张重复字卡。
  if (silent) {
    const token = state.epoch;
    clearTimeout(state.chainTimer);
    state.chainTimer = setTimeout(() => {
      if (state.epoch !== token) return;
      showHome();
    }, 1800);
    return;
  }

  // 旧集：片尾字卡停一下，然后回首页，不留一帧死画面
  const token = state.epoch;
  showCard(`第 ${pad2(episode.number)} 集 · 完`);
  setPhase('card');
  clearTimeout(state.chainTimer);
  state.chainTimer = setTimeout(() => {
    if (state.epoch !== token) return;
    hideCard();
    showHome();
  }, 1800);
}

/* ------------------------------------------------------------------ */
/* 剧集启动                                                            */
/* ------------------------------------------------------------------ */

// 存档点正好是选项节点时，不把定格重播一遍：直接跳到片尾出选项
function landOnChoices(nodeId) {
  const video = state.videos.get(nodeId);
  if (!video) return;
  const seek = () => {
    try {
      const duration = video.duration;
      if (Number.isFinite(duration) && duration > 0.3) {
        video.currentTime = duration - 0.12;
      }
    } catch {
      /* 忽略 */
    }
  };
  if (Number.isFinite(video.duration) && video.duration > 0.3) seek();
  else video.addEventListener('loadedmetadata', seek, { once: true });
}

async function startEpisode(number, { reset = false, fromNode = null, entryNode = null } = {}) {
  if (!api) {
    showError('应用桥接没有加载');
    return;
  }

  if (reset) {
    try {
      state.save = await api.save.reset();
    } catch {
      /* 忽略，继续播 */
    }
  }

  let episode = state.episodes.find((item) => item.number === number);
  if (!episode) episode = state.episodes[0];
  if (!episode) {
    showError('没有可播放的剧集');
    return;
  }

  closeReturnHome({ silent: true });
  clearTimedCue();
  cancelInteraction();
  clearTrace();
  state.epoch += 1;
  clearTimeout(state.chainTimer);
  state.chainTimer = null;
  state.errorShown = false;
  dom.error.hidden = true;
  dom.stage.dataset.episode = String(episode.number);
  state.ep = episode;
  state.currentId = null;
  state.episodeDone = false;
  hideChoices();
  hideCard();
  hideAnswerFrame();
  hideHome();
  if (dom.choiceStack) dom.choiceStack.innerHTML = '';

  prepareEpisode(episode);

  try {
    const save = await api.save.update({ lastEpisode: episode.number });
    if (save) state.save = save;
  } catch {
    /* 存档失败不影响播放 */
  }

  const target = fromNode && episode.nodes[fromNode]
    ? fromNode
    : (entryNode && episode.nodes[entryNode]
      ? entryNode
      : (episode.defaultEntry && episode.nodes[episode.defaultEntry]
        ? episode.defaultEntry
        : episode.start));
  playNode(target);
  const targetNode = episode.nodes[target];
  // 带定时互动的选项节点（如 e2_main）不能直接跳到片尾，否则会跳过唱诗/盖章互动。
  const hasTimedInteraction = Number(targetNode.interactionAt) > 0;
  if (fromNode && targetNode.choices && !hasTimedInteraction) landOnChoices(target);
}

/* ------------------------------------------------------------------ */
/* 控制条                                                              */
/* ------------------------------------------------------------------ */

let toolbarTimer = null;
let menuOpen = false;
let volumeDragging = false;

function showToolbar({ sticky = false } = {}) {
  clearTimeout(toolbarTimer);
  dom.toolbar.classList.remove('idle');
  if (sticky || menuOpen || volumeDragging) return;
  toolbarTimer = setTimeout(() => {
    if (!menuOpen && !volumeDragging) dom.toolbar.classList.add('idle');
  }, 2800);
}

function closeMenu() {
  menuOpen = false;
  dom.menu.hidden = true;
  dom.menuButton.setAttribute('aria-expanded', 'false');
  showToolbar();
}

function setFullscreenIcon(value) {
  dom.fullscreen.classList.toggle('is-fullscreen', Boolean(value));
  dom.fullscreen.title = value ? '退出全屏（F11）' : '全屏（F11）';
  dom.fullscreen.setAttribute('aria-label', value ? '退出全屏' : '全屏');
}

async function toggleFullscreen() {
  try {
    const value = await api.toggleFullscreen();
    setFullscreenIcon(value);
    layout();
  } catch {
    /* 忽略 */
  }
}

function bindUi() {
  window.addEventListener('resize', layout);
  window.addEventListener('message', onAnswerFrameMessage);
  api.onResize(layout);
  api.onFullscreenChange((value) => {
    setFullscreenIcon(value);
    layout();
  });

  document.addEventListener('pointermove', () => showToolbar(), { passive: true });
  document.addEventListener('pointerdown', () => showToolbar(), { passive: true });

  dom.toolbar.addEventListener('mouseenter', () => showToolbar({ sticky: true }));
  dom.toolbar.addEventListener('mouseleave', () => {
    if (!menuOpen && !volumeDragging) showToolbar();
  });

  dom.volume.addEventListener('pointerdown', () => {
    volumeDragging = true;
    showToolbar({ sticky: true });
  });
  window.addEventListener('pointerup', () => {
    if (volumeDragging) {
      volumeDragging = false;
      showToolbar();
    }
  });
  dom.volume.addEventListener('input', () => {
    setVolume(dom.volume.value);
    showToolbar({ sticky: true });
  });
  dom.volume.addEventListener('change', () => {
    setVolume(dom.volume.value);
    showToolbar();
  });

  dom.mute.addEventListener('click', () => {
    setMuted(!state.muted);
    showToolbar();
  });

  dom.fullscreen.addEventListener('click', () => {
    toggleFullscreen();
    showToolbar();
  });

  dom.menuButton.addEventListener('click', (event) => {
    event.stopPropagation();
    menuOpen = !menuOpen;
    dom.menu.hidden = !menuOpen;
    dom.menuButton.setAttribute('aria-expanded', String(menuOpen));
    if (menuOpen) showToolbar({ sticky: true });
    else showToolbar();
  });

  document.addEventListener('pointerdown', (event) => {
    if (!menuOpen) return;
    if (!dom.menuWrap.contains(event.target)) closeMenu();
  });

  dom.restart.addEventListener('click', () => {
    closeMenu();
    const number = state.ep ? state.ep.number : 1;
    startEpisode(number, { reset: true });
  });

  dom.quit.addEventListener('click', () => {
    closeMenu();
    api.requestQuit({ episode: state.ep ? state.ep.number : 1 });
  });

  // 首页 / 章节
  dom.homeContinue.addEventListener('click', () => {
    const number = state.save && state.save.lastEpisode ? state.save.lastEpisode : 1;
    const summary = episodeSummary(number);
    startEpisode(number, { fromNode: summary.node });
  });

  dom.homeStart.addEventListener('click', () => {
    startEpisode(1, { reset: true });
  });

  dom.homeChapters.addEventListener('click', () => openChapters());
  if (dom.bookBack) {
    dom.bookBack.addEventListener('click', () => closeChapters());
  }
  if (dom.bookPrev) {
    dom.bookPrev.addEventListener('click', () => flipBookTo(state.book.spread - 1));
  }
  if (dom.bookNext) {
    dom.bookNext.addEventListener('click', () => flipBookTo(state.book.spread + 1));
  }
  if (dom.book) {
    dom.book.addEventListener('click', (event) => {
      const button = event.target.closest('.book-enter');
      if (!button || button.disabled) return;
      const number = Number(button.dataset.chapter);
      const entry = state.book.entries.find((item) => item.number === number && !item.placeholder);
      if (!entry) return;
      closeChapters();
      if (entry.status === 'completed') {
        startEpisode(entry.number);
      } else {
        startEpisode(entry.number, {
          fromNode: entry.summary && entry.summary.node ? entry.summary.node : null,
        });
      }
    });
  }
  dom.homeQuit.addEventListener('click', () => {
    api.requestQuit({ episode: state.ep ? state.ep.number : 1 });
  });

  dom.menuHome.addEventListener('click', () => {
    closeMenu();
    showHome();
  });

  if (dom.returnHome) {
    dom.returnHome.addEventListener('click', () => openReturnHome());
  }
  if (dom.returnCancel) {
    dom.returnCancel.addEventListener('click', () => closeReturnHome());
  }
  if (dom.returnConfirm) {
    dom.returnConfirm.addEventListener('click', () => {
      confirmReturnHome();
    });
  }
  if (dom.returnMask) {
    dom.returnMask.addEventListener('pointerdown', (event) => {
      if (event.target === dom.returnMask) closeReturnHome();
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.repeat) return;
    const key = event.key;

    // 回首页确认层打开时独占键盘：Tab 循环、Esc 取消、Enter 走当前焦点
    if (state.returnMaskOpen) {
      if (key === 'Escape') {
        event.preventDefault();
        closeReturnHome();
        return;
      }
      if (key === 'Tab') {
        event.preventDefault();
        const next = document.activeElement === dom.returnCancel
          ? dom.returnConfirm
          : dom.returnCancel;
        setReturnDefault(next === dom.returnConfirm ? 'confirm' : 'cancel');
        if (next) {
          try {
            next.focus({ preventScroll: true });
          } catch {
            /* 忽略 */
          }
        }
        return;
      }
      if (key === 'Enter') {
        event.preventDefault();
        if (document.activeElement === dom.returnConfirm) confirmReturnHome();
        else closeReturnHome();
        return;
      }
      event.preventDefault();
      return;
    }

    if (key === 'Enter' && state.trace) {
      event.preventDefault();
      autoCompleteTrace();
      return;
    }

    if (event.code === 'Space' && state.interaction && state.interaction.type === 'rhythm') {
      event.preventDefault();
      if (!state.interaction.started && state.interaction.startJudgment) {
        state.interaction.startJudgment();
      } else {
        handleRhythmInput(state.interaction, performance.now());
      }
      return;
    }

    if (!dom.chapters.hidden && (key === 'ArrowLeft' || key === 'ArrowRight')) {
      event.preventDefault();
      flipBookTo(state.book.spread + (key === 'ArrowRight' ? 1 : -1));
      return;
    }

    if (key === 'Escape') {
      event.preventDefault();
      if (!dom.chapters.hidden) {
        closeChapters();
        return;
      }
      if (menuOpen) {
        closeMenu();
        return;
      }
      api.requestQuit({ episode: state.ep ? state.ep.number : 1 });
      return;
    }

    if (key === 'Enter' && !dom.home.hidden && dom.chapters.hidden) {
      event.preventDefault();
      if (!dom.homeContinue.hidden) dom.homeContinue.click();
      else dom.homeStart.click();
      return;
    }

    if (key === 'F11') {
      event.preventDefault();
      toggleFullscreen();
      return;
    }

    if (key === 'm' || key === 'M') {
      event.preventDefault();
      setMuted(!state.muted);
      showToolbar();
      return;
    }

    if (key === '1' || key === '2' || key === '3') {
      event.preventDefault();
      if (state.choicesVisible) choose(Number(key) - 1);
    }
  });

  window.addEventListener('blur', () => {
    if (!state.interaction) return;
    if (state.interaction.type === 'stamp') {
      if (state.interaction.held) stampAbortRound(state.interaction, true);
      return;
    }
    if (state.interaction.type === 'rhythm') {
      const nodeId = state.currentId;
      cancelInteraction();
      if (nodeId) playNode(nodeId);
    }
  });

  document.addEventListener('contextmenu', (event) => event.preventDefault());
  document.addEventListener('dragstart', (event) => event.preventDefault());
}

/* ------------------------------------------------------------------ */
/* 启动                                                                */
/* ------------------------------------------------------------------ */

async function boot() {
  bindUi();
  layout();

  if (!api) {
    showError('应用桥接没有加载');
    return;
  }

  let data;
  try {
    data = await api.bootstrap();
  } catch (err) {
    showError(`启动失败：${err && err.message ? err.message : err}`);
    return;
  }

  state.episodes = data.episodes || [];
  state.warnings = data.warnings || [];
  state.save = data.save || null;
  state.assetsRootUrl = data.assetsRootUrl || null;

  if (dom.homePhoto) {
    if (state.assetsRootUrl) {
      const base = state.assetsRootUrl.endsWith('/')
        ? state.assetsRootUrl
        : `${state.assetsRootUrl}/`;
      dom.homePhoto.style.backgroundImage = `url("${new URL('ui/home_bg_claude.jpg', base).href}")`;
    } else {
      dom.homePhoto.style.backgroundImage = 'url("../../assets/ui/home_bg_claude.jpg")';
    }
  }

  if (state.warnings.length) {
    console.warn(state.warnings.join('\n'));
  }

  if (state.save && state.save.settings) {
    state.volume = clamp(Math.round(Number(state.save.settings.volume)), 0, 100);
    state.muted = Boolean(state.save.settings.muted);
  }
  dom.volume.value = String(state.volume);
  dom.volumeValue.textContent = `${state.volume}%`;
  renderMuteButton();
  applyVolume();

  if (!state.episodes.length) {
    showError(data.warnings && data.warnings.length
      ? '素材目录里没有可播放的剧集。'
      : '没有可播放的剧集。');
    return;
  }

  // 先进首页：有存档时给「继续」，没有就是「开始游戏」
  showHome();
  showToolbar();
}

boot();
