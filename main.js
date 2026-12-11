/**
 * js/main.js — каркас страницы: связка UI, VK Bridge и игрового поля.
 * Игровая логика и отрисовка живут в js/game.js.
 */

import { initVK, loadProgress, saveProgress } from './vk.js';
import { TOTAL_LEVELS } from './levels.js';
import { createGame } from './game.js';

const SOUND_KEY = 'gusw_sound';
const MAX_HEARTS = 3;
const DEFAULT_ZOOM = 1;
const MIN_ZOOM = 1;
const MAX_ZOOM = 1.8;
const BOOSTER_CHARGES = 2;               // стартовые заряды каждого бустера
const BOOSTER_TYPES = ['hint', 'net', 'flip'];
const BOOSTER_PROMPTS = {
  net: 'Сачок активен: нажмите на гусеницу, чтобы поймать её',
  flip: 'Разворот активен: нажмите на гусеницу, чтобы развернуть её',
};

const state = {
  level: 1,
  hearts: MAX_HEARTS,
  muted: false,
  paused: false,
  zoom: DEFAULT_ZOOM,
  vkReady: false,
  boosters: { hint: BOOSTER_CHARGES, net: BOOSTER_CHARGES, flip: BOOSTER_CHARGES },
  boosterMode: null,                     // null | 'net' | 'flip'
};

const dom = {};
let game = null;
let toastTimer = 0;

/* ---------- Вспомогательные функции ---------- */

function emit(name, detail) {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

function clampZoom(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_ZOOM;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(n * 100) / 100));
}

function formatZoom(value) {
  return `${Number(value.toFixed(2))}x`;
}

/* ---------- Игровое поле ---------- */

