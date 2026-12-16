/**
 * js/skins.js — «Магазин скинов» для змеек.
 *
 * Здесь живут:
 *   • список скинов и их прогресс (сколько просмотров рекламы нужно/просмотрено);
 *   • сохранение прогресса вместе с остальной игрой (localStorage + VK Storage);
 *   • открытие скинов за Rewarded-рекламу (js/vk.js → showRewardedAd);
 *   • отрисовка скинов на игровом поле и в мини-превью карточек магазина.
 *
 * Игровое поле (js/game.js) рисует тело и голову змейки функциями
 * drawSkinBody() / drawSkinHead(), а глазки, белую стрелку направления,
 * ледяную корку, «Zzz», ключ/замок, звёздочки оглушения и прочие игровые
 * состояния рисует само — поэтому они читаются поверх любого скина.
 */

import {
  loadSkinsProgress,
  loadSkinsProgressRemote,
  saveSkinsProgress,
  showRewardedAd,
} from './vk.js';
import { t } from './i18n.js';

export const DEFAULT_SKIN_ID = 'neon';

/**
 * Пять скинов магазина.
 * adsRequired — сколько успешных просмотров рекламы нужно для открытия.
 * Название и описание берутся из словаря локализации (js/i18n.js).
 */
export const SKINS = [
  {
    id: 'neon',
    nameKey: 'skins.neon.name',
    adsRequired: 0,
    taglineKey: 'skins.neon.desc',
    get name() { return t(this.nameKey); },
    get tagline() { return t(this.taglineKey); },
  },
  {
    id: 'newyear',
    nameKey: 'skins.newyear.name',
    adsRequired: 1,
    taglineKey: 'skins.newyear.desc',
    get name() { return t(this.nameKey); },
    get tagline() { return t(this.taglineKey); },
  },
  {
    id: 'love',
    nameKey: 'skins.love.name',
    adsRequired: 2,
    taglineKey: 'skins.love.desc',
    get name() { return t(this.nameKey); },
    get tagline() { return t(this.taglineKey); },
  },
  {
    id: 'gems',
    nameKey: 'skins.gems.name',
    adsRequired: 3,
    taglineKey: 'skins.gems.desc',
    get name() { return t(this.nameKey); },
    get tagline() { return t(this.taglineKey); },
  },
  {
    id: 'gold',
    nameKey: 'skins.gold.name',
    adsRequired: 4,
    taglineKey: 'skins.gold.desc',
    get name() { return t(this.nameKey); },
    get tagline() { return t(this.taglineKey); },
  },
];

const HEART_EYE_SKINS = { love: true };

const state = {
  ready: false,
  activeSkinId: DEFAULT_SKIN_ID,
  adsWatched: {},
};

SKINS.forEach((skin) => {
  state.adsWatched[skin.id] = 0;
});

let initPromise = null;

/* ---------- Данные и прогресс ---------- */

/** Скин по id (или null). */
export function findSkin(skinId) {
  for (let i = 0; i < SKINS.length; i += 1) {
    if (SKINS[i].id === skinId) return SKINS[i];
  }
  return null;
}

/** Копия списка скинов для интерфейса. */
export function getSkins() {
  return SKINS.slice();
}

/** id выбранного скина — его и рисует js/game.js. */
export function getActiveSkinId() {
  return state.activeSkinId;
}

/** Открыт ли скин (реклама просмотрена нужное число раз). */
export function isSkinUnlocked(skinId) {
  const skin = findSkin(skinId);
  if (!skin) return false;
  return (state.adsWatched[skin.id] || 0) >= skin.adsRequired;
}

/** Прогресс скина для карточки магазина. */
export function getSkinProgress(skinId) {
  const skin = findSkin(skinId);
  if (!skin) return null;
  const watched = Math.min(state.adsWatched[skin.id] || 0, skin.adsRequired);
  return {
    id: skin.id,
    name: skin.name,
    tagline: skin.tagline,
    adsRequired: skin.adsRequired,
    watched,
    unlocked: watched >= skin.adsRequired,
    active: state.activeSkinId === skin.id,
  };
}

/** Нужны ли скину глазки в форме сердечек (скин «Влюблённые»). */
export function skinHeartEyes(skinId) {
  return !!HEART_EYE_SKINS[skinId];
}

/* ---------- Сохранение и загрузка ---------- */

function clampWatched(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Приводит сохранение к безопасному виду (не больше требуемого, активный открыт). */
function normalize(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const watchedSource =
    source.adsWatched && typeof source.adsWatched === 'object' ? source.adsWatched : {};

  const adsWatched = {};
  SKINS.forEach((skin) => {
    const watched = clampWatched(watchedSource[skin.id]);
    adsWatched[skin.id] = Math.min(watched, Math.max(0, skin.adsRequired));
  });

  let activeSkinId =
    typeof source.activeSkinId === 'string' ? source.activeSkinId : DEFAULT_SKIN_ID;
  const activeSkin = findSkin(activeSkinId);
  if (!activeSkin || adsWatched[activeSkin.id] < activeSkin.adsRequired) {
    activeSkinId = DEFAULT_SKIN_ID;
  }

  return { activeSkinId, adsWatched };
}

function snapshot() {
  const adsWatched = {};
  SKINS.forEach((skin) => {
    adsWatched[skin.id] = state.adsWatched[skin.id] || 0;
  });
  return { activeSkinId: state.activeSkinId, adsWatched };
}

function apply(next) {
  state.activeSkinId = next.activeSkinId;
  state.adsWatched = next.adsWatched;
}

function notify() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('skins:change', { detail: snapshot() }));
}

function persist() {
  const payload = snapshot();
  saveSkinsProgress(payload).catch((error) => {
    console.warn('[skins] не удалось сохранить прогресс скинов:', error);
  });
}

/**
 * Загружает прогресс скинов (сначала локальный — мгновенно).
 * Вызывается при запуске игры.
 * @returns {Promise<object>} снимок состояния
 */
