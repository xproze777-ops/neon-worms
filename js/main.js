/**
 * js/main.js — каркас страницы: связка UI, VK Bridge и игрового поля.
 * Игровая логика и отрисовка живут в js/game.js.
 */

import {
  initVK,
  loadProgress,
  saveProgress,
  loadMaxUnlockedLevel,
  saveMaxUnlockedLevel,
  showLeaderBoard,
  loadDailyDate,
  saveDailyDate,
  loadBestTimes,
  saveBestTime,
  showRewardedAd,
  loadBoosters,
  loadBoostersRemote,
  saveBoosters,
  saveSoundPreference,
  showInterstitialAd,
  getRivalNames,
} from './vk.js';
import { TOTAL_LEVELS, dateSeedFor } from './levels.js';
import { createGame } from './game.js';
import {
  SKINS,
  initSkins,
  syncSkinsFromCloud,
  getSkinProgress,
  setActiveSkin,
  watchAdForSkin,
  drawSkinPreview,
} from './skins.js';
import { t, getLang, getMonths } from './i18n.js';

const SOUND_KEY = 'gusw_sound';
const MAX_HEARTS = 3;
const DEFAULT_ZOOM = 1;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4.5;
const MAX_BOOSTER_CHARGES = 2;          // максимум зарядов каждого бустера
const BOOSTER_REGEN_INTERVAL = 10 * 60 * 1000; // +1 заряд за 10 минут (600 000 мс)
const BOOSTER_TYPES = ['hint', 'net', 'flip'];
// ключи локализации подсказок и названий бустеров
const BOOSTER_PROMPTS = { net: 'booster.prompt.net', flip: 'booster.prompt.flip' };
const BOOSTER_NAME_KEYS = { hint: 'booster.hint', net: 'booster.net', flip: 'booster.flip' };

/** Название бустера на текущем языке. */
function boosterName(type) {
  return t(BOOSTER_NAME_KEYS[type] || 'booster.hint');
}

// неоновые цвета искр фейерверка на экране победы
const FIREWORK_COLORS = ['#ff4d6d', '#ffd166', '#45e0ff', '#a06bff', '#7cff8a', '#ff8ae2', '#ffffff'];

// ники «соперников» в мини-топе лучшего времени (по языку) — см. getRivalNames() в js/vk.js

const state = {
  level: 1,                              // текущий запущенный уровень
  maxUnlockedLevel: 1,                   // максимальный открытый уровень (при победах только растёт)
  hearts: MAX_HEARTS,
  muted: false,
  paused: false,
  zoom: DEFAULT_ZOOM,
  vkReady: false,
  boosters: { hint: MAX_BOOSTER_CHARGES, net: MAX_BOOSTER_CHARGES, flip: MAX_BOOSTER_CHARGES },
  boosterRegen: { hint: null, net: null, flip: null }, // старт восстановления (мс)
  boosterRegenTimerId: 0,                // интервал секундной проверки восстановления
  boosterAdBusyType: null,               // бустер, для которого сейчас идёт реклама
  boostersFromSave: false,               // заряды загружены из сохранения (иначе облако важнее)
  boosterMode: null,                     // null | 'net' | 'flip'
  shopOpen: false,
  shopPrevPaused: false,                 // была ли пауза до открытия магазина
  shopBusySkinId: null,                  // скин, для которого сейчас показывается реклама
  mode: 'normal',                        // 'normal' | 'daily' | 'practice'
  dailyOpen: false,                      // открыто ли окно «Испытание дня»
  dailyPrevPaused: false,                // была ли пауза до открытия окна испытания
  dailySeed: 0,                          // YYYYMMDD сегодняшнего испытания
  lastDailyDone: 0,                      // дата последней полученной награды (YYYYMMDD)
  dailyTimerId: 0,                       // интервал обратного отсчёта
  adContinueBusy: false,                 // реклама «Продолжить за рекламу» уже показывается
  bestTimes: {},                         // личные рекорды времени по уровням { "1": 12.3 }
};

const dom = {};
let game = null;
let toastTimer = 0;
let winToastTimer = 0;
let leaderboardBusy = false;
let interstitialBusy = false;
let skinsPreviewRaf = 0;
let skinsPreviewLast = 0;
let skinsNoteTimer = 0;
let skinCards = [];

/* Фейерверк на экране победы: рисуем на отдельном canvas поверх затемнения. */
const fireworks = {
  canvas: null,
  ctx: null,
  w: 0,
  h: 0,
  dpr: 1,
  raf: 0,
  lastTs: 0,
  active: false,
  spawn: 0,
  particles: [],
};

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
  renderLevelBadges();
  renderLevelGrid();
}

/** Режим интерфейса: 'normal' — обычные уровни, 'daily'/'practice' — испытания. */
function setLevelMode(mode) {
  const next = mode === 'daily' || mode === 'practice' ? mode : 'normal';
  state.mode = next;
  renderLevelBadges();
}

/**
 * Бейдж в верхней панели: «Уровень X» или бейдж испытания
 * («УРОВЕНЬ ДНЯ» / «ТРЕНИРОВКА»). Босс-бейдж показываем только на обычных.
 */
function renderLevelBadges() {
  const special = state.mode !== 'normal';
  // «БОСС»-уровни: каждый 10-й (10, 20, … 200 и дальше) — золотой бейдж над номером
  const boss = !special && state.level % 10 === 0;

  if (dom.levelBadge) {
    dom.levelBadge.hidden = special;
    dom.levelBadge.classList.toggle('is-boss', boss);
  }
  if (dom.bossBadge) dom.bossBadge.hidden = !boss;
  if (dom.modeBadge) {
    dom.modeBadge.hidden = !special;
    if (special) {
      dom.modeBadge.textContent = t(state.mode === 'practice' ? 'mode.practice' : 'mode.daily');
    }
    dom.modeBadge.classList.toggle('is-practice', state.mode === 'practice');
  }
}

function setHearts(count) {
  const n = Math.max(0, Math.min(MAX_HEARTS, Math.floor(Number(count))));
  state.hearts = n;
  if (dom.hearts) {
    const hearts = dom.hearts.querySelectorAll('.heart');
    hearts.forEach((heart, index) => {
      heart.classList.toggle('is-lost', index >= n);
    });
    dom.hearts.setAttribute('aria-label', t('hearts.aria', { n, max: MAX_HEARTS }));
  }
}

function setMuted(muted) {
  state.muted = !!muted;
  if (dom.btnSound) {
    dom.btnSound.setAttribute('aria-pressed', state.muted ? 'false' : 'true');
    dom.btnSound.setAttribute('aria-label', t(state.muted ? 'btn.soundOff' : 'btn.soundOn'));
  }
  // сохраняем настройку звука: localStorage + облако GamePush
  saveSoundPreference(state.muted).catch((error) => {
    console.warn('[main] не удалось сохранить настройку звука:', error);
  });
  emit('game:sound', { muted: state.muted });
}