function sizeCanvas() {
  if (game) {
    game.resize();
    return;
  }
  if (!dom.canvas || !dom.holder) return;

  // запасной вариант, пока игра ещё не создана
  const rect = dom.holder.getBoundingClientRect();
  const w = Math.max(1, Math.floor(rect.width));
  const h = Math.max(1, Math.floor(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 3);

  dom.canvas.width = Math.round(w * dpr);
  dom.canvas.height = Math.round(h * dpr);
  dom.canvas.style.width = `${w}px`;
  dom.canvas.style.height = `${h}px`;
}


/* ---------- Обновление элементов интерфейса ---------- */

function setLevel(level) {
  const n = Math.floor(Number(level));
  state.level = Number.isFinite(n) && n >= 1 ? n : 1;
  if (dom.levelValue) dom.levelValue.textContent = String(state.level);
  renderLevelGrid();
}

function setHearts(count) {
  const n = Math.max(0, Math.min(MAX_HEARTS, Math.floor(Number(count))));
  state.hearts = n;
  if (dom.hearts) {
    const hearts = dom.hearts.querySelectorAll('.heart');
    hearts.forEach((heart, index) => {
      heart.classList.toggle('is-lost', index >= n);
    });
    dom.hearts.setAttribute('aria-label', `Жизни: ${n} из ${MAX_HEARTS}`);
  }
}

function setMuted(muted) {
  state.muted = !!muted;
  if (dom.btnSound) {
    dom.btnSound.setAttribute('aria-pressed', state.muted ? 'false' : 'true');
    dom.btnSound.setAttribute('aria-label', state.muted ? 'Звук выключен' : 'Звук включён');
  }
  try {
    window.localStorage.setItem(SOUND_KEY, state.muted ? '0' : '1');
  } catch (error) {
    console.warn('[main] не удалось сохранить настройку звука:', error);
  }
  emit('game:sound', { muted: state.muted });
}

function setPaused(paused) {
  state.paused = !!paused;
  if (dom.btnPause) {
    dom.btnPause.setAttribute('aria-pressed', state.paused ? 'true' : 'false');
    dom.btnPause.setAttribute('aria-label', state.paused ? 'Продолжить' : 'Пауза');
  }
  if (dom.pauseOverlay) dom.pauseOverlay.hidden = !state.paused;
  if (state.paused && state.boosterMode) setBoosterMode(null);
  emit('game:pause', { paused: state.paused });
}

function setZoom(value) {
  state.zoom = clampZoom(value);
  if (dom.canvas) {
    dom.canvas.dataset.zoom = String(state.zoom);
    dom.canvas.style.transform = `scale(${state.zoom})`;
  }
  if (dom.zoomLabel) dom.zoomLabel.textContent = formatZoom(state.zoom);
  if (dom.zoomSlider && Number(dom.zoomSlider.value) !== state.zoom) {
    dom.zoomSlider.value = String(state.zoom);
  }
  emit('game:zoomchange', { zoom: state.zoom });
}

/* ---------- Бустеры ---------- */

function boosterButton(type) {
  if (!dom.boosters) return null;
  return dom.boosters.find((button) => button.dataset.booster === type) || null;
}

/** Добавляет на кнопки бустеров бейджи с количеством зарядов. */
function ensureBoosterBadges() {
  BOOSTER_TYPES.forEach((type) => {
    const button = boosterButton(type);
    if (!button) return;
    if (!button.querySelector('.booster__badge')) {
      const badge = document.createElement('span');
      badge.className = 'booster__badge';
      badge.setAttribute('aria-hidden', 'true');
      button.appendChild(badge);
    }
  });
}

function renderBooster(type) {
  const button = boosterButton(type);
  if (!button) return;

  const charges = Math.max(0, Math.floor(state.boosters[type] || 0));
  const badge = button.querySelector('.booster__badge');
  if (badge) badge.textContent = String(charges);

  const nameNode = button.querySelector('.booster__name');
  const name = nameNode ? nameNode.textContent.trim() : type;
  const active = state.boosterMode === type;
  const empty = charges <= 0;

  button.classList.toggle('is-empty', empty);
  button.classList.toggle('is-active', active);
  button.setAttribute('aria-pressed', active ? 'true' : 'false');
  button.setAttribute('aria-disabled', empty ? 'true' : 'false');
  button.setAttribute('aria-label', empty ? `${name}. Зарядов нет` : `${name}. Зарядов: ${charges}`);
}

function renderBoosters() {
  BOOSTER_TYPES.forEach(renderBooster);
}

function ensureBoosterToast() {
  if (dom.boosterToast) return dom.boosterToast;
  const toast = document.createElement('div');
  toast.className = 'booster-toast';
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');
  const host = document.getElementById('app-container') || document.body;
  host.appendChild(toast);
  dom.boosterToast = toast;
  return toast;
}

function hideBoosterToast() {
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = 0;
  }
  if (!dom.boosterToast) return;
  dom.boosterToast.classList.remove('is-open');
  dom.boosterToast.textContent = '';
}

function showBoosterToast(text, autoHideMs) {
  if (!text) {
    hideBoosterToast();
    return;
  }
  const toast = ensureBoosterToast();
  if (dom.bottomPanel) toast.style.bottom = `${dom.bottomPanel.offsetHeight + 14}px`;
  toast.textContent = text;
  toast.classList.add('is-open');

  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = autoHideMs
    ? window.setTimeout(() => {
      toastTimer = 0;
      hideBoosterToast();
    }, autoHideMs)
    : 0;
}

/** Включает/выключает режим выбора цели («Сачок», «Разворот»). */
function setBoosterMode(mode) {
  const next = mode === 'net' || mode === 'flip' ? mode : null;
  state.boosterMode = next;
  renderBoosters();
  showBoosterToast(next ? BOOSTER_PROMPTS[next] : '');
  emit('game:boostermode', { mode: next });
}

function handleBoosterClick(type) {
  if (!type || state.paused) return;

  if (type === 'hint') {
    if ((state.boosters.hint || 0) <= 0) {
      showBoosterToast('Заряды подсказки закончились', 1800);
      return;
    }
    // подсказка не должна работать одновременно с режимом выбора цели
    if (state.boosterMode) setBoosterMode(null);
    emit('game:booster', { type: 'hint' });
    return;
  }

  // повторное нажатие на активную кнопку отменяет выбор без списания заряда
  if (state.boosterMode === type) {
    setBoosterMode(null);
    return;
  }

  if ((state.boosters[type] || 0) <= 0) {
    showBoosterToast('Заряды закончились', 1800);
    return;
  }

  setBoosterMode(type);
}