export function initSkins() {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    let loaded = null;
    try {
      loaded = await loadSkinsProgress();
    } catch (error) {
      console.warn('[skins] не удалось загрузить прогресс скинов:', error);
    }
    apply(normalize(loaded));
    state.ready = true;
    notify();
    return snapshot();
  })();

  return initPromise;
}

/**
 * Объединяет локальный прогресс скинов с облачным (VK Storage): количество
 * просмотров берётся по максимуму, выбранный скин — из облака, если он открыт.
 * Вызывается после initVK(); вне ВКонтакте просто ничего не делает.
 * @returns {Promise<object>} снимок состояния
 */
export async function syncSkinsFromCloud() {
  if (!state.ready) await initSkins();

  let remote = null;
  try {
    remote = await loadSkinsProgressRemote();
  } catch (error) {
    console.warn('[skins] не удалось прочитать облачный прогресс скинов:', error);
  }
  if (!remote) return snapshot();

  apply(mergeStates(normalize(snapshot()), normalize(remote)));
  persist();
  notify();
  return snapshot();
}

function mergeStates(localState, remoteState) {
  const adsWatched = {};
  SKINS.forEach((skin) => {
    adsWatched[skin.id] = Math.max(
      localState.adsWatched[skin.id] || 0,
      remoteState.adsWatched[skin.id] || 0
    );
  });

  let activeSkinId = remoteState.activeSkinId || localState.activeSkinId || DEFAULT_SKIN_ID;
  const activeSkin = findSkin(activeSkinId);
  if (!activeSkin || adsWatched[activeSkin.id] < activeSkin.adsRequired) {
    activeSkinId = localState.activeSkinId || DEFAULT_SKIN_ID;
    const fallback = findSkin(activeSkinId);
    if (!fallback || adsWatched[fallback.id] < fallback.adsRequired) {
      activeSkinId = DEFAULT_SKIN_ID;
    }
  }

  return { activeSkinId, adsWatched };
}

/**
 * Выбирает скин (только открытый). Сохраняет выбор и сообщает интерфейсу.
 * @param {string} skinId
 * @returns {boolean} удалось ли выбрать
 */
export function setActiveSkin(skinId) {
  const skin = findSkin(skinId);
  if (!skin) return false;
  if ((state.adsWatched[skin.id] || 0) < skin.adsRequired) return false;
  if (state.activeSkinId === skin.id) return true;

  state.activeSkinId = skin.id;
  persist();
  notify();
  return true;
}

/**
 * Показывает Rewarded-рекламу и засчитывает просмотр скину.
 * Когда просмотров набирается достаточно — скин открывается и сразу применяется.
 * @param {string} skinId
 * @returns {Promise<object>} результат просмотра
 */
export async function watchAdForSkin(skinId) {
  const skin = findSkin(skinId);
  if (!skin) {
    return { ok: false, reason: 'unknown', watched: 0, required: 0, unlocked: false, applied: false };
  }

  const required = Math.max(0, skin.adsRequired);
  const watched = Math.min(state.adsWatched[skin.id] || 0, required);

  if (watched >= required) {
    return {
      ok: true,
      reason: 'already',
      watched,
      required,
      unlocked: true,
      applied: state.activeSkinId === skin.id,
    };
  }

  const ad = await showRewardedAd();
  if (!ad || !ad.ok) {
    return { ok: false, reason: 'ad', watched, required, unlocked: false, applied: false };
  }

  const nextWatched = Math.min(required, watched + 1);
  state.adsWatched[skin.id] = nextWatched;

  const unlocked = nextWatched >= required;
  let applied = false;
  if (unlocked) {
    state.activeSkinId = skin.id;
    applied = true;
  }

  persist();
  notify();

  return {
    ok: true,
    reason: 'watched',
    watched: nextWatched,
    required,
    unlocked,
    applied,
    simulated: !!ad.simulated,
  };
}

/* ---------- Отрисовка: общие помощники ---------- */

const SKIN_THEMES = {
  neon: '#00e5ff',
  newyear: '#ff3b52',
  love: '#ff5fa2',
  gems: '#ff3355',
  gold: '#ffcf3f',
};

/** Обводит ломаную по точкам (голова → хвост). */
function trace(ctx, pts) {
  if (!pts || pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i += 1) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
}

/** Контур сердечка (центр x/y, размер size). */
function heartPath(ctx, x, y, size) {
  const s = size;
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.85);
  ctx.bezierCurveTo(x + s * 1.15, y + s * 0.1, x + s * 0.75, y - s * 0.95, x, y - s * 0.35);
  ctx.bezierCurveTo(x - s * 0.75, y - s * 0.95, x - s * 1.15, y + s * 0.1, x, y + s * 0.85);
  ctx.closePath();
}

/** Сердечко заливкой — глазки скина «Влюблённые» и узор тела. */
export function drawLoveHeart(ctx, x, y, size, color) {
  ctx.save();
  ctx.fillStyle = color || '#ffffff';
  heartPath(ctx, x, y, size);
  ctx.fill();
  ctx.restore();
}

