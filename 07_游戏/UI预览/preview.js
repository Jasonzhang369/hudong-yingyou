'use strict';

const stage = document.getElementById('stage');
const body = document.body;
const params = new URLSearchParams(window.location.search);
const toast = document.getElementById('preview-toast');
let toastTimer = null;

const validStates = ['home', 'play', 'chapters'];
const validThemes = ['archive', 'chapel'];

let currentState = validStates.includes(params.get('state')) ? params.get('state') : 'home';
let currentTheme = validThemes.includes(params.get('theme')) ? params.get('theme') : 'archive';

function layout() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const scale = Math.min(vw / 1280, vh / 720);
  stage.style.transform = `scale(${scale})`;
  stage.style.left = `${(vw - 1280 * scale) / 2}px`;
  stage.style.top = `${(vh - 720 * scale) / 2}px`;
}

function renderState(state) {
  currentState = validStates.includes(state) ? state : 'home';
  body.classList.remove('state-home', 'state-play', 'state-chapters');
  body.classList.add(`state-${currentState}`);
  stage.dataset.state = currentState;

  for (const button of document.querySelectorAll('[data-preview-state]')) {
    button.classList.toggle('is-active', button.dataset.previewState === currentState);
  }
}

function renderTheme(theme) {
  currentTheme = validThemes.includes(theme) ? theme : 'archive';
  body.classList.remove('theme-archive', 'theme-chapel');
  body.classList.add(`theme-${currentTheme}`);
  stage.dataset.theme = currentTheme;

  for (const button of document.querySelectorAll('[data-preview-theme]')) {
    button.classList.toggle('is-active', button.dataset.previewTheme === currentTheme);
  }
}

function setClean(clean) {
  body.classList.toggle('clean', clean);
}

function showPreviewToast(text) {
  if (!toast) return;
  toast.textContent = text;
  toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 2200);
}

/* ----------------------------- 章节书页 ----------------------------- */

const pad2 = (number) => String(number).padStart(2, '0');

const chapterData = [
  {
    no: 1,
    title: '起点',
    status: 'completed',
    statusText: '已完成 · 可重看',
    enter: '重看本章',
    photo: 'assets/home_bg_claude.jpg',
    quote: '这里是起点间。你是第七号。',
    cite: '— 主教（达里奥）',
  },
  {
    no: 2,
    title: '待制作',
    status: 'locked',
    statusText: '未开放',
    enter: '未开放',
    photo: null,
    quote: '尚未写下的一页。',
    cite: '— 待续',
  },
  {
    no: 3,
    title: '待制作',
    status: 'locked',
    statusText: '未开放',
    enter: '未开放',
    photo: null,
    quote: '尚未写下的一页。',
    cite: '— 待续',
  },
  {
    no: 4,
    title: '待制作',
    status: 'locked',
    statusText: '未开放',
    enter: '未开放',
    photo: null,
    quote: '尚未写下的一页。',
    cite: '— 待续',
  },
];

const book = document.getElementById('chapter-book');
const bookTabs = document.getElementById('book-tabs');
const bookCounter = document.getElementById('book-counter');
const bookPrev = document.getElementById('book-prev');
const bookNext = document.getElementById('book-next');
const bookBack = document.getElementById('book-back');
const bookmarkNo = document.getElementById('bookmark-no');
const pageLeft = book ? book.querySelector('.page-left') : null;
const pageRight = book ? book.querySelector('.page-right') : null;
const pageLeftInner = pageLeft ? pageLeft.querySelector('.page-inner') : null;
const pageRightInner = pageRight ? pageRight.querySelector('.page-inner') : null;

const SPREAD_SIZE = 2;
const spreadCount = Math.ceil(chapterData.length / SPREAD_SIZE);
let spreadIndex = 0;
let bookTurning = false;

function chapterAt(index) {
  if (chapterData[index]) return chapterData[index];
  return {
    no: index + 1,
    title: '待制作',
    status: 'locked',
    statusText: '未开放',
    enter: '未开放',
    photo: null,
    quote: '尚未写下的一页。',
    cite: '— 待续',
  };
}

