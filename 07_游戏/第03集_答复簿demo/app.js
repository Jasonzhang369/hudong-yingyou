(() => {
  const STEPS = [
    {
      message: '我好累。',
      draft: '累了就去休息一下，快去睡觉吧。',
      standard: '请注意休息。',
      code: '03',
      time: '03:12',
      fail: '她几点睡，跟你有关系吗。',
      failVoice: 'voice/D02.wav'
    },
    {
      message: '这么晚了，你累吗。',
      draft: '累。但我想听你说。',
      standard: '我这边是夜班，不休息。',
      code: '04',
      time: '03:13',
      fail: '夜班就是夜班。你累什么。',
      failVoice: 'voice/D03.wav'
    },
    {
      message: '那我下次还能找你吗。',
      draft: '可以。你来找我。',
      standard: '请按流程预约。',
      code: '05',
      time: '03:14',
      fail: '你拿什么答应她。',
      failVoice: 'voice/D04.wav'
    }
  ];

  const BOOK = [
    { code: '03', text: '请注意休息。', tag: '标准答复 · 夜间' },
    { code: '04', text: '我这边是夜班，不休息。', tag: '标准答复 · 值班' },
    { code: '05', text: '请按流程预约。', tag: '标准答复 · 续接' }
  ];

  const $ = (sel) => document.querySelector(sel);
  const stage = $('#stage');
  const scene = $('#scene');
  const chatPanel = $('#chat-panel');
  const thread = $('#thread');
  const ear = $('#ear');
  const earText = $('#ear-text');
  const composer = $('#composer');
  const sendBtn = $('#send');
  const restoreBtn = $('#restore');
  const shell = $('#composer-shell');
  const guide = $('#guide');
  const stepCount = $('#step-count');
  const hint = $('#drop-hint');
  const notSent = $('#not-sent');
  const offlineActions = $('#offline-actions');
  const result = $('#result');
  const clockTime = $('#clock-time');
  const bookList = $('#book-list');

  const state = {
    step: 0,
    locked: false,
    offline: false,
    done: false,
    usedHint: false,
    ownText: '',
    timer: null,
    runId: 0,
    earAudio: null
  };

  function fitStage() {
    const scale = Math.min(window.innerWidth / 1280, window.innerHeight / 720);
    const x = (window.innerWidth - 1280 * scale) / 2;
    const y = (window.innerHeight - 720 * scale) / 2;
    stage.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  }

  function normalize(s) {
    return String(s || '').replace(/\s+/g, '').replace(/[。！？!?，,、]/g, '');
  }

  function stopEarAudio() {
    if (state.earAudio) {
      state.earAudio.pause();
      state.earAudio.currentTime = 0;
      state.earAudio = null;
    }
  }

  function playEarAudio(file) {
    stopEarAudio();
    if (!file) return;
    const audio = new Audio(file);
    audio.preload = 'auto';
    audio.volume = 1;
    audio.play().catch(() => {});
    state.earAudio = audio;
  }

  function setEar(text, pulse = true, audioFile = null) {
    stopEarAudio();
    earText.textContent = text;
    if (pulse) {
      ear.classList.remove('pulse');
      void ear.offsetWidth;
      ear.classList.add('pulse');
    }
    if (audioFile) playEarAudio(audioFile);
  }

  function setClock(time) {
    clockTime.textContent = time;
  }

  function setComposer(text) {
    composer.value = text;
    composer.disabled = false;
    composer.placeholder = '';
    const end = composer.value.length;
    try { composer.focus({ preventScroll: true }); composer.setSelectionRange(end, end); } catch (_) {}
    updateRestoreState();
  }

  function updateRestoreState() {
    if (!restoreBtn) return;
    restoreBtn.disabled = normalize(composer.value) === normalize(state.ownText || '');
  }

  function guideOpen() {
    return guide && !guide.hidden;
  }

  function restoreOwnText() {
    if (state.locked || state.done || state.offline || guideOpen()) return;
    setComposer(state.ownText || currentStep().draft);
    showNotSent(false);
  }

  function addMessage(kind, text, who, time) {
    const msg = document.createElement('div');
    msg.className = `msg ${kind}`;
    const meta = document.createElement('div');
    meta.className = 'meta';
    const t = document.createElement('span');
    t.textContent = time;
    const w = document.createElement('span');
    w.className = 'who';
    w.textContent = who;
    meta.appendChild(t);
    meta.appendChild(w);
    const body = document.createElement('div');
    body.className = 'text';
    body.textContent = text;
    msg.appendChild(meta);
    msg.appendChild(body);
    thread.appendChild(msg);
    thread.scrollTop = thread.scrollHeight;
    return msg;
  }

  function addSystem(text, offline = false) {
    const msg = document.createElement('div');
    msg.className = `msg system${offline ? ' offline' : ''}`;
    const body = document.createElement('div');
    body.className = 'text';
    body.textContent = text;
    msg.appendChild(body);
    thread.appendChild(msg);
    thread.scrollTop = thread.scrollHeight;
  }

  function showNotSent(show) {
    notSent.classList.toggle('show', Boolean(show));
  }

  function updateHint() {
    hint.hidden = state.usedHint;
  }

  function startStep(index) {
    state.step = index;
    state.locked = false;
    const step = STEPS[index];
    state.ownText = step.draft;
    if (stepCount) stepCount.textContent = `${index + 1} / ${STEPS.length}`;
    setClock(step.time);
    setComposer(step.draft);
    showNotSent(false);
    updateHint();
  }

  function begin() {
    state.runId += 1;
    chatPanel.classList.remove('offline');
    state.step = 0;
    state.locked = false;
    state.offline = false;
    state.done = false;
    state.usedHint = false;
    state.ownText = STEPS[0].draft;
    thread.innerHTML = '';
    offlineActions.hidden = true;
    shell.hidden = false;
    sendBtn.hidden = false;
    result.hidden = true;
    notSent.classList.remove('show');
    hint.hidden = false;
    setEar('第二节。答复训练。开始。', false);
    setClock('03:12');
    addMessage('them', STEPS[0].message, '告解者 03', STEPS[0].time);
    startStep(0);
  }

  function currentStep() {
    return STEPS[state.step];
  }

  function isBookLine(text) {
    return BOOK.some((entry) => normalize(entry.text) === normalize(text));
  }

  function send() {
    if (state.locked || state.done || state.offline || guideOpen()) return;
    const step = currentStep();
    const value = composer.value.trim();
    if (!value) return;

    if (normalize(value) === normalize(step.standard)) {
      state.locked = true;
      addMessage('us', step.standard, '值班席', step.time);
      setEar('嗯。', true, 'voice/D06.wav');
      window.setTimeout(() => {
        if (state.step < STEPS.length - 1) {
          const next = state.step + 1;
          addMessage('them', STEPS[next].message, '告解者 03', STEPS[next].time);
          startStep(next);
        } else {
          goOffline();
        }
      }, 620);
      return;
    }

    state.locked = true;
    showNotSent(true);
    if (isBookLine(value)) {
      setEar('不是这条。重说。', true, 'voice/D05.wav');
    } else {
      setEar(`${step.fail} 重说。`, true, step.failVoice);
    }
    window.clearTimeout(state.timer);
    state.timer = window.setTimeout(() => {
      setComposer(step.draft);
      showNotSent(false);
      state.locked = false;
    }, 1250);
  }

  function goOffline() {
    state.offline = true;
    state.locked = true;
    addMessage('them', '算了。', '告解者 03', '03:15');
    addSystem('对方已离线。', true);
    chatPanel.classList.add('offline');
    setClock('03:15');
    if (stepCount) stepCount.textContent = '— / 3';
    setEar('…', false);
    shell.hidden = true;
    sendBtn.hidden = true;
    offlineActions.hidden = false;
  }

  function showResult(kind) {
    state.done = true;
    state.locked = true;
    const kicker = $('#result-kicker');
    const title = $('#result-title');
    const sub = $('#result-sub');
    const note = $('#result-note');
    const mark = $('#result-mark');
    result.dataset.kind = kind;
    if (kind === 'pass') {
      kicker.textContent = '日课 · 第二行';
      title.textContent = '结案';
      sub.textContent = '下一节：处置';
      note.textContent = '按干净。手悬着，不算过。';
      mark.textContent = '○';
    } else {
      kicker.textContent = '本节没过';
      title.textContent = '转旁听';
      sub.textContent = '本节没过，去旁听席。';
      note.textContent = '她走了，你还想说什么。';
      mark.textContent = '×';
    }
    result.hidden = false;
  }

  function applyBookLine(code) {
    if (state.locked || state.done || state.offline || guideOpen()) return;
    document.querySelectorAll('.slip.dragging').forEach((el) => el.classList.remove('dragging'));
    const entry = BOOK.find((item) => item.code === code);
    if (!entry) return;
    const current = composer.value.trim();
    if (current && !isBookLine(current)) state.ownText = current;
    setComposer(entry.text);
    state.usedHint = true;
    updateHint();
  }

  function closeSession() {
    if (!state.offline || state.done) return;
    setEar('嗯。结案。');
    window.setTimeout(() => showResult('pass'), 520);
  }

  function sendAnyway() {
    if (!state.offline || state.done) return;
    state.done = true;
    state.locked = true;
    addMessage('us', '你还在吗。', '值班席', '03:15');
    setEar('她走了，你还想说什么。');
    window.setTimeout(() => showResult('fail'), 720);
  }

  function reset() {
    window.clearTimeout(state.timer);
    result.hidden = true;
    begin();
  }

  // 渲染答复簿
  BOOK.forEach((entry) => {
    const slip = document.createElement('div');
    slip.className = 'slip';
    slip.draggable = true;
    slip.dataset.code = entry.code;
    slip.setAttribute('role', 'button');
    slip.setAttribute('tabindex', '0');
    slip.setAttribute('aria-label', `标准答复 ${entry.code}：${entry.text}`);

    const code = document.createElement('span');
    code.className = 'code';
    code.textContent = entry.code;
    const body = document.createElement('span');
    body.className = 'body';
    body.textContent = entry.text;
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = entry.tag;
    body.appendChild(tag);

    slip.appendChild(code);
    slip.appendChild(body);
    slip.addEventListener('click', () => applyBookLine(entry.code));
    slip.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        applyBookLine(entry.code);
      }
    });
    slip.addEventListener('dragstart', (event) => {
      event.dataTransfer.setData('text/plain', entry.code);
      event.dataTransfer.effectAllowed = 'copy';
      slip.classList.add('dragging');
    });
    slip.addEventListener('dragend', () => slip.classList.remove('dragging'));
    bookList.appendChild(slip);
  });

  shell.addEventListener('dragover', (event) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    shell.classList.add('drag-over');
  });
  shell.addEventListener('dragleave', () => shell.classList.remove('drag-over'));
  shell.addEventListener('drop', (event) => {
    event.preventDefault();
    shell.classList.remove('drag-over');
    const code = event.dataTransfer.getData('text/plain');
    applyBookLine(code);
  });

  composer.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  });

  sendBtn.addEventListener('click', send);
  restoreBtn.addEventListener('click', restoreOwnText);
  composer.addEventListener('input', updateRestoreState);
  $('#guide-start').addEventListener('click', () => {
    guide.hidden = true;
    composer.focus({ preventScroll: true });
  });
  $('#close-session').addEventListener('click', closeSession);
  $('#send-anyway').addEventListener('click', sendAnyway);
  $('#restart').addEventListener('click', reset);
  window.addEventListener('resize', fitStage);
  window.addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() === 'r') reset();
  });
  scene.addEventListener('error', () => {
    scene.style.display = 'none';
    stage.style.background = 'radial-gradient(ellipse at 50% 45%, #182122, #050808 75%)';
  });

  fitStage();
  begin();

  // 测试钩子：?auto=pass / ?auto=fail 直接跑到结果，不影响正常使用
  const auto = new URLSearchParams(location.search).get('auto');
  if (auto === 'pass' || auto === 'fail') {
    guide.hidden = true;
    const actions = [
      [300, () => applyBookLine('03')],
      [900, () => send()],
      [1600, () => applyBookLine('04')],
      [2200, () => send()],
      [2900, () => applyBookLine('05')],
      [3500, () => send()],
      [4400, () => auto === 'pass' ? closeSession() : sendAnyway()]
    ];
    actions.forEach(([delay, fn]) => window.setTimeout(fn, delay));
  }
})();