/** Четырёхлучевая звёздочка-блик. */
function drawSparkle(ctx, x, y, r, alpha) {
  ctx.save();
  ctx.globalAlpha *= alpha === undefined ? 1 : alpha;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r * 0.28, y - r * 0.28);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x + r * 0.28, y + r * 0.28);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r * 0.28, y + r * 0.28);
  ctx.lineTo(x - r, y);
  ctx.lineTo(x - r * 0.28, y - r * 0.28);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function hexToRgba(hex, alpha) {
  const value = typeof hex === 'string' ? hex.replace('#', '') : '';
  if (value.length !== 6) return `rgba(0, 229, 255, ${alpha})`;
  const num = parseInt(value, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/* ---------- Цветовые помощники: один worm.color → один вариант ---------- */

function hexToRgb(hex) {
  const value = typeof hex === 'string' ? hex.replace('#', '').trim() : '';
  const full = value.length === 3 ? value.split('').map((ch) => ch + ch).join('') : value;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  const num = parseInt(full, 16);
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  else if (max === gn) h = ((bn - rn) / d + 2) * 60;
  else h = ((rn - gn) / d + 4) * 60;
  return { h, s, l };
}

function hslToHex(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const sn = Math.max(0, Math.min(1, s));
  const ln = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = ln - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) { r = c; g = x; }
  else if (hue < 120) { r = x; g = c; }
  else if (hue < 180) { g = c; b = x; }
  else if (hue < 240) { g = x; b = c; }
  else if (hue < 300) { r = x; b = c; }
  else { r = c; b = x; }
  const toHex = (v) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function mixHex(a, b, t) {
  const ra = hexToRgb(a);
  const rb = hexToRgb(b);
  if (!ra || !rb) return a || b || '#ffffff';
  const k = Math.max(0, Math.min(1, t));
  const toHex = (v) => Math.round(v).toString(16).padStart(2, '0');
  return `#${toHex(ra.r + (rb.r - ra.r) * k)}${toHex(ra.g + (rb.g - ra.g) * k)}${toHex(ra.b + (rb.b - ra.b) * k)}`;
}

function lightenHex(hex, t) {
  return mixHex(hex, '#ffffff', t);
}

function darkenHex(hex, t) {
  return mixHex(hex, '#000000', t);
}

function hashString(text) {
  let hash = 2166136261;
  const value = String(text || '');
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Цвет змейки — он же ключ её варианта. Берём именно worm.color, поэтому
 * при перерисовке, перетаскивании и у спящих змеек расцветка остаётся той же.
 */
function wormColorHex(worm, fallback) {
  const color = worm && typeof worm.color === 'string' ? worm.color : '';
  return hexToRgb(color) ? color : fallback;
}

function wormHsl(worm, fallback) {
  const rgb = hexToRgb(wormColorHex(worm, fallback));
  if (!rgb) return { h: 0, s: 0.6, l: 0.5 };
  return rgbToHsl(rgb.r, rgb.g, rgb.b);
}

function wormHash(worm) {
  return hashString(wormColorHex(worm, 'worm'));
}

/** Угол отрезка тела в точке i (для полос, мишуры и чешуек). */
function segmentAngle(pts, i) {
  const prev = pts[Math.max(0, i - 1)];
  const next = pts[Math.min(pts.length - 1, i + 1)];
  return Math.atan2(next.y - prev.y, next.x - prev.x);
}

/* ---------- Варианты расцветок (по hue worm.color) ---------- */

/**
 * Гранёный камень в точном цвете самой змейки: hue не меняем, поэтому
 * змейки различаются так же чётко, как в неоновом скине.
 */
function gemPalette(worm) {
  const hex = wormColorHex(worm, '#ff3355');
  return {
    base: hex,
    light: lightenHex(hex, 0.55),
    dark: darkenHex(hex, 0.46),
    rim: lightenHex(hex, 0.86),
    glow: hex,
  };
}

/** Праздничный узор «Новогодние» выбирается по тону змейки. */
function pickNewYearScheme(hue) {
  const h = ((hue % 360) + 360) % 360;
  if (h >= 305 || h < 15) return 'candy';
  if (h < 70) return 'gold';
  if (h < 170) return 'tinsel';
  if (h < 260) return 'snow';
  return 'violet';
}

/**
 * Основа тела всегда в точном цвете змейки, а узор (полоски/мишура)
 * отличается — так змейки не сливаются и каждая выглядит по-своему.
 */
function newYearPalette(worm) {
  const hex = wormColorHex(worm, '#ff3b52');
  const scheme = pickNewYearScheme(wormHsl(worm, '#ff3b52').h);

  if (scheme === 'candy') {
    const stripe = darkenHex(hex, 0.28);
    return {
      scheme,
      base: hex,
      stripe: '#ffffff',
      stripe2: stripe,
      tinsel: [stripe, '#ffffff', lightenHex(hex, 0.6)],
      glow: hex,
      cap: darkenHex(hex, 0.16),
    };
  }
  if (scheme === 'gold') {
    return {
      scheme,
      base: hex,
      stripe: '#e8142f',
      stripe2: lightenHex(hex, 0.5),
      tinsel: ['#ffffff', '#e8142f', lightenHex(hex, 0.55)],
      glow: '#ffb703',
      cap: darkenHex(hex, 0.12),
    };
  }
  if (scheme === 'tinsel') {
    return {
      scheme,
      base: hex,
      stripe: '#ffd166',
      stripe2: lightenHex(hex, 0.35),
      tinsel: ['#ffd166', '#fff3b0', lightenHex(hex, 0.4)],
      glow: '#3ddc84',
      cap: darkenHex(hex, 0.1),
    };
  }
  if (scheme === 'snow') {
    return {
      scheme,
      base: hex,
      stripe: '#eaf6ff',
      stripe2: lightenHex(hex, 0.42),
      tinsel: ['#ffffff', '#cfe9ff', lightenHex(hex, 0.35)],
      glow: '#8fe8ff',
      cap: darkenHex(hex, 0.06),
    };
  }
  return {
    scheme,
    base: hex,
    stripe: '#ffd166',
    stripe2: lightenHex(hex, 0.35),
    tinsel: ['#ffd166', '#fff3b0', lightenHex(hex, 0.4)],
    glow: hex,
    cap: darkenHex(hex, 0.1),
  };
}

/** Романтичная палитра в точном цвете змейки (перелив + сердечки). */
function lovePalette(worm) {
  const hex = wormColorHex(worm, '#ff5fa2');
  return {
    deep: darkenHex(hex, 0.36),
    base: hex,
    light: lightenHex(hex, 0.4),
    pale: lightenHex(hex, 0.78),
    outline: darkenHex(hex, 0.66),
  };
}

/** Металл «Золотой дракон» в точном цвете змейки. */
function goldPalette(worm) {
  const hex = wormColorHex(worm, '#ffcf3f');
  return {
    light: lightenHex(hex, 0.58),
    base: hex,
    mid: darkenHex(hex, 0.2),
    deep: darkenHex(hex, 0.5),
    rim: lightenHex(hex, 0.84),
  };
}

/** Цвет скина (для подсветки карточек и превью). */
export function getSkinThemeColor(skinId) {
  return SKIN_THEMES[skinId] || SKIN_THEMES.neon;
}

/* ---------- Отрисовка: тело ---------- */

/**
 * В «плоском» режиме (visual.flatGlow) неоновое свечение тела рисует js/game.js
 * дешёвыми слоями линии, поэтому дорогое размытие теней в скинах отключается.
 * Обёртка игнорирует shadowBlur/shadowColor, остальное проксирует как есть.
 */
const flatShadowWrappers = new WeakMap();

function flatShadowCtx(ctx) {
  const cached = flatShadowWrappers.get(ctx);
  if (cached) return cached;
  const bound = new Map();
  const wrapper = new Proxy(ctx, {
    get(target, prop) {
      const value = target[prop];
      if (typeof value !== 'function') return value;
      let fn = bound.get(prop);
      if (!fn) {
        fn = value.bind(target);
        bound.set(prop, fn);
      }
      return fn;
    },
    set(target, prop, value) {
      if (prop === 'shadowBlur') { target.shadowBlur = 0; return true; }
      if (prop === 'shadowColor') { target.shadowColor = 'transparent'; return true; }
      target[prop] = value;
      return true;
    },
  });
  flatShadowWrappers.set(ctx, wrapper);
  return wrapper;
}

/**
 * Рисует тело змейки в выбранном скине. Вызывается из js/game.js вместо
 * прежней неоновой линии; тёмный контур и ледяная корка остаются за игрой.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} skinId
 * @param {{id:number,color:string}} worm
 * @param {{x:number,y:number}[]} pts — точки тела в экранных координатах (голова первая)
 * @param {number} cell — размер клетки поля
 * @param {{bodyGlow?:number,sleeping?:boolean,moving?:boolean,time?:number}} visual
 */
export function drawSkinBody(ctx, skinId, worm, pts, cell, visual) {
  if (!ctx || !pts || pts.length === 0) return;
  if (visual && visual.flatGlow) ctx = flatShadowCtx(ctx);

  const v = visual || {};
  const bodyGlow = Math.max(Number(v.bodyGlow) || 6, 3);
  const sleeping = !!v.sleeping;
  const moving = !!v.moving;
  const time = Number(v.time) || 0;
  const alpha = sleeping ? 0.88 : 0.98;

  switch (skinId) {
    case 'newyear':
      drawNewYearBody(ctx, worm, pts, cell, bodyGlow, alpha, time);
      break;
    case 'love':
      drawLoveBody(ctx, worm, pts, cell, bodyGlow, alpha, time, moving);
      break;
    case 'gems':
      drawGemsBody(ctx, worm, pts, cell, bodyGlow, alpha, time);
      break;
    case 'gold':
      drawGoldBody(ctx, worm, pts, cell, bodyGlow, alpha, moving, time);
      break;
    default:
      drawNeonBody(ctx, worm, pts, cell, bodyGlow, alpha);
      break;
  }
}

function drawNeonBody(ctx, worm, pts, cell, bodyGlow, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.strokeStyle = worm.color || SKIN_THEMES.neon;
  ctx.lineWidth = cell * 0.66;
  ctx.shadowColor = worm.color || SKIN_THEMES.neon;
  ctx.shadowBlur = bodyGlow;
  trace(ctx, pts);
  ctx.stroke();

  // блик сверху сквозь тело
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = cell * 0.16;
  trace(ctx, pts);
  ctx.stroke();

  // деления на сегменты
  ctx.fillStyle = 'rgba(8,12,18,0.24)';
  for (let i = 1; i < pts.length - 1; i += 1) {
    ctx.beginPath();
    ctx.arc(pts[i].x, pts[i].y, cell * 0.17, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawNewYearBody(ctx, worm, pts, cell, bodyGlow, alpha, time) {
  const pal = newYearPalette(worm);
  const seed = wormHash(worm);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // основа тела в цвете змейки (у каждой свой праздничный вариант)
  ctx.strokeStyle = pal.base;
  ctx.lineWidth = cell * 0.64;
  ctx.shadowColor = pal.glow || pal.stripe;
  ctx.shadowBlur = bodyGlow;
  trace(ctx, pts);
  ctx.stroke();

  ctx.shadowBlur = 0;
  const step = cell < 16 ? 2 : 1;

  if (pal.scheme === 'candy') {
    // красно-белый (в цвете змейки) леденец: спиральные полосы
    ctx.lineCap = 'butt';
    for (let i = 0; i < pts.length; i += step) {
      const ang = segmentAngle(pts, i) + Math.PI / 2 + 0.55;
      const bx = Math.cos(ang);
      const by = Math.sin(ang);
      const band = cell * 0.34;
      const p = pts[i];
      ctx.strokeStyle = i % 2 === 0 ? pal.stripe : pal.stripe2;
      ctx.lineWidth = Math.max(1.4, cell * 0.24);
      ctx.beginPath();
      ctx.moveTo(p.x - bx * band, p.y - by * band);
      ctx.lineTo(p.x + bx * band, p.y + by * band);
      ctx.stroke();
    }
  } else {
    // обвитая пушистая мишура: нить наискось через тело + комочки по краям
    for (let i = 0; i < pts.length; i += step) {
      const ang = segmentAngle(pts, i);
      const dx = Math.cos(ang);
      const dy = Math.sin(ang);
      const px = -dy;
      const py = dx;
      const side = i % 2 === 0 ? 1 : -1;
      const wob = Math.sin(time * 2.6 + (seed % 17) * 0.3 + i * 0.8) * 0.06;
      const reach = cell * (0.34 + wob);
      const p = pts[i];
      const colorA = pal.tinsel[i % pal.tinsel.length];
      const colorB = pal.tinsel[(i + 1) % pal.tinsel.length];

      ctx.strokeStyle = colorA;
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1.2, cell * 0.1);
      ctx.beginPath();
      ctx.moveTo(
        p.x - px * reach * side - dx * cell * 0.12,
        p.y - py * reach * side - dy * cell * 0.12
      );
      ctx.lineTo(
        p.x + px * reach * side + dx * cell * 0.12,
        p.y + py * reach * side + dy * cell * 0.12
      );
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.fillStyle = colorB;
      for (let k = -1; k <= 1; k += 1) {
        const fx = p.x + px * reach * side + dx * cell * 0.12 + px * cell * 0.06 * k;
        const fy = p.y + py * reach * side + dy * cell * 0.12 + py * cell * 0.06 * k;
        ctx.beginPath();
        ctx.arc(fx, fy, Math.max(1, cell * 0.085), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = colorA;
      ctx.beginPath();
      ctx.arc(
        p.x - px * reach * side - dx * cell * 0.12,
        p.y - py * reach * side - dy * cell * 0.12,
        Math.max(1, cell * 0.075),
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  }

  // блик по хребту
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.42)';
  ctx.lineWidth = Math.max(1, cell * 0.1);
  trace(ctx, pts);
  ctx.stroke();
  ctx.restore();
}

function drawLoveBody(ctx, worm, pts, cell, bodyGlow, alpha, time, moving) {
  const pal = lovePalette(worm);
  const seed = wormHash(worm);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const glow = bodyGlow * (moving ? 1.2 : 1.05);
  ctx.strokeStyle = pal.deep;
  ctx.lineWidth = cell * 0.7;
  ctx.shadowColor = pal.base;
  ctx.shadowBlur = glow;
  trace(ctx, pts);
  ctx.stroke();

  // романтичный перелив: у каждой змейки свой оттенок из её цвета
  ctx.shadowBlur = 0;
  let minX = pts[0].x;
  let maxX = pts[0].x;
  let minY = pts[0].y;
  let maxY = pts[0].y;
  for (let i = 1; i < pts.length; i += 1) {
    minX = Math.min(minX, pts[i].x);
    maxX = Math.max(maxX, pts[i].x);
    minY = Math.min(minY, pts[i].y);
    maxY = Math.max(maxY, pts[i].y);
  }
  const grad = ctx.createLinearGradient(minX, minY, maxX || minX + cell, maxY || minY + cell);
  grad.addColorStop(0, pal.light);
  grad.addColorStop(0.5, pal.base);
  grad.addColorStop(1, pal.deep);
  ctx.strokeStyle = grad;
  ctx.lineWidth = cell * 0.46;
  trace(ctx, pts);
  ctx.stroke();

  // блик
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = Math.max(1, cell * 0.11);
  trace(ctx, pts);
  ctx.stroke();

  // контрастные сердечки вдоль спинки (белые с тёмной окантовкой)
  const step = cell < 16 ? 2 : 1;
  for (let i = 1; i < pts.length; i += step) {
    const p = pts[i];
    const ang = segmentAngle(pts, i);
    const px = -Math.sin(ang);
    const py = Math.cos(ang);
    const side = i % 2 === 0 ? 1 : -1;
    const pulse = 1 + Math.sin(time * 3 + i * 0.9 + (seed % 11)) * 0.14;
    const size = cell * (i % 2 ? 0.16 : 0.13) * pulse;
    const hx = p.x + px * cell * 0.06 * side;
    const hy = p.y + py * cell * 0.06 * side;

    ctx.fillStyle = '#ffffff';
    heartPath(ctx, hx, hy, size);
    ctx.fill();
    ctx.strokeStyle = pal.outline;
    ctx.lineWidth = Math.max(0.8, cell * 0.035);
    ctx.stroke();
  }
  ctx.restore();
}

function drawGemsBody(ctx, worm, pts, cell, bodyGlow, alpha, time) {
  const gem = gemPalette(worm);
  const seed = wormHash(worm);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // тёмная «нить», на которой держатся кристаллы
  ctx.strokeStyle = gem.dark;
  ctx.lineWidth = cell * 0.46;
  trace(ctx, pts);
  ctx.stroke();

  ctx.strokeStyle = hexToRgba(gem.light, 0.28);
  ctx.lineWidth = Math.max(1, cell * 0.08);
  trace(ctx, pts);
  ctx.stroke();

  // каждый сегмент — огранённый ромб того же камня, что и вся змейка
  const step = cell < 12 ? 2 : 1;
  for (let i = 0; i < pts.length; i += step) {
    const tail = i === pts.length - 1;
    const r = cell * (tail ? 0.3 : 0.42);
    const ang = segmentAngle(pts, i) + Math.PI / 2;
    drawGemSegment(ctx, pts[i].x, pts[i].y, r, gem, ang, seed + i * 13, time + i * 0.35, bodyGlow);
  }
  ctx.restore();
}

/**
 * Гранёный ромб-кристалл с внутренними гранями и ярким белым бликом.
 * Поворот зависит только от worm.color (seed), поэтому при перерисовке
 * камень не «дрожит» и у спящих змеек остаётся тем же.
 */
function drawGemSegment(ctx, x, y, r, gem, angle, seed, time, glow) {
  const wob = Math.sin(time * 0.9 + (seed % 360) * 0.05) * 0.05;
  const tilt = (((seed >> 3) % 5) - 2) * 0.05;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((angle || 0) + wob + tilt);

  ctx.shadowColor = gem.base;
  ctx.shadowBlur = Math.max(4, Math.min(glow || 6, r * 1.2));

  // ромб
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(r * 0.8, 0);
  ctx.lineTo(0, r);
  ctx.lineTo(-r * 0.8, 0);
  ctx.closePath();
  const grad = ctx.createLinearGradient(-r, -r, r, r);
  grad.addColorStop(0, gem.light);
  grad.addColorStop(0.45, gem.base);
  grad.addColorStop(1, gem.dark);
  ctx.fillStyle = grad;
  ctx.fill();

  // внутренние грани-диагонали
  ctx.shadowBlur = 0;
  ctx.strokeStyle = hexToRgba(gem.rim, 0.75);
  ctx.lineWidth = Math.max(0.8, r * 0.08);
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(0, r);
  ctx.moveTo(-r * 0.8, 0);
  ctx.lineTo(r * 0.8, 0);
  ctx.stroke();

  // светлая верхняя грань
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(r * 0.8, 0);
  ctx.lineTo(0, r * 0.04);
  ctx.lineTo(-r * 0.8, 0);
  ctx.closePath();
  ctx.fill();

  // тёмная нижняя грань
  ctx.fillStyle = hexToRgba(gem.dark, 0.35);
  ctx.beginPath();
  ctx.moveTo(-r * 0.8, 0);
  ctx.lineTo(0, r);
  ctx.lineTo(r * 0.8, 0);
  ctx.lineTo(0, r * 0.04);
  ctx.closePath();
  ctx.fill();

  // чёткий светлый контур камня
  ctx.strokeStyle = hexToRgba(gem.rim, 0.9);
  ctx.lineWidth = Math.max(0.8, r * 0.06);
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(r * 0.8, 0);
  ctx.lineTo(0, r);
  ctx.lineTo(-r * 0.8, 0);
  ctx.closePath();
  ctx.stroke();

  // яркий белый блик
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(-r * 0.22, -r * 0.32, Math.max(1, r * 0.16), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/* ---------- Отрисовка: голова ---------- */

/**
 * Рисует голову змейки в выбранном скине. Тёмная кайма, глаза, белая стрелка
 * направления, ледяная корка и прочие игровые состояния рисуются в js/game.js
 * поверх — поэтому они остаются читаемыми при любом скине.
 */
export function drawSkinHead(ctx, skinId, worm, head, dir, perp, cell, visual) {
  if (!ctx || !head || !dir || !perp) return;
  if (visual && visual.flatGlow) ctx = flatShadowCtx(ctx);

  const v = visual || {};
  const headGlow = Math.max(Number(v.headGlow) || 5, 3);
  const sleeping = !!v.sleeping;
  const time = Number(v.time) || 0;
  const alpha = sleeping ? 0.9 : 1;

  switch (skinId) {
    case 'newyear':
      drawNewYearHead(ctx, worm, head, dir, perp, cell, headGlow, alpha);
      break;
    case 'love':
      drawLoveHead(ctx, worm, head, dir, perp, cell, headGlow, alpha, time);
      break;
    case 'gems':
      drawGemsHead(ctx, worm, head, dir, cell, headGlow, time);
      break;
    case 'gold':
      drawGoldHead(ctx, worm, head, dir, perp, cell, headGlow, alpha, time);
      break;
    default:
      drawNeonHead(ctx, worm, head, cell, headGlow, alpha);
      break;
  }
}

function drawHeadRing(ctx, head, cell) {
  ctx.fillStyle = 'rgba(7, 11, 17, 0.95)';
  ctx.beginPath();
  ctx.arc(head.x, head.y, cell * 0.46, 0, Math.PI * 2);
  ctx.fill();
}

function drawNeonHead(ctx, worm, head, cell, headGlow, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  drawHeadRing(ctx, head, cell);
  ctx.shadowColor = worm.color || SKIN_THEMES.neon;
  ctx.shadowBlur = headGlow;
  ctx.fillStyle = worm.color || SKIN_THEMES.neon;
  ctx.beginPath();
  ctx.arc(head.x, head.y, cell * 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawNewYearHead(ctx, worm, head, dir, perp, cell, headGlow, alpha, time) {
  const pal = newYearPalette(worm);
  ctx.save();
  ctx.globalAlpha = alpha;
  drawHeadRing(ctx, head, cell);

  // шар в цвете змейки (каждая — свой праздничный вариант)
  ctx.shadowColor = pal.glow || pal.stripe;
  ctx.shadowBlur = headGlow;
  ctx.fillStyle = pal.cap;
  ctx.beginPath();
  ctx.arc(head.x, head.y, cell * 0.4, 0, Math.PI * 2);
  ctx.fill();

  // светлая спираль на шаре
  ctx.shadowBlur = 0;
  ctx.strokeStyle = pal.stripe2;
  ctx.lineWidth = Math.max(1.2, cell * 0.09);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(head.x, head.y, cell * 0.26, Math.PI * 0.15, Math.PI * 1.15);
  ctx.stroke();

  // блик на макушке
  ctx.fillStyle = 'rgba(255,255,255,0.42)';
  ctx.beginPath();
  ctx.arc(head.x - perp.x * cell * 0.13 - dir.x * cell * 0.1,
    head.y - perp.y * cell * 0.13 - dir.y * cell * 0.1,
    Math.max(1.2, cell * 0.11), 0, Math.PI * 2);
  ctx.fill();

  // белая опушка у затылка
  const backAng = Math.atan2(-dir.y, -dir.x);
  ctx.strokeStyle = '#f8fbff';
  ctx.lineWidth = Math.max(1.6, cell * 0.09);
  ctx.beginPath();
  ctx.arc(head.x, head.y, cell * 0.33, backAng - 1.15, backAng + 1.15);
  ctx.stroke();

  // колпак Санты в тон змейки (уходит назад, не закрывая глаза и стрелку)
  const baseX = head.x - dir.x * cell * 0.04;
  const baseY = head.y - dir.y * cell * 0.04;
  const tipX = head.x - dir.x * cell * 0.72;
  const tipY = head.y - dir.y * cell * 0.72;
  ctx.fillStyle = pal.cap;
  ctx.shadowColor = pal.stripe;
  ctx.shadowBlur = Math.max(3, cell * 0.35);
  ctx.beginPath();
  ctx.moveTo(baseX + perp.x * cell * 0.26, baseY + perp.y * cell * 0.26);
  ctx.quadraticCurveTo(
    tipX + perp.x * cell * 0.1,
    tipY + perp.y * cell * 0.1,
    tipX,
    tipY
  );
  ctx.quadraticCurveTo(
    tipX - perp.x * cell * 0.1,
    tipY - perp.y * cell * 0.1,
    baseX - perp.x * cell * 0.26,
    baseY - perp.y * cell * 0.26
  );
  ctx.closePath();
  ctx.fill();

  // тёмная обводка колпака — видно даже на светлых оттенках
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(7,11,17,0.5)';
  ctx.lineWidth = Math.max(0.8, cell * 0.04);
  ctx.stroke();

  // полоска-подкладка у основания колпака
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1.4, cell * 0.07);
  ctx.beginPath();
  ctx.moveTo(baseX + perp.x * cell * 0.25, baseY + perp.y * cell * 0.25);
  ctx.lineTo(baseX - perp.x * cell * 0.25, baseY - perp.y * cell * 0.25);
  ctx.stroke();

  // белый помпон, слегка покачивается
  const swing = Math.sin(time * 2.2) * cell * 0.03;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(tipX + perp.x * swing, tipY + perp.y * swing, Math.max(1.6, cell * 0.13), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawLoveHead(ctx, worm, head, dir, perp, cell, headGlow, alpha, time) {
  const pal = lovePalette(worm);
  ctx.save();
  ctx.globalAlpha = alpha;
  drawHeadRing(ctx, head, cell);

  ctx.shadowColor = pal.base;
  ctx.shadowBlur = headGlow * 1.15;
  const grad = ctx.createRadialGradient(
    head.x - cell * 0.12,
    head.y - cell * 0.12,
    cell * 0.05,
    head.x,
    head.y,
    cell * 0.42
  );
  grad.addColorStop(0, pal.pale);
  grad.addColorStop(0.55, pal.base);
  grad.addColorStop(1, pal.deep);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(head.x, head.y, cell * 0.4, 0, Math.PI * 2);
  ctx.fill();

  // сердечко на затылке — контрастное, с тёмной окантовкой
  const hx = head.x - dir.x * cell * 0.26;
  const hy = head.y - dir.y * cell * 0.26;
  const beat = 1 + Math.sin(time * 2.6) * 0.08;
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffffff';
  heartPath(ctx, hx, hy, cell * 0.15 * beat);
  ctx.fill();
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = Math.max(0.8, cell * 0.035);
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.arc(head.x - perp.x * cell * 0.13 - dir.x * cell * 0.08,
    head.y - perp.y * cell * 0.13 - dir.y * cell * 0.08,
    Math.max(1.2, cell * 0.1), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawGemsHead(ctx, worm, head, dir, cell, headGlow, time) {
  const gem = gemPalette(worm);
  const ang = Math.atan2(dir.y, dir.x) + Math.PI / 2;
  ctx.save();
  drawHeadRing(ctx, head, cell);
  drawGemSegment(ctx, head.x, head.y, cell * 0.44, gem, ang, wormHash(worm), time, headGlow * 1.2);
  ctx.restore();
}

function drawGoldHead(ctx, worm, head, dir, perp, cell, headGlow, alpha, time) {
  const pal = goldPalette(worm);
  ctx.save();
  ctx.globalAlpha = alpha;
  drawHeadRing(ctx, head, cell);

  ctx.shadowColor = pal.base;
  ctx.shadowBlur = headGlow * 1.25;
  const grad = ctx.createRadialGradient(
    head.x - cell * 0.12,
    head.y - cell * 0.14,
    cell * 0.05,
    head.x,
    head.y,
    cell * 0.42
  );
  grad.addColorStop(0, pal.light);
  grad.addColorStop(0.5, pal.base);
  grad.addColorStop(1, pal.deep);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(head.x, head.y, cell * 0.4, 0, Math.PI * 2);
  ctx.fill();

  // металлическое кольцо-ободок
  ctx.shadowBlur = 0;
  ctx.strokeStyle = hexToRgba(pal.rim, 0.85);
  ctx.lineWidth = Math.max(1, cell * 0.05);
  ctx.beginPath();
  ctx.arc(head.x, head.y, cell * 0.36, 0, Math.PI * 2);
  ctx.stroke();

  // блик-полумесяц
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.beginPath();
  ctx.arc(
    head.x - perp.x * cell * 0.14 - dir.x * cell * 0.1,
    head.y - perp.y * cell * 0.14 - dir.y * cell * 0.1,
    Math.max(1.1, cell * 0.1),
    0,
    Math.PI * 2
  );
  ctx.fill();

  // маленькая искра, мерцающая на голове
  const blink = 0.55 + Math.sin(time * 4) * 0.35;
  if (blink > 0.3) {
    ctx.shadowColor = '#fff2b8';
    ctx.shadowBlur = Math.max(2, cell * 0.3);
    drawSparkle(ctx, head.x + dir.x * cell * 0.12, head.y + dir.y * cell * 0.12, cell * 0.12, blink);
  }
  ctx.restore();
}

function drawGoldBody(ctx, worm, pts, cell, bodyGlow, alpha, moving, time) {
  const pal = goldPalette(worm);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // тёмная металлическая основа с сиянием
  ctx.strokeStyle = pal.deep;
  ctx.lineWidth = cell * 0.7;
  ctx.shadowColor = pal.base;
  ctx.shadowBlur = bodyGlow * (moving ? 1.35 : 1.2);
  trace(ctx, pts);
  ctx.stroke();

  // переливающийся металл поверх (у каждой змейки свой сплав)
  ctx.shadowBlur = 0;
  let minX = pts[0].x;
  let maxX = pts[0].x;
  let minY = pts[0].y;
  let maxY = pts[0].y;
  for (let i = 1; i < pts.length; i += 1) {
    minX = Math.min(minX, pts[i].x);
    maxX = Math.max(maxX, pts[i].x);
    minY = Math.min(minY, pts[i].y);
    maxY = Math.max(maxY, pts[i].y);
  }
  const grad = ctx.createLinearGradient(minX, minY, maxX || minX + cell, maxY || minY + cell);
  grad.addColorStop(0, pal.light);
  grad.addColorStop(0.35, pal.base);
  grad.addColorStop(0.7, pal.mid);
  grad.addColorStop(1, pal.light);
  ctx.strokeStyle = grad;
  ctx.lineWidth = cell * 0.52;
  trace(ctx, pts);
  ctx.stroke();

  // яркий блик по хребту
  ctx.strokeStyle = hexToRgba(pal.rim, 0.8);
  ctx.lineWidth = Math.max(1, cell * 0.12);
  trace(ctx, pts);
  ctx.stroke();

  // чешуйки: ряд выпуклых дуг, повёрнутых по направлению тела
  const step = cell < 16 ? 2 : 1;
  for (let i = 1; i < pts.length; i += step) {
    const p = pts[i];
    const ang = segmentAngle(pts, i);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(ang);
    const r = cell * 0.22;
    ctx.strokeStyle = hexToRgba(pal.deep, 0.55);
    ctx.lineWidth = Math.max(0.8, cell * 0.045);
    ctx.beginPath();
    ctx.arc(0, 0, r, -Math.PI * 0.62, Math.PI * 0.62);
    ctx.stroke();
    ctx.strokeStyle = hexToRgba(pal.rim, 0.55);
    ctx.lineWidth = Math.max(0.6, cell * 0.035);
    ctx.beginPath();
    ctx.arc(0, -Math.max(1, cell * 0.04), r, -Math.PI * 0.55, Math.PI * 0.55);
    ctx.stroke();
    ctx.restore();
  }

  // металлические искры-блики
  for (let i = 2; i < pts.length; i += step * 3) {
    const twinkle = 0.65 + Math.sin(time * 3.4 + i) * 0.3;
    if (twinkle < 0.4) continue;
    ctx.shadowColor = pal.light;
    ctx.shadowBlur = Math.max(2, cell * 0.26);
    drawSparkle(ctx, pts[i].x, pts[i].y, cell * 0.15, twinkle);
  }
  ctx.restore();
}

/* ---------- Мини-превью для карточек магазина ---------- */

const previewDpr = new WeakMap();

/** Подгоняет пиксельный размер canvas под его CSS-размер (без сброса каждый кадр). */
function fitPreviewCanvas(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const rect = canvas.getBoundingClientRect();
  const cssW = Math.max(1, Math.round(rect.width || canvas.clientWidth || 160));
  const cssH = Math.max(1, Math.round(rect.height || canvas.clientHeight || 64));
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const needW = Math.round(cssW * dpr);
  const needH = Math.round(cssH * dpr);

  if (canvas.width !== needW || canvas.height !== needH) {
    canvas.width = needW;
    canvas.height = needH;
  }
  previewDpr.set(canvas, dpr);
  return { ctx, w: cssW, h: cssH, dpr };
}

/**
 * Рисует живую мини-змейку в выбранном скине на canvas карточки магазина.
 * Одну и ту же функцию использует и игровое поле, поэтому превью совпадает
 * с игрой.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {string} skinId
 * @param {number} timeSec — время в секундах (для анимации)
 */
export function drawSkinPreview(canvas, skinId, timeSec) {
  if (!canvas) return;
  const meta = fitPreviewCanvas(canvas);
  if (!meta) return;

  const ctx = meta.ctx;
  const w = meta.w;
  const h = meta.h;

  ctx.setTransform(meta.dpr, 0, 0, meta.dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const t = Number(timeSec) || 0;
  const accent = getSkinThemeColor(skinId);

  // мягкое свечение позади змейки
  const halo = ctx.createRadialGradient(
    w * 0.58,
    h * 0.58,
    2,
    w * 0.58,
    h * 0.58,
    Math.max(w, h) * 0.55
  );
  halo.addColorStop(0, hexToRgba(accent, 0.18));
  halo.addColorStop(1, hexToRgba(accent, 0));
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, w, h);

  const cell = Math.max(7, Math.min(h * 0.5, w / 9.5));
  const count = 5;
  const headX = w * 0.6;
  const headY = h * 0.54;
  const pts = [];
  for (let i = 0; i < count; i += 1) {
    pts.push({
      x: headX - i * cell * 0.92,
      y: headY + Math.sin(t * 2.4 - i * 0.85) * cell * 0.14,
    });
  }

  const dir = { x: 1, y: 0 };
  const perp = { x: 0, y: 1 };
  const fakeWorm = { id: 3, color: accent };
  const visual = {
    bodyGlow: Math.max(5, cell * 0.55),
    headGlow: Math.max(4, cell * 0.45),
    sleeping: false,
    moving: true,
    time: t,
  };

  // тёмный контур тела — как на игровом поле
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(7,11,17,0.9)';
  ctx.lineWidth = cell * 0.8;
  trace(ctx, pts);
  ctx.stroke();
  ctx.restore();

  drawSkinBody(ctx, skinId, fakeWorm, pts, cell, visual);
  drawSkinHead(ctx, skinId, fakeWorm, pts[0], dir, perp, cell, visual);

  // глазки (у «Влюблённых» — сердечки)
  const head = pts[0];
  const eyeR = Math.max(1.2, cell * 0.13);
  const forward = cell * 0.15;
  const side = cell * 0.17;
  const heartEyes = skinHeartEyes(skinId);

  for (let s = -1; s <= 1; s += 2) {
    const ex = head.x + dir.x * forward + perp.x * side * s;
    const ey = head.y + dir.y * forward + perp.y * side * s;

    if (heartEyes) {
      drawLoveHeart(ctx, ex, ey, eyeR * 1.2, '#ffffff');
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ex, ey, eyeR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#111722';
      ctx.beginPath();
      ctx.arc(ex + dir.x * eyeR * 0.35, ey + dir.y * eyeR * 0.35, eyeR * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