function pageHTML(chapter, pageNo) {
  const locked = chapter.status === 'locked';
  const photo = !locked && chapter.photo
    ? `<img src="${chapter.photo}" alt="">`
    : `<div class="photo-locked"><span class="photo-diamond"></span><span>待公开</span></div>`;

  return `
    <div class="page-top">
      <span class="page-ep">第 ${pad2(chapter.no)} 集</span>
      <span class="page-seal" aria-hidden="true">卷</span>
    </div>
    <p class="page-kicker">CHAPTER ${pad2(chapter.no)}</p>
    <h2 class="page-title">${chapter.title}</h2>
    <p class="page-status" data-status="${chapter.status}"><i></i><span>${chapter.statusText}</span></p>
    <div class="page-rule"></div>
    <figure class="page-photo ${locked ? 'is-locked' : ''}">
      ${photo}
      <figcaption class="photo-tag">${locked ? '本章图鉴 · 待公开' : `本章图鉴 · ${pad2(chapter.no)}`}</figcaption>
    </figure>
    <blockquote class="page-quote ${locked ? 'is-locked' : ''}">
      <p>${chapter.quote}</p>
      <cite>${chapter.cite}</cite>
    </blockquote>
    <button class="book-enter" type="button" data-chapter="${chapter.no}" ${locked ? 'disabled' : ''}>
      <svg class="crest" aria-hidden="true"><use href="#claude-mark"></use></svg>
      <span>${chapter.enter}</span>
    </button>
    <div class="page-foot">
      <span>档案 ${pad2(chapter.no)}</span>
      <span>${pad2(pageNo)}</span>
    </div>
  `;
}

function updateTabs() {
  if (!bookTabs) return;
  const openFrom = spreadIndex * SPREAD_SIZE;
  const openTo = openFrom + SPREAD_SIZE;
  [...bookTabs.children].forEach((tab, index) => {
    const open = index >= openFrom && index < openTo;
    tab.classList.toggle('is-open', open);
    tab.classList.toggle('is-locked', chapterData[index].status === 'locked');
    tab.setAttribute('aria-selected', String(open));
  });
}

function renderSpread(index) {
  if (!book || !pageLeftInner || !pageRightInner) return;
  spreadIndex = Math.max(0, Math.min(spreadCount - 1, index));
  const leftIndex = spreadIndex * SPREAD_SIZE;
  const left = chapterAt(leftIndex);
  const right = chapterAt(leftIndex + 1);

  pageLeftInner.innerHTML = pageHTML(left, leftIndex + 1);
  pageRightInner.innerHTML = pageHTML(right, leftIndex + 2);

  if (bookmarkNo) bookmarkNo.textContent = `${pad2(left.no)}–${pad2(right.no)}`;
  if (bookCounter) {
    const endNo = Math.min(right.no, chapterData.length);
    bookCounter.textContent = left.no === endNo
      ? `第 ${pad2(left.no)} / ${pad2(chapterData.length)} 集`
      : `第 ${pad2(left.no)}–${pad2(endNo)} / ${pad2(chapterData.length)} 集`;
  }
  if (bookPrev) bookPrev.disabled = spreadIndex === 0;
  if (bookNext) bookNext.disabled = spreadIndex === spreadCount - 1;
  book.dataset.spread = String(spreadIndex);

  updateTabs();
}

function buildTabs() {
  if (!bookTabs) return;
  bookTabs.innerHTML = '';
  chapterData.forEach((chapter, index) => {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'book-tab';
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-label', `第 ${pad2(chapter.no)} 集：${chapter.title}`);
    tab.textContent = pad2(chapter.no);
    tab.addEventListener('click', () => {
      const targetSpread = Math.floor(index / SPREAD_SIZE);
      if (targetSpread !== spreadIndex) flipToSpread(targetSpread);
    });
    bookTabs.appendChild(tab);
  });
  updateTabs();
}