function setPaused(paused) {
  state.paused = !!paused;
  if (dom.btnPause) {
    dom.btnPause.setAttribute('aria-pressed', state.paused ? 'true' : 'false');
    dom.btnPause.setAttribute('aria-label', t(state.paused ? 'btn.resume' : 'btn.pause'));
  }
  if (dom.pauseOverlay) dom.pauseOverlay.hidden = !state.paused;
  if (state.paused && state.boosterMode) setBoosterMode(null);
  // при открытии паузы показываем кнопку текущего уровня, даже если список прокручен
  if (state.paused && dom.pauseLevels) {
    const active = dom.pauseLevels.querySelector('.pause-level-btn.is-active');
    if (active && typeof active.scrollIntoView === 'function') {
      active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }
  emit('game:pause', { paused: state.paused });
}

/**
 * Синхронизирует интерфейс масштаба (подпись, ползунок) без отправки события
 * обратно в игру — используется, когда масштаб меняет само поле (колесо/щипок).
 */
function syncZoomUi(value) {
  state.zoom = clampZoom(value);
  if (dom.canvas) dom.canvas.dataset.zoom = String(state.zoom);
  if (dom.zoomLabel) dom.zoomLabel.textContent = formatZoom(state.zoom);
  if (dom.zoomSlider && Number(dom.zoomSlider.value) !== state.zoom) {
    dom.zoomSlider.value = String(state.zoom);
  }
}

function setZoom(value) {
  syncZoomUi(value);
  emit('game:zoomchange', { zoom: state.zoom });
}

/* ---------- Бустеры ---------- */

function boosterButton(type) {
  if (!dom.boosters) return null;
  return dom.boosters.find((button) => button.dataset.booster === type) || null;
}

/** Создаёт на кнопке бейдж зарядов, таймер и метку пополнения за рекламу. */
function ensureBoosterMeta() {
  BOOSTER_TYPES.forEach((type) => {
    const button = boosterButton(type);
    if (!button) return;

    if (!button.querySelector('.booster__badge')) {
      const badge = document.createElement('span');
      badge.className = 'booster__badge';
      badge.setAttribute('aria-hidden', 'true');
      button.appendChild(badge);
    }

    if (!button.querySelector('.booster__status')) {
      const status = document.createElement('span');
      status.className = 'booster__status';
      status.hidden = true;

      const timer = document.createElement('span');
      timer.className = 'booster__timer';
      timer.setAttribute('aria-hidden', 'true');

      const regen = document.createElement('span');
      regen.className = 'booster__regen';

      status.appendChild(timer);
      status.appendChild(regen);
      button.appendChild(status);
    }
  });
}

/** Заряды бустера в допустимых пределах 0..2. */
function boosterCharges(type) {
  const n = Math.floor(Number(state.boosters[type]) || 0);
  return Math.max(0, Math.min(MAX_BOOSTER_CHARGES, n));
}

/** Обратный отсчёт в формате ММ:СС. */
function formatBoosterTimer(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/** Сколько осталось до бесплатного +1 заряда (0 — таймер не запущен). */
function boosterRegenRemaining(type, now = Date.now()) {
  const start = Number(state.boosterRegen[type]);
  if (!Number.isFinite(start) || start <= 0) return 0;
  return Math.max(0, start + BOOSTER_REGEN_INTERVAL - now);
}

/**
 * Запускает таймер восстановления, если зарядов меньше максимума.
 * @returns {boolean} изменился ли regenStartTime
 */
function ensureBoosterRegenStarted(type, now = Date.now()) {
  if (BOOSTER_TYPES.indexOf(type) < 0) return false;
  if (boosterCharges(type) >= MAX_BOOSTER_CHARGES) {
    if (state.boosterRegen[type]) {
      state.boosterRegen[type] = null;
      return true;
    }
    return false;
  }
  if (!state.boosterRegen[type]) {
    state.boosterRegen[type] = now;
    return true;
  }
  return false;
}

/**
 * Восстановление по таймеру: +1 заряд за каждые 10 минут, максимум 2.
 * Учитывает офлайн-возврат — засчитывает все полные 10-минутные интервалы.
 * @returns {{ changed: boolean, gained: string[] }}
 */
function applyBoosterRegen(now = Date.now()) {
  let changed = false;
  const gained = [];

  BOOSTER_TYPES.forEach((type) => {
    const charges = boosterCharges(type);
    if (charges >= MAX_BOOSTER_CHARGES) {
      state.boosters[type] = MAX_BOOSTER_CHARGES;
      if (state.boosterRegen[type]) {
        state.boosterRegen[type] = null;
        changed = true;
      }
      return;
    }

    if (!state.boosterRegen[type]) {
      state.boosterRegen[type] = now;
      changed = true;
      return;
    }

    const start = Number(state.boosterRegen[type]);
    const elapsed = now - start;
    if (!Number.isFinite(elapsed) || elapsed < BOOSTER_REGEN_INTERVAL) return;

    const steps = Math.floor(elapsed / BOOSTER_REGEN_INTERVAL);
    const next = Math.min(MAX_BOOSTER_CHARGES, charges + steps);
    if (next > charges) {
      state.boosters[type] = next;
      gained.push(type);
      changed = true;
    }
    if (next >= MAX_BOOSTER_CHARGES) {
      state.boosterRegen[type] = null;
    } else {
      state.boosterRegen[type] = start + steps * BOOSTER_REGEN_INTERVAL;
    }
  });

  return { changed, gained };
}

/** Перерисовывает одну кнопку бустера: бейдж, таймер и метку «+🎬». */
function renderBooster(type) {
  const button = boosterButton(type);
  if (!button) return;

  const charges = boosterCharges(type);
  const maxed = charges >= MAX_BOOSTER_CHARGES;
  const timerText = formatBoosterTimer(boosterRegenRemaining(type));

  const badge = button.querySelector('.booster__badge');
  if (badge) badge.textContent = String(charges);

  const status = button.querySelector('.booster__status');
  const timerNode = button.querySelector('.booster__timer');
  const regenNode = button.querySelector('.booster__regen');

  // строка статуса занимает место всегда — высота панели не «прыгает»
  if (status) status.hidden = false;
  if (timerNode) timerNode.textContent = maxed ? '' : timerText;
  if (regenNode) {
    regenNode.hidden = maxed;
    // при 0 зарядов метка яркая и обещает сразу максимум
    regenNode.textContent = charges <= 0 ? `+${MAX_BOOSTER_CHARGES} 🎬` : '+1 🎬';
  }

  const name = boosterName(type);
  const active = state.boosterMode === type;
  const empty = charges <= 0;

  button.classList.toggle('is-empty', empty);
  button.classList.toggle('is-low', !maxed && !empty);
  button.classList.toggle('is-active', active);
  button.classList.toggle('is-loading', state.boosterAdBusyType === type);
  button.setAttribute('aria-pressed', active ? 'true' : 'false');
  button.setAttribute('aria-disabled', 'false');

  if (maxed) {
    button.setAttribute('aria-label', t('booster.ariaMax', { name, charges }));
  } else if (empty) {
    button.setAttribute('aria-label', t('booster.ariaEmpty', { name, time: timerText }));
  } else {
    button.setAttribute('aria-label', t('booster.ariaNext', {
      name, charges, time: timerText, max: MAX_BOOSTER_CHARGES,
    }));
  }
}

function renderBoosters() {
  BOOSTER_TYPES.forEach(renderBooster);
}

/** Сохраняет заряды и таймеры бустеров (localStorage + VK Storage). */
function saveBoosterProgress() {
  state.boostersFromSave = true;   // локальное сохранение теперь есть
  const payload = {};
  BOOSTER_TYPES.forEach((type) => {
    payload[type] = {
      charges: boosterCharges(type),
      regenStartTime: state.boosterRegen[type] || null,
    };
  });
  saveBoosters(payload).catch((error) => {
    console.warn('[main] не удалось сохранить заряды бустеров:', error);
  });
}

/** Применяет загруженное сохранение зарядов бустеров. */
function applySavedBoosters(saved) {
  if (!saved) return false;
  let applied = false;
  BOOSTER_TYPES.forEach((type) => {
    const entry = saved[type];
    if (!entry) return;
    const charges = Math.floor(Number(entry.charges));
    if (!Number.isFinite(charges)) return;
    state.boosters[type] = Math.max(0, Math.min(MAX_BOOSTER_CHARGES, charges));
    state.boosterRegen[type] = entry.regenStartTime ? Number(entry.regenStartTime) : null;
    applied = true;
  });
  return applied;
}

/** Секундная проверка: начисляет заряды и обновляет таймеры на кнопках. */
function boosterTick() {
  const { changed, gained } = applyBoosterRegen();
  if (changed) saveBoosterProgress();
  renderBoosters();
  if (gained.length > 0 && !state.paused) {
    const names = gained.map(boosterName).join(', ');
    showBoosterToast(t('toast.boosterRestored', { names }), 2200);
  }
}

function stopBoosterRegenTimer() {
  if (state.boosterRegenTimerId) {
    window.clearInterval(state.boosterRegenTimerId);
    state.boosterRegenTimerId = 0;
  }
}

function startBoosterRegenTimer() {
  stopBoosterRegenTimer();
  state.boosterRegenTimerId = window.setInterval(boosterTick, 1000);
}

/** Подтягивает заряды из облака и объединяет их с локальными. */
async function syncBoostersFromCloud() {
  if (!state.vkReady) return;
  let remote = null;
  try {
    remote = await loadBoostersRemote();
  } catch (error) {
    console.warn('[main] не удалось загрузить заряды бустеров из облака:', error);
    return;
  }
  if (!remote) return;

  // локального сохранения нет (новое устройство) — облако главнее
  const trustRemote = !state.boostersFromSave;
  let merged = false;
  BOOSTER_TYPES.forEach((type) => {
    const entry = remote[type];
    if (!entry) return;
    const localCharges = boosterCharges(type);
    if (trustRemote) {
      state.boosters[type] = entry.charges;
      state.boosterRegen[type] = entry.charges >= MAX_BOOSTER_CHARGES
        ? null
        : (entry.regenStartTime || null);
      merged = true;
      return;
    }
    if (entry.charges > localCharges) {
      // на другом устройстве зарядов больше — берём их
      state.boosters[type] = entry.charges;
      state.boosterRegen[type] = entry.charges >= MAX_BOOSTER_CHARGES
        ? null
        : (entry.regenStartTime || null);
      merged = true;
    } else if (entry.charges === localCharges && entry.regenStartTime && localCharges < MAX_BOOSTER_CHARGES) {
      // зарядов поровну — берём более ранний старт восстановления
      const localStart = Number(state.boosterRegen[type]) || 0;
      if (!localStart || entry.regenStartTime < localStart) {
        state.boosterRegen[type] = Number(entry.regenStartTime);
        merged = true;
      }
    }
  });

  if (!merged) return;
  state.boostersFromSave = true;
  applyBoosterRegen();
  renderBoosters();
  saveBoosterProgress();
}

/**
 * Interstitial-реклама после победы (GamePush → gp.ads.showFullscreen).
 * На «Уровне дня» и тренировке не показывается, чтобы не отвлекать от награды.
 * Вне GamePush (обычный браузер) функция просто ничего не делает.
 */
async function showWinInterstitial(detail) {
  if (interstitialBusy) return;
  const mode = detail && detail.mode;
  if (mode === 'daily' || mode === 'practice') return;

  interstitialBusy = true;
  try {
    await showInterstitialAd();
  } catch (error) {
    console.warn('[main] не удалось показать межстраничную рекламу:', error);
  } finally {
    interstitialBusy = false;
  }
  // на время рекламы платформа ставит игру на паузу — возвращаем экран победы
  if (state.paused && dom.winOverlay && dom.winOverlay.classList.contains('is-open')) {
    setPaused(false);
  }
}

/**
 * Догружает облачный прогресс, если GamePush подключился позже старта игры
 * (событие vk:ready из js/vk.js). Текущий уровень игрока не меняем.
 */
async function syncCloudProgress() {
  try {
    const savedMax = await loadMaxUnlockedLevel();
    if (savedMax > state.maxUnlockedLevel) {
      state.maxUnlockedLevel = savedMax;
      renderLevelGrid();
    }
  } catch (error) {
    console.warn('[main] не удалось обновить максимум уровней из облака:', error);
  }

  try {
    state.lastDailyDone = await loadDailyDate();
  } catch (error) {
    console.warn('[main] не удалось обновить дату «Уровня дня»:', error);
  }
  if (dom.btnDaily) {
    dom.btnDaily.classList.toggle('is-ready', Number(state.lastDailyDone) !== todaySeed());
  }

  try {
    state.bestTimes = await loadBestTimes();
  } catch (error) {
    console.warn('[main] не удалось обновить рекорды времени:', error);
  }

  // заряды бустеров и скины: объединяем локальное сохранение с облаком
  void syncBoostersFromCloud();
  void syncSkinsFromCloud();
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
  showBoosterToast(next ? t(BOOSTER_PROMPTS[next]) : '');
  emit('game:boostermode', { mode: next });
}

/**
 * Клик по бустеру.
 * • 0 зарядов или нажатие на метку «+🎬» — Rewarded-реклама и полное пополнение;
 * • иначе — обычное применение бустера.
 */
function handleBoosterClick(type, event) {
  if (!type || BOOSTER_TYPES.indexOf(type) < 0) return;

  const target = event && event.target;
  const regenHit = target && typeof target.closest === 'function' && target.closest('.booster__regen');

  if (boosterCharges(type) <= 0 || regenHit) {
    void handleBoosterAdRefill(type);
    return;
  }

  if (state.paused) return;

  if (type === 'hint') {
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

  setBoosterMode(type);
}

/**
 * Пополнение бустера за Rewarded-рекламу: восстанавливает до максимума (2),
 * сбрасывает таймер восстановления и сохраняет прогресс.
 */
async function handleBoosterAdRefill(type) {
  if (!type || state.boosterAdBusyType) return;

  const wasPaused = state.paused;
  state.boosterAdBusyType = type;
  renderBooster(type);

  let result = null;
  try {
    result = await showRewardedAd();
  } catch (error) {
    console.warn('[main] не удалось показать рекламу за бустер:', error);
    result = null;
  } finally {
    state.boosterAdBusyType = null;
  }

  // VK сворачивает приложение на время рекламы и ставит игру на паузу
  if (state.paused && !wasPaused) setPaused(false);

  if (!(result && result.ok)) {
    renderBooster(type);
    showBoosterToast(t('toast.adUnavailable'), 2800);
    return;
  }

  state.boosters[type] = MAX_BOOSTER_CHARGES;
  state.boosterRegen[type] = null;
  saveBoosterProgress();
  renderBoosters();
  showBoosterToast(t('toast.boosterRefilled', { name: boosterName(type), max: MAX_BOOSTER_CHARGES }), 2400);
}

/** Игра сообщает, что бустер реально применён (ok) или не сработал. */
function onBoosterUsed(event) {
  const detail = event.detail || {};
  const type = detail.type;
  if (BOOSTER_TYPES.indexOf(type) < 0) return;

  if (!detail.ok) {
    if (type === 'hint' && detail.reason !== 'inactive') {
      showBoosterToast(t('toast.nobodyCanMove'), 1800);
    } else if (type === 'flip' && detail.reason === 'frozen') {
      // «Разворот» на скованную льдом змейку не действует — заряд не тратится
      showBoosterToast(t('toast.frozen'), 1800);
    } else if (type === 'flip' && detail.reason === 'asleep') {
      // «Разворот» на спящую змейку не действует — заряд не тратится
      showBoosterToast(t('toast.asleep'), 1800);
    } else if (type === 'flip' && detail.reason === 'locked') {
      // «Разворот» на запертую змейку не действует — заряд не тратится
      showBoosterToast(t('toast.locked'), 1900);
    }
    return;
  }

  state.boosters[type] = Math.max(0, boosterCharges(type) - 1);
  ensureBoosterRegenStarted(type);  // с этого момента тикает восстановление
  state.boosterMode = null;      // режим выбора закрывается после применения
  hideBoosterToast();
  saveBoosterProgress();
  renderBoosters();
}

/* ---------- Экран победы: фейерверки ---------- */

function sizeFireworks() {
  const canvas = dom.fireworksCanvas;
  const host = dom.winOverlay;
  if (!canvas || !host) return false;

  const rect = host.getBoundingClientRect();
  const w = Math.max(1, Math.floor(rect.width));
  const h = Math.max(1, Math.floor(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  if (fireworks.w === w && fireworks.h === h && fireworks.dpr === dpr && fireworks.ctx) return true;

  fireworks.canvas = canvas;
  fireworks.w = w;
  fireworks.h = h;
  fireworks.dpr = dpr;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  fireworks.ctx = canvas.getContext('2d');
  if (fireworks.ctx) fireworks.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return true;
}

/** Одна вспышка: центральный блик и разлетающиеся искры разного цвета. */
function spawnBurst() {
  const w = fireworks.w;
  const h = fireworks.h;
  if (!w || !h) return;

  const x = w * (0.14 + Math.random() * 0.72);
  const y = h * (0.1 + Math.random() * 0.46);
  const base = FIREWORK_COLORS[(Math.random() * FIREWORK_COLORS.length) | 0];
  const accent = FIREWORK_COLORS[(Math.random() * FIREWORK_COLORS.length) | 0];
  const scale = Math.min(w, h);
  const count = 26 + Math.floor(Math.random() * 14);
  const power = scale * (0.32 + Math.random() * 0.3);

  fireworks.particles.push({
    x,
    y,
    px: x,
    py: y,
    vx: 0,
    vy: 0,
    life: 0,
    maxLife: 0.28,
    size: scale * 0.12,
    color: '#ffffff',
    flash: true,
  });

  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + Math.random() * 0.3;
    const speed = power * (0.55 + Math.random() * 0.6);
    fireworks.particles.push({
      x,
      y,
      px: x,
      py: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 0,
      maxLife: 0.75 + Math.random() * 0.75,
      size: 1.4 + Math.random() * 1.9,
      color: Math.random() < 0.3 ? accent : base,
      flash: false,
    });
  }
}

function stepFireworks(dt) {
  const parts = fireworks.particles;
  fireworks.spawn -= dt;
  if (fireworks.spawn <= 0 && parts.length < 900) {
    fireworks.spawn = 0.32 + Math.random() * 0.34;
    spawnBurst();
    if (Math.random() < 0.35) spawnBurst();   // иногда двойной залп
  }

  const gravity = 60;
  const drag = Math.pow(0.62, dt);
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const p = parts[i];
    p.px = p.x;
    p.py = p.y;
    p.life += dt;
    if (p.life >= p.maxLife) {
      parts[i] = parts[parts.length - 1];
      parts.pop();
      continue;
    }
    if (p.flash) continue;
    p.vy += gravity * dt;
    p.vx *= drag;
    p.vy *= drag;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }
}

function drawFireworks() {
  const ctx = fireworks.ctx;
  if (!ctx) return;
  const w = fireworks.w;
  const h = fireworks.h;

  // след от искр: прошлый кадр стирается частично
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
  ctx.fillRect(0, 0, w, h);

  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  const parts = fireworks.particles;
  for (let i = 0; i < parts.length; i += 1) {
    const p = parts[i];
    const k = Math.max(0, Math.min(1, 1 - p.life / p.maxLife));
    if (p.flash) {
      const r = p.size * (0.6 + k * 0.9);
      const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      grad.addColorStop(0, `rgba(255, 255, 255, ${0.9 * k})`);
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.globalAlpha = 1;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.globalAlpha = k;
    ctx.strokeStyle = p.color;
    ctx.lineWidth = p.size * (0.5 + k * 0.6);
    ctx.beginPath();
    ctx.moveTo(p.px, p.py);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

function fireworksFrame(ts) {
  if (!fireworks.active) return;
  const dt = fireworks.lastTs ? Math.min(0.05, (ts - fireworks.lastTs) / 1000) : 0.016;
  fireworks.lastTs = ts;
  stepFireworks(dt);
  drawFireworks();
  fireworks.raf = window.requestAnimationFrame(fireworksFrame);
}

function startFireworks() {
  if (!dom.fireworksCanvas || !dom.winOverlay) return;
  if (fireworks.active) {
    fireworks.spawn = 0;
    return;
  }
  if (!sizeFireworks()) return;

  fireworks.active = true;
  fireworks.lastTs = 0;
  fireworks.spawn = 0;
  fireworks.particles.length = 0;
  // приветственный залп сразу
  spawnBurst();
  spawnBurst();
  spawnBurst();
  fireworks.raf = window.requestAnimationFrame(fireworksFrame);
}

function stopFireworks() {
  fireworks.active = false;
  if (fireworks.raf) window.cancelAnimationFrame(fireworks.raf);
  fireworks.raf = 0;
  fireworks.particles.length = 0;
  if (fireworks.ctx) {
    fireworks.ctx.globalCompositeOperation = 'source-over';
    fireworks.ctx.clearRect(0, 0, fireworks.w, fireworks.h);
  }
}

/* ---------- Экран победы: показ, скрытие и уведомление ---------- */

function hideWinToast() {
  if (winToastTimer) {
    clearTimeout(winToastTimer);
    winToastTimer = 0;
  }
  if (!dom.winToast) return;
  dom.winToast.classList.remove('is-open');
  dom.winToast.textContent = '';
  dom.winToast.hidden = true;
}

function showWinToast(text, ms) {
  const toast = dom.winToast;
  if (!toast || !text) return;
  toast.textContent = text;
  toast.hidden = false;
  void toast.offsetWidth;   // перезапуск CSS-перехода
  toast.classList.add('is-open');

  if (winToastTimer) clearTimeout(winToastTimer);
  winToastTimer = window.setTimeout(() => {
    winToastTimer = 0;
    hideWinToast();
  }, ms || 3200);
}

/** Время на экране победы: ММ:СС.Д (часы появляются только при необходимости). */
function formatWinTime(seconds) {
  const totalTenths = Math.max(0, Math.round((Number(seconds) || 0) * 10));
  const tenths = totalTenths % 10;
  const totalSeconds = Math.floor(totalTenths / 10);
  const sec = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const min = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);
  if (hours > 0) {
    return `${hours}:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${tenths}`;
  }
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${tenths}`;
}

/** Быстрый детерминированный хеш строки — seed для «соперников». */
function hashSeed(text) {
  let hash = 2166136261;
  const source = String(text);
  for (let i = 0; i < source.length; i += 1) {
    hash ^= source.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Детерминированный генератор чисел 0..1 (mulberry32). */
function seededRandom(seed) {
  let value = seed >>> 0;
  return function random() {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Мини-топ лучшего времени: три «соперника» + игрок.
 * Время соперников зависит от числа змеек на уровне, поэтому для одного
 * и того же уровня оно всегда одинаковое. Показываем тройку лидеров,
 * а если игрок в неё не попал — его строку добавляем четвёртой.
 */
function buildWinTop(detail, playerTime) {
  const level = Math.max(1, Math.floor(Number(detail && detail.level)) || 1);
  const worms = Math.max(3, Math.floor(Number(detail && detail.wormCount)) || 20);
  const mode = detail && detail.mode ? String(detail.mode) : 'normal';
  const random = seededRandom(hashSeed(`${mode}:${level}:${worms}`));

  const names = getRivalNames();
  const rivals = [];
  const factors = [0.78, 0.98, 1.22];

  for (let i = 0; i < factors.length; i += 1) {
    const nameIndex = Math.floor(random() * names.length);
    const name = names.splice(nameIndex, 1)[0] || t('win.playerFallback', { n: i + 2 });
    const jitter = 0.94 + random() * 0.12;
    let time = Math.max(3, Math.round(worms * 1.35 * factors[i] * jitter * 10) / 10);
    // одинаковое время у двух строк выглядит как ошибка — разводим на 0.4 с
    for (let k = 0; k < rivals.length; k += 1) {
      if (Math.abs(rivals[k].time - time) < 0.3) {
        time = Math.round((time + 0.4) * 10) / 10;
      }
    }
    rivals.push({ name, time, me: false });
  }

  const entries = rivals.concat([{ name: t('win.you'), time: Math.max(0, playerTime), me: true }]);
  entries.sort((a, b) => a.time - b.time);
  entries.forEach((entry, index) => {
    entry.rank = index + 1;
  });

  const top = entries.slice(0, 3);
  // если игрок не попал в тройку — добавляем его строку последней, без «дыры» в нумерации
  if (!top.some((entry) => entry.me)) {
    const me = entries.find((entry) => entry.me);
    if (me) top.push(me);
  }
  return top;
}

/** Заполняет панель результата: название уровня, время, рекорд и топ-3. */
/** Последние данные экрана победы — чтобы перерисовать его при смене языка. */
let lastWinDetail = null;

function renderWinStats(detail) {
  const info = detail || {};
  const time = Math.max(0, Number(info.time) || 0);
  const mode = info.mode === 'daily' || info.mode === 'practice' ? info.mode : 'normal';
  const level = Math.max(1, Math.floor(Number(info.level)) || state.level || 1);

  if (dom.winLevelTitle) {
    dom.winLevelTitle.textContent = mode === 'daily'
      ? t('win.dailyTitle')
      : (mode === 'practice' ? t('win.practiceTitle') : t('win.levelTitle', { n: level }));
  }
  if (dom.winLevelShape) {
    // названия фигур уровней есть только на русском — в английском режиме строку скрываем
    const shape = mode === 'normal' && getLang() !== 'en' ? String(info.shapeName || '') : '';
    dom.winLevelShape.textContent = shape;
    dom.winLevelShape.hidden = !shape;
  }
  if (dom.winTimeValue) dom.winTimeValue.textContent = formatWinTime(time);

  // личный рекорд храним только для обычных уровней кампании
  const key = String(level);
  const previousBest = mode === 'normal' ? Number(state.bestTimes[key]) || 0 : 0;
  const isRecord = mode === 'normal' && time > 0
    && (!previousBest || time < previousBest - 0.05);

  if (isRecord) {
    state.bestTimes[key] = Math.round(time * 10) / 10;
    saveBestTime(level, time).catch((error) => {
      console.warn('[main] не удалось сохранить рекорд времени:', error);
    });
  }
  if (dom.winRecordBadge) dom.winRecordBadge.hidden = !isRecord;

  const top = buildWinTop(info, time);
  if (dom.winTopList) {
    dom.winTopList.textContent = '';
    top.forEach((entry, index) => {
      const row = document.createElement('li');
      row.className = 'win-top__row' + (entry.me ? ' is-me' : '');

      const rank = document.createElement('span');
      rank.className = 'win-top__rank';
      rank.textContent = String(entry.rank || index + 1);

      const name = document.createElement('span');
      name.className = 'win-top__name';
      name.textContent = entry.me ? t('win.you') : entry.name;

      const value = document.createElement('span');
      value.className = 'win-top__time';
      value.textContent = formatWinTime(entry.time);

      row.appendChild(rank);
      row.appendChild(name);
      row.appendChild(value);
      dom.winTopList.appendChild(row);
    });
  }
}

function showWinScreen(detail) {
  const overlay = dom.winOverlay;
  if (!overlay) return;

  lastWinDetail = detail || {};

  hideWinToast();
  if (dom.winBossLabel) dom.winBossLabel.hidden = !(detail && detail.boss);
  renderWinStats(detail);

  // «Тренировка»: главная кнопка запускает ещё один случайный уровень,
  // рядом появляется второстепенный возврат к обычному уровню
  const practice = !!(detail && detail.mode === 'practice');
  if (dom.btnWinContinue) dom.btnWinContinue.textContent = practice ? t('btn.practiceAgain') : t('btn.continue');
  if (dom.btnWinBack) dom.btnWinBack.hidden = !practice;

  // 200-й уровень: кампания пройдена, дальше начинается бесконечный режим
  if (detail && detail.finished) {
    showWinToast(t('toast.campaignDone'), 4200);
  }

  overlay.hidden = false;
  void overlay.offsetWidth;   // плавное появление
  overlay.classList.add('is-open');

  startFireworks();
}

function hideWinScreen() {
  const overlay = dom.winOverlay;
  if (!overlay) return;
  overlay.classList.remove('is-open');
  overlay.hidden = true;
  hideWinToast();
  stopFireworks();
}

/**
 * «Продолжить за рекламу» на окне поражения: показывает Rewarded-рекламу
 * (js/vk.js → showRewardedAd, вне ВК — безопасный тестовый просмотр) и
 * сообщает игре результат. При успехе js/game.js восстановит все 3 сердца
 * и продолжит уровень с того же места.
 */
async function handleAdContinue() {
  if (state.adContinueBusy) return;
  state.adContinueBusy = true;
  let result = null;
  try {
    result = await showRewardedAd();
  } catch (error) {
    console.warn('[main] не удалось показать рекламу за продолжение:', error);
    result = null;
  } finally {
    state.adContinueBusy = false;
  }
  // VK сворачивает приложение на время рекламы и ставит игру на паузу —
  // после возврата снимаем паузу, иначе поле останется неподвижным
  if (state.paused) setPaused(false);
  const ok = !!(result && result.ok);
  // реклама не досмотрена/недоступна — окно поражения остаётся, можно повторить
  if (!ok) showBoosterToast(t('toast.adUnavailable'), 2800);
  emit('game:adcontinue-result', { ok });
}

/** «Таблица лидеров»: открываем через GamePush, вне платформы — подсказка. */
async function handleLeaderboardClick() {
  if (leaderboardBusy) return;
  const level = state.level;
  const hint = t('leaderboard.hint', { level });

  if (!state.vkReady) {
    showWinToast(hint, 3600);
    return;
  }

  leaderboardBusy = true;
  const ok = await showLeaderBoard(level);
  leaderboardBusy = false;

  // метод недоступен (SDK не загрузился и т.п.) — тоже показываем подсказку
  if (!ok) {
    showWinToast(hint, 3600);
  }
}

/* ---------- «Уровень дня»: окно испытания, награда и таймер ---------- */

/** Сегодняшний seed вида YYYYMMDD (например, 20261213). */
function todaySeed() {
  return dateSeedFor(new Date());
}

/** «13 декабря 2026» из seed YYYYMMDD. */
function formatDailyDate(seed) {
  const s = String(seed).padStart(8, '0');
  const year = Number(s.slice(0, 4));
  const month = Number(s.slice(4, 6));
  const day = Number(s.slice(6, 8));
  if (!year || !month || !day) return '';
  const months = getMonths();
  if (getLang() === 'ru') return `${day} ${months[month - 1] || ''} ${year}`.trim();
  return `${months[month - 1] || ''} ${day}, ${year}`.trim();
}

/** Сколько осталось до полуночи — «ЧЧ:ММ:СС». */
function dailyCountdown() {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  const total = Math.max(0, Math.floor((next.getTime() - now.getTime()) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((value) => String(value).padStart(2, '0')).join(':');
}

/** Перерисовывает окно «Испытание дня»: дата, статус награды, таймер. */
function refreshDailyPanel() {
  state.dailySeed = todaySeed();
  const done = Number(state.lastDailyDone) === state.dailySeed;

  if (dom.dailyDate) dom.dailyDate.textContent = formatDailyDate(state.dailySeed);
  if (dom.dailyStatus) dom.dailyStatus.classList.toggle('is-done', done);
  if (dom.dailyStatusText) {
    dom.dailyStatusText.textContent = t(done ? 'daily.statusDone' : 'daily.statusPending');
  }
  if (dom.dailyTimer) dom.dailyTimer.textContent = dailyCountdown();
  if (dom.btnDailyExit) dom.btnDailyExit.hidden = state.mode === 'normal';
  if (dom.btnDaily) dom.btnDaily.classList.toggle('is-ready', !done);
}

function stopDailyTimer() {
  if (state.dailyTimerId) {
    window.clearInterval(state.dailyTimerId);
    state.dailyTimerId = 0;
  }
}

function startDailyTimer() {
  stopDailyTimer();
  state.dailyTimerId = window.setInterval(refreshDailyPanel, 1000);
}

/** Открывает окно «Испытание дня» (игра встаёт на паузу). */
function openDailyPanel() {
  if (!dom.dailyOverlay || state.dailyOpen) return;
  state.dailyOpen = true;
  state.dailyPrevPaused = state.paused;
  setPaused(true);
  // карточку «Пауза» не показываем — её заменяет окно испытания
  if (dom.pauseOverlay) dom.pauseOverlay.hidden = true;
  refreshDailyPanel();

  dom.dailyOverlay.hidden = false;
  void dom.dailyOverlay.offsetWidth;   // плавное появление
  dom.dailyOverlay.classList.add('is-open');
  if (dom.btnDaily) dom.btnDaily.setAttribute('aria-expanded', 'true');
  startDailyTimer();
}

/** Закрывает окно испытания и снимает паузу, если её не было до открытия. */
function closeDailyPanel() {
  if (!dom.dailyOverlay || !state.dailyOpen) return;
  state.dailyOpen = false;
  dom.dailyOverlay.classList.remove('is-open');
  dom.dailyOverlay.hidden = true;
  if (dom.btnDaily) dom.btnDaily.setAttribute('aria-expanded', 'false');
  stopDailyTimer();
  if (!state.dailyPrevPaused) {
    setPaused(false);
  } else if (dom.pauseOverlay) {
    dom.pauseOverlay.hidden = false;   // пауза была до открытия окна — возвращаем
  }
  state.dailyPrevPaused = false;
}

/** Запуск «Уровня дня» на сегодняшнюю дату. */
function startDailyGame() {
  closeDailyPanel();
  hideWinScreen();
  if (state.boosterMode) setBoosterMode(null);
  setHearts(MAX_HEARTS);
  setPaused(false);
  state.dailySeed = todaySeed();
  setLevelMode('daily');

  if (game) game.startDaily(state.dailySeed);
  else emit('game:restart', { level: state.level });
}

/** Запуск «Тренировки» — новый случайный сложный уровень без награды. */
function startPracticeGame() {
  closeDailyPanel();
  hideWinScreen();
  if (state.boosterMode) setBoosterMode(null);
  setHearts(MAX_HEARTS);
  setPaused(false);
  setLevelMode('practice');

  if (game) game.startPractice();
  else emit('game:restart', { level: state.level });
}

/** «Вернуться к обычным уровням» из испытания. */
function backToNormalLevels() {
  closeDailyPanel();
  hideWinScreen();
  if (state.boosterMode) setBoosterMode(null);
  setHearts(MAX_HEARTS);
  setPaused(false);
  setLevelMode('normal');

  if (game) game.setLevel(state.level);
  else emit('game:restart', { level: state.level });
}

/**
 * Награда за «Уровень дня»: +1 заряд случайного бустера.
 * Повторно за тот же день не выдаётся (lastDailyDone = YYYYMMDD).
 */
function claimDailyReward() {
  const seed = todaySeed();
  state.dailySeed = seed;

  if (Number(state.lastDailyDone) === seed) {
    return { ok: false, text: t('toast.dailyAlreadyDone') };
  }

  const type = BOOSTER_TYPES[Math.floor(Math.random() * BOOSTER_TYPES.length)];
  state.boosters[type] = Math.min(MAX_BOOSTER_CHARGES, boosterCharges(type) + 1);
  ensureBoosterRegenStarted(type);   // на максимуме таймер сбрасывается сам
  saveBoosterProgress();
  renderBoosters();

  state.lastDailyDone = seed;
  // сохраняем дату в localStorage + VK Storage (без ожидания, чтобы не тормозить победу)
  saveDailyDate(seed).catch((error) => {
    console.warn('[main] не удалось сохранить дату «Уровня дня»:', error);
  });

  if (dom.btnDaily) dom.btnDaily.classList.remove('is-ready');
  if (state.dailyOpen) refreshDailyPanel();
  return { ok: true, type, text: t('toast.dailyReward', { name: boosterName(type) }) };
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
 * Сколько кнопок уровней показывать: вся кампания (TOTAL_LEVELS)
 * плюс уже открытые бесконечные уровни за её пределами.
 */
function levelGridLimit() {
  return Math.max(TOTAL_LEVELS, state.maxUnlockedLevel, state.level);
}

/** Достраивает недостающие кнопки уровней (кампания + открытые дальше). */
function ensureLevelButtons() {
  if (!dom.pauseLevels) return;
  const limit = levelGridLimit();
  if (dom.levelButtons.length >= limit) return;

  const fragment = document.createDocumentFragment();
  for (let i = dom.levelButtons.length + 1; i <= limit; i += 1) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pause-level-btn';
    button.dataset.level = String(i);
    button.textContent = String(i);
    fragment.appendChild(button);
    dom.levelButtons.push(button);
  }
  dom.pauseLevels.appendChild(fragment);
}

/** Экран выбора уровней в окне паузы: создаём недостающие кнопки и обновляем их вид. */
function buildLevelGrid() {
  if (!dom.pauseLevels) return;
  ensureLevelButtons();
  renderLevelGrid();
}

/**
 * Обновляет кнопки уровней:
 *  • level > maxUnlockedLevel — закрыт (disabled, замок 🔒);
 *  • level < maxUnlockedLevel — пройден (спокойная зелёно-бирюзовая рамка с галочкой);
 *  • level === текущий — яркая неоновая рамка;
 *  • кратные 10 — босс-уровни (золотая рамка с короной).
 */
function renderLevelGrid() {
  if (!dom.levelButtons) return;
  ensureLevelButtons();
  dom.levelButtons.forEach((button) => {
    const n = Number(button.dataset.level);
    const isActive = n === state.level;
    const isLocked = n > state.maxUnlockedLevel;
    const isCleared = n < state.maxUnlockedLevel;

    button.classList.toggle('is-active', isActive);
    button.classList.toggle('is-cleared', isCleared && !isActive);
    button.classList.toggle('is-locked', isLocked);
    button.classList.toggle('is-boss', n % 10 === 0);
    button.disabled = isLocked;
    button.textContent = isLocked ? `${n} 🔒` : String(n);

    if (isLocked) {
      button.setAttribute('aria-label', t('level.lockedAria', { n }));
    } else if (n % 10 === 0) {
      button.setAttribute('aria-label', t('level.bossAria', { n }));
    } else {
      button.setAttribute('aria-label', t('level.gotoAria', { n }));
    }
    button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    if (isActive) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  });
}

/**
 * Победа открывает следующий уровень: maxUnlockedLevel только растёт,
 * поэтому перепрохождение старых уровней ничего не «закрывает».
 * @param {number} level номер открываемого уровня
 */
function raiseMaxUnlocked(level) {
  const n = Math.floor(Number(level));
  if (!Number.isFinite(n) || n < 1) return;
  if (n <= state.maxUnlockedLevel) return;

  state.maxUnlockedLevel = n;
  renderLevelGrid();
  saveMaxUnlockedLevel(n).catch((error) => {
    console.warn('[main] не удалось сохранить максимум уровней:', error);
  });
}

/**
 * Переход на выбранный уровень кампании:
 * грузим уровень, сохраняем его, закрываем паузу и возвращаем 3 сердца.
 * Закрытый уровень не запускается — подсказываем пройти предыдущий.
 */
function selectLevel(level) {
  const n = Math.floor(Number(level));
  if (!Number.isFinite(n) || n < 1 || n > levelGridLimit()) return;

  if (n > state.maxUnlockedLevel) {
    showBoosterToast(t('toast.levelLocked'), 2200);
    return;
  }

  if (state.boosterMode) setBoosterMode(null);
  hideBoosterToast();

  setPaused(false);                       // закрываем окно паузы
  setLevelMode('normal');                 // уходим из «Уровня дня»/пробного режима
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

/* ---------- Магазин скинов ---------- */

function hideSkinsNote() {
  if (skinsNoteTimer) {
    clearTimeout(skinsNoteTimer);
    skinsNoteTimer = 0;
  }
  if (!dom.skinsNote) return;
  dom.skinsNote.hidden = true;
  dom.skinsNote.textContent = '';
  dom.skinsNote.classList.remove('is-open');
}

function showSkinsNote(text, ms) {
  if (!dom.skinsNote || !text) return;
  dom.skinsNote.textContent = text;
  dom.skinsNote.hidden = false;
  void dom.skinsNote.offsetWidth;         // перезапуск анимации появления
  dom.skinsNote.classList.add('is-open');
  if (skinsNoteTimer) clearTimeout(skinsNoteTimer);
  skinsNoteTimer = window.setTimeout(() => {
    skinsNoteTimer = 0;
    hideSkinsNote();
  }, ms || 2400);
}

/** Текст на кнопке карточки скина. */
function skinButtonLabel(progress, busy) {
  if (busy) return t('skins.adLoading');
  if (progress.active) return t('skins.selected');
  if (progress.unlocked) return t('skins.select');
  return t('skins.unlock', { watched: progress.watched, required: progress.adsRequired });
}

function videoIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'skin-btn__icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#icon-video');
  svg.appendChild(use);
  return svg;
}

/** Перерисовывает карточки магазина по текущему прогрессу скинов. */
function renderSkinShop() {
  const grid = dom.skinsGrid;
  if (!grid) return;

  const scrollTop = grid.scrollTop;
  grid.textContent = '';
  skinCards = [];

  SKINS.forEach((skin) => {
    const progress = getSkinProgress(skin.id);
    if (!progress) return;
    const busy = state.shopBusySkinId === skin.id;

    const card = document.createElement('div');
    card.className = 'skin-card';
    card.dataset.skin = skin.id;
    if (progress.active) card.classList.add('is-active');
    if (!progress.unlocked) card.classList.add('is-locked');
    if (busy) card.classList.add('is-busy');

    const canvas = document.createElement('canvas');
    canvas.className = 'skin-preview';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', t('skins.previewAria', { name: skin.name }));
    card.appendChild(canvas);

    const info = document.createElement('div');
    info.className = 'skin-info';

    const name = document.createElement('span');
    name.className = 'skin-name';
    name.textContent = skin.name;
    info.appendChild(name);

    const desc = document.createElement('span');
    desc.className = 'skin-desc';
    desc.textContent = skin.tagline || '';
    info.appendChild(desc);

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'skin-btn';
    button.dataset.skinAction = skin.id;
    button.disabled = busy;

    if (progress.active) {
      button.classList.add('skin-btn--chosen');
      button.setAttribute('aria-pressed', 'true');
    } else if (progress.unlocked) {
      button.classList.add('skin-btn--select');
    } else {
      button.classList.add('skin-btn--ad');
      button.appendChild(videoIcon());
    }

    const label = document.createElement('span');
    label.textContent = skinButtonLabel(progress, busy);
    button.appendChild(label);
    info.appendChild(button);

    card.appendChild(info);
    grid.appendChild(card);
    skinCards.push({ canvas, skinId: skin.id });
  });

  grid.scrollTop = scrollTop;
}

/* ---------- Анимация превью и открытие/закрытие магазина ---------- */

function skinsPreviewLoop(timestamp) {
  skinsPreviewRaf = 0;
  if (!state.shopOpen || !dom.skinsOverlay || dom.skinsOverlay.hidden) return;

  // 30 кадров/с хватает для живых превью и бережёт батарею смартфона
  if (timestamp - skinsPreviewLast < 32) {
    skinsPreviewRaf = window.requestAnimationFrame(skinsPreviewLoop);
    return;
  }
  skinsPreviewLast = timestamp;

  const timeSec = timestamp / 1000;
  skinCards.forEach((entry) => {
    drawSkinPreview(entry.canvas, entry.skinId, timeSec);
  });

  skinsPreviewRaf = window.requestAnimationFrame(skinsPreviewLoop);
}

function startSkinPreviews() {
  stopSkinPreviews();
  skinsPreviewLast = 0;
  skinsPreviewRaf = window.requestAnimationFrame(skinsPreviewLoop);
}

function stopSkinPreviews() {
  if (skinsPreviewRaf) window.cancelAnimationFrame(skinsPreviewRaf);
  skinsPreviewRaf = 0;
}

function openSkinShop() {
  if (state.shopOpen || !dom.skinsOverlay) return;

  state.shopOpen = true;
  state.shopPrevPaused = state.paused;
  if (!state.paused) setPaused(true);
  hideSkinsNote();

  dom.skinsOverlay.hidden = false;
  void dom.skinsOverlay.offsetWidth;      // чтобы сработал transition прозрачности
  dom.skinsOverlay.classList.add('is-open');
  if (dom.btnSkins) dom.btnSkins.setAttribute('aria-expanded', 'true');

  renderSkinShop();
  startSkinPreviews();
}

function closeSkinShop() {
  if (!state.shopOpen || !dom.skinsOverlay) return;

  state.shopOpen = false;
  stopSkinPreviews();
  hideSkinsNote();

  dom.skinsOverlay.classList.remove('is-open');
  if (dom.btnSkins) {
    dom.btnSkins.setAttribute('aria-expanded', 'false');
    if (typeof dom.btnSkins.focus === 'function') dom.btnSkins.focus();
  }

  window.setTimeout(() => {
    if (!state.shopOpen && dom.skinsOverlay) dom.skinsOverlay.hidden = true;
  }, 220);

  if (!state.shopPrevPaused) setPaused(false);
  state.shopPrevPaused = false;
}

/** Клик по кнопке карточки: выбрать скин или посмотреть рекламу. */
async function handleSkinAction(skinId) {
  if (state.shopBusySkinId) return;

  const progress = getSkinProgress(skinId);
  if (!progress || progress.active) return;

  // скин уже открыт — просто выбираем
  if (progress.unlocked) {
    setActiveSkin(skinId);
    showSkinsNote(t('skins.chosen', { name: progress.name }));
    return;
  }

  state.shopBusySkinId = skinId;
  renderSkinShop();

  let result = null;
  try {
    result = await watchAdForSkin(skinId);
  } catch (error) {
    console.warn('[skins] ошибка показа рекламы:', error);
    result = null;
  } finally {
    state.shopBusySkinId = null;
  }

  renderSkinShop();

  if (result && result.ok && result.unlocked) {
    showSkinsNote(t('skins.unlocked', { name: progress.name }), 2800);
  } else if (result && result.ok) {
    showSkinsNote(t('skins.watched', { watched: result.watched, required: result.required }), 2400);
  } else {
    showSkinsNote(t('skins.adFail'), 2800);
  }
}

/** Перерисовывает все динамические надписи после смены языка. */
function refreshLocalizedUi() {
  renderLevelBadges();
  renderBoosters();
  renderLevelGrid();
  refreshDailyPanel();
  setHearts(state.hearts);

  if (dom.btnSound) {
    dom.btnSound.setAttribute('aria-label', t(state.muted ? 'btn.soundOff' : 'btn.soundOn'));
  }
  if (dom.btnPause) {
    dom.btnPause.setAttribute('aria-label', t(state.paused ? 'btn.resume' : 'btn.pause'));
  }
  if (state.shopOpen) renderSkinShop();

  // открытый экран победы тоже переводим
  if (dom.winOverlay && dom.winOverlay.classList.contains('is-open') && lastWinDetail) {
    // бейдж «Новый рекорд!» уже записан в сохранение — сохраняем его видимость
    const recordHidden = dom.winRecordBadge ? dom.winRecordBadge.hidden : true;
    renderWinStats(lastWinDetail);
    if (dom.winRecordBadge) dom.winRecordBadge.hidden = recordHidden;
    const practice = lastWinDetail.mode === 'practice';
    if (dom.btnWinContinue) {
      dom.btnWinContinue.textContent = practice ? t('btn.practiceAgain') : t('btn.continue');
    }
  }
}

function bindEvents() {
  // смена языка (GamePush / ?lang=) — обновляем динамические надписи
  window.addEventListener('i18n:change', refreshLocalizedUi);

  if (dom.btnSound) {
    dom.btnSound.addEventListener('click', () => setMuted(!state.muted));
  }

  // магазин скинов: открыть/закрыть, выбор скина, показ рекламы
  if (dom.btnSkins) {
    dom.btnSkins.addEventListener('click', () => {
      if (state.shopOpen) closeSkinShop();
      else openSkinShop();
    });
  }
  if (dom.btnSkinsClose) {
    dom.btnSkinsClose.addEventListener('click', closeSkinShop);
  }
  if (dom.skinsOverlay) {
    dom.skinsOverlay.addEventListener('click', (event) => {
      if (event.target === dom.skinsOverlay) closeSkinShop();
    });
  }
  if (dom.skinsGrid) {
    dom.skinsGrid.addEventListener('click', (event) => {
      const target = event.target;
      const button = target && typeof target.closest === 'function'
        ? target.closest('[data-skin-action]')
        : null;
      if (!button) return;
      handleSkinAction(button.dataset.skinAction);
    });
  }
  // «Уровень дня»: окно испытания, запуск уровня дня и пробного уровня
  if (dom.btnDaily) {
    dom.btnDaily.addEventListener('click', () => {
      if (state.dailyOpen) closeDailyPanel();
      else openDailyPanel();
    });
  }
  if (dom.btnDailyClose) {
    dom.btnDailyClose.addEventListener('click', closeDailyPanel);
  }
  if (dom.dailyOverlay) {
    dom.dailyOverlay.addEventListener('click', (event) => {
      if (event.target === dom.dailyOverlay) closeDailyPanel();
    });
  }
  if (dom.btnDailyPlay) dom.btnDailyPlay.addEventListener('click', startDailyGame);
  if (dom.btnDailyPractice) dom.btnDailyPractice.addEventListener('click', startPracticeGame);
  if (dom.btnDailyExit) dom.btnDailyExit.addEventListener('click', backToNormalLevels);

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (state.dailyOpen) closeDailyPanel();
    else if (state.shopOpen) closeSkinShop();
  });
  // скин открылся/выбрался — обновляем карточки магазина
  window.addEventListener('skins:change', () => {
    if (state.shopOpen) renderSkinShop();
  });

  if (dom.btnPause) {
    dom.btnPause.addEventListener('click', () => setPaused(!state.paused));
  }

  // кнопка «Продолжить» в окне паузы
  if (dom.btnResume) {
    dom.btnResume.addEventListener('click', () => setPaused(false));
  }

  // экран победы: «Продолжить» (следующий уровень) и «Таблица лидеров»
  if (dom.btnWinContinue) {
    dom.btnWinContinue.addEventListener('click', () => {
      hideWinScreen();
      setPaused(false);            // пауза не должна «залипнуть» после победы
      emit('game:wincontinue');
    });
  }
  if (dom.btnWinLeaderboard) {
    dom.btnWinLeaderboard.addEventListener('click', handleLeaderboardClick);
  }
  // «Вернуться к уровню» — второстепенная кнопка после победы в «Тренировке»
  if (dom.btnWinBack) {
    dom.btnWinBack.addEventListener('click', backToNormalLevels);
  }

  // сетка «Выбор уровня» в окне паузы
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

  // поле само поменяло масштаб (авто-зум уровня, колесо мыши, «щипок») —
  // подтягиваем ползунок и подпись, не отправляя событие обратно
  window.addEventListener('game:zoomui', (event) => {
    syncZoomUi(event.detail && event.detail.zoom);
  });

  if (dom.boosters) {
    dom.boosters.forEach((button) => {
      button.addEventListener('click', (event) => handleBoosterClick(button.dataset.booster, event));
    });
  }

  // разблокировка звука после первого касания (требование мобильных браузеров)
  const unlockAudio = () => emit('game:firstinput');
  document.addEventListener('pointerdown', unlockAudio, { once: true, passive: true });
  document.addEventListener('touchstart', unlockAudio, { once: true, passive: true });

  // пересчёт размеров холста
  window.addEventListener('resize', () => {
    sizeCanvas();
    if (fireworks.active) sizeFireworks();   // фейерверк тоже подстраивается под экран
  });
  window.addEventListener('orientationchange', () => setTimeout(() => {
    sizeCanvas();
    if (fireworks.active) sizeFireworks();
  }, 150));
  if (typeof ResizeObserver === 'function' && dom.holder) {
    const observer = new ResizeObserver(() => sizeCanvas());
    observer.observe(dom.holder);
  }

  // сворачивание вкладки/приложения — ставим паузу, возврат — сразу догоняем таймеры
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !state.paused) setPaused(true);
    else if (!document.hidden) boosterTick();
  });
  window.addEventListener('vk:viewhide', () => {
    if (!state.paused) setPaused(true);
  });
  window.addEventListener('vk:viewrestore', () => boosterTick());
  // GamePush подключился позже старта (js/vk.js → событие vk:ready)
  window.addEventListener('vk:ready', () => {
    state.vkReady = true;
    void syncCloudProgress();
  });

  // внешние изменения интерфейса (например, из game.js)
  window.addEventListener('game:levelchange', (event) => {
    hideWinScreen();             // при смене уровня экран победы закрывается
    const detail = event.detail || {};
    if (detail.mode === 'daily' || detail.mode === 'practice') {
      // «Уровень дня»/«Тренировка»: номер обычного уровня не меняем
      setLevelMode(detail.mode);
    } else {
      setLevelMode('normal');
      if (detail.level !== undefined) {
        setLevel(detail.level);
        // запасной вариант: открытый уровень не должен «потеряться»
        raiseMaxUnlocked(detail.level);
      }
    }
    if (state.boosterMode) setBoosterMode(null);
  });
  window.addEventListener('game:heartchange', (event) => {
    if (event.detail && event.detail.hearts !== undefined) setHearts(event.detail.hearts);
  });
  // «Продолжить за рекламу» на окне поражения (кнопку рисует js/game.js)
  window.addEventListener('game:adcontinue', handleAdContinue);
  // результат применения бустера (заряд списываем только при ok)
  window.addEventListener('game:boosterused', onBoosterUsed);

  // уровень пройден — показываем экран победы с фейерверками
  window.addEventListener('game:win', (event) => {
    const detail = event.detail || {};
    showWinScreen(detail);

    // Interstitial-реклама (GamePush): с задержкой, чтобы экран победы уже появился.
    // Вне GamePush (обычный браузер) реклама не показывается.
    window.setTimeout(() => { void showWinInterstitial(detail); }, 900);

    // победа на обычном уровне N открывает N + 1 (уже открытые уровни не закрываются)
    if (detail.mode === 'normal' || detail.mode === undefined) {
      raiseMaxUnlocked(detail.level + 1);
    }

    if (detail.mode === 'daily') {
      // «Уровень дня»: награда +1 заряд случайного бустера (раз в день)
      const reward = claimDailyReward();
      showWinToast(reward.text, reward.ok ? 4200 : 3600);
    } else if (detail.mode === 'practice') {
      showWinToast(t('toast.practiceDone'), 3800);
    }
  });

  // «Ключ и Замок»: первый тап по запертой змейке — подсказка, что нужен ключ
  window.addEventListener('game:locked', () => {
    if (state.paused) return;
    if (state.boosterMode === 'flip') return;   // у режима «Разворот» свой текст
    showBoosterToast(t('toast.lockedLevel'), 2200);
  });

  // запрет системного масштабирования жестами
  document.addEventListener('gesturestart', (event) => event.preventDefault());
}

/* ---------- Запуск ---------- */

function cacheDom() {
  dom.canvas = document.getElementById('game-canvas');
  dom.holder = document.getElementById('canvas-holder');
  dom.levelValue = document.getElementById('level-value');
  dom.levelBadge = document.querySelector('.level-badge');
  dom.bossBadge = document.getElementById('boss-badge');
  dom.modeBadge = document.getElementById('mode-badge');
  // «Уровень дня»
  dom.btnDaily = document.getElementById('btn-daily');
  dom.dailyOverlay = document.getElementById('daily-overlay');
  dom.btnDailyClose = document.getElementById('btn-daily-close');
  dom.dailyDate = document.getElementById('daily-date');
  dom.dailyStatus = document.getElementById('daily-status');
  dom.dailyStatusText = document.getElementById('daily-status-text');
  dom.dailyTimer = document.getElementById('daily-timer');
  dom.btnDailyPlay = document.getElementById('btn-daily-play');
  dom.btnDailyPractice = document.getElementById('btn-daily-practice');
  dom.btnDailyExit = document.getElementById('btn-daily-exit');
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
  // экран победы
  dom.winOverlay = document.getElementById('win-overlay');
  dom.winBossLabel = document.getElementById('win-boss-label');
  dom.winToast = document.getElementById('win-toast');
  dom.winLevelTitle = document.getElementById('win-level-title');
  dom.winLevelShape = document.getElementById('win-level-shape');
  dom.winTimeValue = document.getElementById('win-time-value');
  dom.winRecordBadge = document.getElementById('win-record-badge');
  dom.winTopList = document.getElementById('win-top-list');
  dom.fireworksCanvas = document.getElementById('fireworks-canvas');
  dom.btnWinContinue = document.getElementById('btn-win-continue');
  dom.btnWinBack = document.getElementById('btn-win-back');
  dom.btnWinLeaderboard = document.getElementById('btn-win-leaderboard');
  // магазин скинов
  dom.btnSkins = document.getElementById('btn-skins');
  dom.skinsOverlay = document.getElementById('skins-overlay');
  dom.btnSkinsClose = document.getElementById('btn-skins-close');
  dom.skinsNote = document.getElementById('skins-note');
  dom.skinsGrid = document.getElementById('skins-grid');
}

async function boot() {
  cacheDom();
  buildLevelGrid();

  ensureBoosterMeta();
  // заряды бустеров и таймеры восстановления (localStorage — мгновенно)
  try {
    state.boostersFromSave = applySavedBoosters(await loadBoosters());
  } catch (error) {
    console.warn('[main] не удалось загрузить заряды бустеров:', error);
    state.boostersFromSave = false;
  }
  if (applyBoosterRegen().changed) saveBoosterProgress(); // догоняем офлайн-восстановление
  renderBoosters();
  startBoosterRegenTimer();

  setMuted(readSoundPreference());
  setHearts(MAX_HEARTS);
  setZoom(dom.zoomSlider ? dom.zoomSlider.value : DEFAULT_ZOOM);
  setPaused(false);

  bindEvents();
  sizeCanvas();

  // прогресс скинов загружаем до создания поля — выбранный скин сразу применится
  await initSkins();

  // текущий уровень и максимальный открытый прогресс (localStorage + VK Storage)
  const [level, savedMax] = await Promise.all([loadProgress(), loadMaxUnlockedLevel()]);
  // старые сохранения без maxUnlockedLevel: открытый прогресс берём из текущего уровня
  state.maxUnlockedLevel = Math.max(1, level, savedMax);
  setLevel(level);                       // бейдж «Уровень» + отрисовка сетки уровней
  saveProgress(state.level);
  if (savedMax !== state.maxUnlockedLevel) {
    // записываем «догоняющее» значение, чтобы прогресс не потерялся на другом устройстве
    saveMaxUnlockedLevel(state.maxUnlockedLevel).catch((error) => {
      console.warn('[main] не удалось сохранить максимум уровней:', error);
    });
  }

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
  if (state.vkReady) {
    // облачное сохранение уже объединено с localStorage — применяем звук из него
    setMuted(readSoundPreference());
  }
  // заряды бустеров: объединяем локальное сохранение с облаком GamePush
  void syncBoostersFromCloud();
  // «Уровень дня»: дата последней награды — чтобы не выдать её дважды за день
  try {
    state.lastDailyDone = await loadDailyDate();
  } catch (error) {
    console.warn('[main] не удалось загрузить дату «Уровня дня»:', error);
    state.lastDailyDone = 0;
  }
  // личные рекорды времени по уровням (localStorage + VK Storage)
  try {
    state.bestTimes = await loadBestTimes();
  } catch (error) {
    console.warn('[main] не удалось загрузить рекорды времени:', error);
    state.bestTimes = {};
  }
  if (dom.btnDaily) {
    dom.btnDaily.classList.toggle('is-ready', Number(state.lastDailyDone) !== todaySeed());
  }
  // прогресс скинов: объединяем локальное сохранение с VK Storage
  syncSkinsFromCloud();
  emit('game:ready', { vkReady: state.vkReady, level: state.level });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}