/** Игра сообщает, что бустер реально применён (ok) или не сработал. */
function onBoosterUsed(event) {
  const detail = event.detail || {};
  const type = detail.type;
  if (BOOSTER_TYPES.indexOf(type) < 0) return;

  if (!detail.ok) {
    if (type === 'hint' && detail.reason !== 'inactive') {
      showBoosterToast('Сейчас никто не может уползти', 1800);
    }
    return;
  }

  state.boosters[type] = Math.max(0, (state.boosters[type] || 0) - 1);
  state.boosterMode = null;      // режим выбора закрывается после применения
  hideBoosterToast();
  renderBoosters();
}

/* ---------- Обработчики ---------- */

function readSoundPreference() {
  try {
    return window.localStorage.getItem(SOUND_KEY) === '0';
  } catch (error) {
    return false;
  }
}

/**
 * Сетка быстрого выбора уровня в окне паузы (тест):
 * кнопки 1–TOTAL_LEVELS, 5 штук в ряд.
 */
function buildLevelGrid() {
  if (!dom.pauseLevels || dom.levelButtons.length > 0) return;

  const fragment = document.createDocumentFragment();
  for (let i = 1; i <= TOTAL_LEVELS; i += 1) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pause-level-btn';
    button.dataset.level = String(i);
    button.textContent = String(i);
    button.setAttribute('aria-label', `Перейти на уровень ${i}`);
    fragment.appendChild(button);
    dom.levelButtons.push(button);
  }
  dom.pauseLevels.appendChild(fragment);
  renderLevelGrid();
}

/** Подсвечивает неоновой рамкой кнопку текущего уровня. */
function renderLevelGrid() {
  if (!dom.levelButtons) return;
  dom.levelButtons.forEach((button) => {
    const isActive = Number(button.dataset.level) === state.level;
    button.classList.toggle('is-active', isActive);
    button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    if (isActive) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  });
}

/**
 * Быстрый переход на выбранный уровень (тест):
 * грузим уровень, сохраняем его, закрываем паузу и возвращаем 3 сердца.
 */
function selectLevel(level) {
  const n = Math.floor(Number(level));
  if (!Number.isFinite(n) || n < 1 || n > TOTAL_LEVELS) return;

  if (state.boosterMode) setBoosterMode(null);
  hideBoosterToast();

  setPaused(false);                       // закрываем окно паузы
  setLevel(n);                            // бейдж «Уровень» + активная кнопка
  setHearts(MAX_HEARTS);                  // возвращаем 3 сердца

  if (game) {
    game.setLevel(n);                     // игра сама сбрасывает сердца и фазу
  } else {
    emit('game:restart', { level: n });
  }
  emit('game:levelchange', { level: n });

  // сохраняем выбранный уровень (localStorage + VK Storage)
  saveProgress(n);
}