function flipToSpread(index) {
  if (!book || bookTurning) return;
  if (!Number.isInteger(index) || index < 0 || index >= spreadCount) return;
  if (index === spreadIndex) return;

  const direction = index > spreadIndex ? 1 : -1;
  const source = direction > 0 ? pageRight : pageLeft;
  if (!source) {
    renderSpread(index);
    return;
  }

  const clone = source.cloneNode(true);
  clone.querySelectorAll('[id]').forEach((element) => element.removeAttribute('id'));
  clone.classList.add('flip-page', direction > 0 ? 'is-next' : 'is-prev');
  book.appendChild(clone);

  bookTurning = true;
  setTimeout(() => renderSpread(index), 170);
  setTimeout(() => {
    clone.remove();
    bookTurning = false;
  }, 580);
}

function initBook() {
  if (!book) return;
  buildTabs();
  renderSpread(0);
  if (bookPrev) bookPrev.addEventListener('click', () => flipToSpread(spreadIndex - 1));
  if (bookNext) bookNext.addEventListener('click', () => flipToSpread(spreadIndex + 1));
  if (bookBack) bookBack.addEventListener('click', () => renderState('home'));

  book.addEventListener('click', (event) => {
    const button = event.target.closest('.book-enter');
    if (!button || button.disabled) return;
    const no = Number(button.dataset.chapter);
    const chapter = chapterData.find((entry) => entry.no === no);
    if (!chapter || chapter.status === 'locked') return;
    showPreviewToast(`进入第 ${pad2(chapter.no)} 集`);
    renderState('play');
  });
}

document.querySelectorAll('[data-preview-state]').forEach((button) => {
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    renderState(button.dataset.previewState);
  });
});

document.querySelectorAll('[data-preview-theme]').forEach((button) => {
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    renderTheme(button.dataset.previewTheme);
  });
});

document.querySelectorAll('[data-preview-clean]').forEach((button) => {
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    setClean(true);
  });
});

document.querySelectorAll('.home-btn').forEach((button) => {
  button.addEventListener('click', () => {
    const action = button.dataset.action;
    if (action === 'chapters') {
      renderState('chapters');
      return;
    }
    if (action === 'new') {
      // 预览里模拟“新游戏”：隐藏继续，章节标成未开始，然后进入画面预览
      const continueButton = document.querySelector('[data-action="continue"]');
      if (continueButton) continueButton.hidden = true;
      const firstChapter = chapterData[0];
      firstChapter.status = 'unstarted';
      firstChapter.statusText = '未开始';
      firstChapter.note = '本章尚未开始。';
      firstChapter.enter = '开始本章';
      spreadIndex = 0;
      renderSpread(0);
      showPreviewToast('新游戏：从第 01 集 · 入场动画开始');
      renderState('play');
      return;
    }
    if (action === 'continue') {
      renderState('play');
    }
  });
});

document.querySelectorAll('.choice').forEach((button) => {
  button.addEventListener('click', () => {
    button.animate(
      [
        { transform: 'translateY(0)', opacity: 1 },
        { transform: 'translateY(-1px)', opacity: 0.55 },
        { transform: 'translateY(0)', opacity: 1 },
      ],
      { duration: 260, easing: 'ease-out' }
    );
  });
});

window.addEventListener('keydown', (event) => {
  if (event.key === 'h' || event.key === 'H') {
    body.classList.toggle('clean');
    return;
  }
  if (event.key === 'Escape' && currentState === 'chapters') {
    renderState('home');
  }
});

document.addEventListener('keydown', (event) => {
  if (currentState !== 'chapters' || bookTurning) return;
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    flipToSpread(spreadIndex - 1);
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    flipToSpread(spreadIndex + 1);
  }
});

window.addEventListener('resize', layout);

initBook();
if (params.get('clean') === '1') setClean(true);
renderTheme(currentTheme);
renderState(currentState);
layout();