function bindEvents() {
  if (dom.btnSound) {
    dom.btnSound.addEventListener('click', () => setMuted(!state.muted));
  }

  if (dom.btnPause) {
    dom.btnPause.addEventListener('click', () => setPaused(!state.paused));
  }

  // кнопка «Продолжить» в окне паузы
  if (dom.btnResume) {
    dom.btnResume.addEventListener('click', () => setPaused(false));
  }

  // сетка «Выбор уровня (Тест)» в окне паузы
  if (dom.pauseLevels) {
    dom.pauseLevels.addEventListener('click', (event) => {
      const target = event.target;
      const button = target && typeof target.closest === 'function'
        ? target.closest('.pause-level-btn')
        : null;
      if (!button) return;
      selectLevel(button.dataset.level);
    });
  }

  if (dom.btnRestart) {
    dom.btnRestart.addEventListener('click', () => {
      dom.btnRestart.classList.remove('is-spinning');
      void dom.btnRestart.offsetWidth; // перезапуск CSS-анимации
      dom.btnRestart.classList.add('is-spinning');
      if (state.paused) setPaused(false);
      if (state.boosterMode) setBoosterMode(null);
      emit('game:restart', { level: state.level });
    });
  }

  if (dom.zoomSlider) {
    dom.zoomSlider.addEventListener('input', (event) => {
      setZoom(event.target.value);
    });
  }

  if (dom.boosters) {
    dom.boosters.forEach((button) => {
      button.addEventListener('click', () => handleBoosterClick(button.dataset.booster));
    });
  }

  // разблокировка звука после первого касания (требование мобильных браузеров)
  const unlockAudio = () => emit('game:firstinput');
  document.addEventListener('pointerdown', unlockAudio, { once: true, passive: true });
  document.addEventListener('touchstart', unlockAudio, { once: true, passive: true });

  // пересчёт размеров холста
  window.addEventListener('resize', sizeCanvas);
  window.addEventListener('orientationchange', () => setTimeout(sizeCanvas, 150));
  if (typeof ResizeObserver === 'function' && dom.holder) {
    const observer = new ResizeObserver(() => sizeCanvas());
    observer.observe(dom.holder);
  }

  // сворачивание вкладки/приложения — ставим паузу
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !state.paused) setPaused(true);
  });
  window.addEventListener('vk:viewhide', () => {
    if (!state.paused) setPaused(true);
  });

  // внешние изменения интерфейса (например, из game.js)
  window.addEventListener('game:levelchange', (event) => {
    if (event.detail && event.detail.level !== undefined) setLevel(event.detail.level);
    if (state.boosterMode) setBoosterMode(null);
  });
  window.addEventListener('game:heartchange', (event) => {
    if (event.detail && event.detail.hearts !== undefined) setHearts(event.detail.hearts);
  });
  // результат применения бустера (заряд списываем только при ok)
  window.addEventListener('game:boosterused', onBoosterUsed);

  // запрет системного масштабирования жестами
  document.addEventListener('gesturestart', (event) => event.preventDefault());
}

/* ---------- Запуск ---------- */

function cacheDom() {
  dom.canvas = document.getElementById('game-canvas');
  dom.holder = document.getElementById('canvas-holder');
  dom.levelValue = document.getElementById('level-value');
  dom.hearts = document.getElementById('hearts');
  dom.btnSound = document.getElementById('btn-sound');
  dom.btnRestart = document.getElementById('btn-restart');
  dom.btnPause = document.getElementById('btn-pause');
  dom.zoomSlider = document.getElementById('zoom-slider');
  dom.zoomLabel = document.getElementById('zoom-label');
  dom.pauseOverlay = document.getElementById('pause-overlay');
  dom.btnResume = document.getElementById('btn-resume');
  dom.pauseLevels = document.getElementById('pause-levels');
  dom.levelButtons = [];
  dom.bottomPanel = document.getElementById('bottom-panel');
  dom.boosters = Array.from(document.querySelectorAll('.booster'));
}

async function boot() {
  cacheDom();
  buildLevelGrid();

  ensureBoosterBadges();
  renderBoosters();

  setMuted(readSoundPreference());
  setHearts(MAX_HEARTS);
  setZoom(dom.zoomSlider ? dom.zoomSlider.value : DEFAULT_ZOOM);
  setPaused(false);

  bindEvents();
  sizeCanvas();

  const level = await loadProgress();
  setLevel(level);
  saveProgress(state.level);

  // игровое поле: уровни из js/levels.js, отрисовка и логика — js/game.js
  game = createGame({
    canvas: dom.canvas,
    holder: dom.holder,
    level: state.level,
    muted: state.muted,
  });
  sizeCanvas();
  if (game) game.setZoom(state.zoom);
  // если бустер выбрали до создания поля — синхронизируем режим
  if (state.boosterMode) emit('game:boostermode', { mode: state.boosterMode });

  state.vkReady = await initVK();
  emit('game:ready', { vkReady: state.vkReady, level: state.level });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}

