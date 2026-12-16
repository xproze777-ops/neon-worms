/**
 * js/vk.js — универсальный адаптер платформы: GamePush SDK + локальный fallback.
 *
 * Экспорт:
 *   initVK()          — дождаться GamePush, прочитать облако и объединить с localStorage
 *   isVKReady()       — готов ли адаптер к работе с облаком
 *   saveProgress(level) — сохранить достигнутый уровень (localStorage + облако)
 *   loadProgress()    — загрузить уровень (localStorage, уже объединён с облаком)
 *   saveMaxUnlockedLevel(level) — сохранить максимальный открытый уровень
 *   loadMaxUnlockedLevel() — загрузить максимальный открытый уровень (0 — нет сохранения)
 *   resetProgress()   — очистить прогресс и записать 1-й уровень (утилита, в UI не используется)
 *   loadDailyDate()   — дата последнего пройденного «Уровня дня» (YYYYMMDD)
 *   saveDailyDate(seed) — сохранить дату «Уровня дня» (localStorage + облако)
 *   loadBestTimes()   — личные рекорды времени по уровням
 *   saveBestTime(level, seconds) — сохранить рекорд уровня (только если он лучше)
 *   showLeaderBoard(level) — открыть таблицу лидеров GamePush (gp.leaderboard.open)
 *   loadSkinsProgress() — загрузить прогресс скинов
 *   loadSkinsProgressRemote() — прогресс скинов из облака (объединение устройств)
 *   saveSkinsProgress(state) — сохранить прогресс скинов (localStorage + облако)
 *   loadBoosters()    — заряды бустеров и таймеры восстановления
 *   loadBoostersRemote() — заряды бустеров из облака (объединение устройств)
 *   saveBoosters(payload) — сохранить заряды бустеров (localStorage + облако)
 *   saveSoundPreference(muted) — сохранить настройку звука (входит в облачное сохранение)
 *   showRewardedAd()  — Rewarded-реклама (gp.ads.showRewardedVideo)
 *   showInterstitialAd() — Interstitial-реклама (gp.ads.showFullscreen)
 *   getRivalNames()   — ники «соперников» в мини-топе (по текущему языку)
 *
 * Облако GamePush: весь прогресс пишется одним JSON в поле игрока 'saveData',
 * счёт — в 'score', затем gp.player.sync(). При запуске читается
 * gp.player.get('saveData') и объединяется с localStorage (приоритет у более
 * высокого maxUnlockedLevel). Без GamePush всё работает на localStorage,
 * а реклама включается в безопасном тестовом режиме.
 */

import { getLang } from './i18n.js';

const LOCAL_KEY = 'gusw_progress';
const LOCAL_MAX_KEY = 'gusw_max_level';
const LOCAL_SKINS_KEY = 'gusw_skins';
const LOCAL_DAILY_KEY = 'gusw_daily_date';
const LOCAL_BEST_TIMES_KEY = 'gusw_best_times';
const LOCAL_BOOSTERS_KEY = 'gusw_boosters';
const LOCAL_SOUND_KEY = 'gusw_sound';
const DEFAULT_LEVEL = 1;
const GP_WAIT_TIMEOUT = 6000;        // сколько ждём загрузку SDK при старте
const PLAYER_READY_TIMEOUT = 6000;   // сколько ждём gp.player.ready
const STORAGE_TIMEOUT = 5000;
const AD_TIMEOUT = 60000;            // максимум ожидания показа рекламы
const FAKE_AD_DELAY = 1000;          // тестовый просмотр рекламы без GamePush
const PUSH_DEBOUNCE = 250;           // склейка частых сохранений в одно облачное
const SAVE_DATA_KEY = 'saveData';
const SAVE_SCORE_KEY = 'score';
const SAVE_BEST_KEY = 'bestTimes';   // рекорды времени — отдельным компактным полем
const MAX_BOOSTER_CHARGES = 2;
const BOOSTER_IDS = ['hint', 'net', 'flip'];
// 1 января 2100 — защита от мусора в сохранении
const MAX_REGEN_START = 4102444800000;
const MAX_BEST_TIME = 86400;         // сутки: защита от мусора в сохранении

// ники «соперников» в мини-топе лучшего времени на экране победы
const RIVAL_NAMES_RU = [
  'НеоНчик', 'Гусеница228', 'ZmeiKing', 'ЛюсяПолзуся', 'КиберЧервь',
  'МаксимПузо', 'Неон-Ниндзя', 'УлиткаX', 'СлизеньПро', 'МиссКлубок',
];
const RIVAL_NAMES_EN = [
  'Alex K.', 'Maria S.', 'David W.', 'Emma R.', 'Liam T.',
  'Sophia M.', 'Daniel P.', 'Olivia B.', 'James C.', 'Mia L.',
];

/** Ники соперников для Топ-3: английские при языке en, русские при ru. */
export function getRivalNames() {
  return (getLang() === 'en' ? RIVAL_NAMES_EN : RIVAL_NAMES_RU).slice();
}

let gpRef = null;            // экземпляр GamePush
let gpMissing = false;       // SDK так и не загрузился — не ждём заново
let gpWaitPromise = null;
let playerReady = false;
let initPromise = null;
let initSettled = false;     // первый запуск initVK уже завершился
let initialized = false;     // GamePush готов: реклама, облако, лидерборд
let readyNotified = false;   // событие vk:ready уже отправлено в js/main.js
let remoteSave = null;       // последнее облачное сохранение (объединённый снимок)
let pushTimer = 0;
let pushResolvers = [];

/** Оборачивает промис таймаутом, чтобы игра не зависала вне ВКонтакте. */
function withTimeout(promise, ms, fallback) {
  return new Promise((resolve) => {
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      resolve(fallback);
    }, ms);

    Promise.resolve(promise)
      .then((value) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(value);
      })
      .catch((error) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        console.warn('[vk] запрос не выполнен:', error);
        resolve(fallback);
      });
  });
}

/** Приводит уровень к корректному целому числу ≥ 1. */
function normalizeLevel(level) {
  const n = Math.floor(Number(level));
  return Number.isFinite(n) && n >= DEFAULT_LEVEL ? n : DEFAULT_LEVEL;
}

/** Приводит сохранённый максимум к целому ≥ 1 (0 — сохранения нет). */
function normalizeMaxLevel(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= DEFAULT_LEVEL ? n : 0;
}

/** Приводит дату-награду к виду YYYYMMDD (иначе 0). */
function normalizeDateSeed(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= 20000101 && n <= 29991231 ? n : 0;
}

/**
 * Приводит объект рекордов к виду { "1": 12.3, "2": 45.6 }.
 * Ключ — номер уровня, значение — секунды с точностью до 0.1.
 */
function normalizeBestTimes(value) {
  const result = {};
  if (!value || typeof value !== 'object') return result;
  const keys = Object.keys(value);
  for (let i = 0; i < keys.length; i += 1) {
    const level = Math.floor(Number(keys[i]));
    const seconds = Number(value[keys[i]]);
    if (!Number.isFinite(level) || level < DEFAULT_LEVEL) continue;
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > MAX_BEST_TIME) continue;
    result[String(level)] = Math.round(seconds * 10) / 10;
  }
  return result;
}

/** Безопасно читает JSON-объект из localStorage. */
function readLocalJson(key) {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null || raw === '') return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (error) {
    console.warn('[vk] не удалось прочитать JSON из localStorage:', error);
    return null;
  }
}

function writeLocalJson(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.warn('[vk] не удалось сохранить JSON в localStorage:', error);
    return false;
  }
}

function parseJsonValue(raw) {
  if (raw && typeof raw === 'object') return raw;
  if (typeof raw !== 'string' || raw === '') return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (error) {
    console.warn('[vk] не удалось разобрать JSON из сохранения:', error);
    return null;
  }
}

/** Экземпляр GamePush, если SDK уже загрузился (иначе null). */
function readGP() {
  if (typeof window === 'undefined') return null;
  const instance = window.__gpInstance || window.gp || null;
  return instance && typeof instance === 'object' ? instance : null;
}

/** Ждёт загрузку GamePush SDK (колбэк onGPInit → событие gp-ready). */
function waitForGP() {
  if (gpRef) return Promise.resolve(gpRef);
  if (gpMissing) return Promise.resolve(null);
  if (gpWaitPromise) return gpWaitPromise;

  gpWaitPromise = new Promise((resolve) => {
    const existing = readGP();
    if (existing) {
      gpRef = existing;
      gpWaitPromise = null;
      resolve(existing);
      return;
    }

    let settled = false;
    let timer = 0;
    const finish = (instance) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('gp-ready', onReady);
      clearTimeout(timer);
      gpWaitPromise = null;
      if (instance) {
        gpRef = instance;
        gpMissing = false;
      } else {
        gpMissing = true;
      }
      resolve(instance || null);
    };
    const onReady = (event) => finish((event && event.detail) || readGP());
    window.addEventListener('gp-ready', onReady);
    timer = setTimeout(() => finish(readGP()), GP_WAIT_TIMEOUT);
  });

  return gpWaitPromise;
}

/** Ждёт готовность игрока (gp.player.ready). */
async function waitPlayerReady(gp) {
  if (!gp || !gp.player) return false;
  try {
    if (gp.player.ready && typeof gp.player.ready.then === 'function') {
      const result = await withTimeout(gp.player.ready, PLAYER_READY_TIMEOUT, false);
      playerReady = result !== false;
      return playerReady;
    }
    playerReady = true;
    return true;
  } catch (error) {
    console.warn('[vk] игрок GamePush не готов:', error);
    return false;
  }
}

/** Возвращает готовый экземпляр GamePush (или null в локальном режиме). */
async function ensureGP() {
  if (!gpRef) gpRef = await waitForGP();
  if (!gpRef) return null;
  if (!playerReady) await waitPlayerReady(gpRef);
  return gpRef;
}

/**
 * Сообщает странице, что адаптер подключился (событие vk:ready).
 * js/main.js по нему догружает облачный прогресс, если SDK пришёл позже старта.
 */
function notifyReady() {
  if (readyNotified) return;
  readyNotified = true;
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new Event('vk:ready'));
  } catch (error) {
    console.warn('[vk] не удалось отправить событие vk:ready:', error);
  }
}

/**
 * Игра открыта на площадке (VK Mini Apps), а не в обычном браузере?
 * В обычном браузере (Live Server) рекламу GamePush не показываем,
 * чтобы тестирование не упиралось в «реклама недоступна».
 */
function isPlatformEnvironment() {
  if (typeof window === 'undefined') return false;
  try {
    if (window.self !== window.top) return true; // VK Mini Apps живёт в iframe на vk.com
    const search = String((window.location && window.location.search) || '');
    return /(?:^|[?&])(vk_app_id|vk_user_id|vk_platform|vk_ref)=/.test(search);
  } catch (error) {
    return false;
  }
}

/** События VK Bridge (сворачивание/возврат приложения) — необязательный бонус. */
function subscribeVKBridgeEvents() {
  const bridge = typeof window !== 'undefined' ? window.vkBridge : null;
  if (!bridge || typeof bridge.subscribe !== 'function') return;
  try {
    bridge.subscribe((event) => {
      const type = event && event.detail && event.detail.type;
      if (type === 'VKWebAppViewHide') {
        window.dispatchEvent(new Event('vk:viewhide'));
      } else if (type === 'VKWebAppViewRestore') {
        window.dispatchEvent(new Event('vk:viewrestore'));
      }
    });
  } catch (error) {
    console.warn('[vk] не удалось подписаться на события VK Bridge:', error);
  }
}

// SDK мог загрузиться позже старта игры — запоминаем экземпляр и, если нужно,
// повторяем инициализацию (облако подключится «на лету»).
if (typeof window !== 'undefined') {
  window.addEventListener('gp-ready', (event) => {
    const instance = (event && event.detail) || readGP();
    if (!instance) return;
    gpRef = instance;
    gpMissing = false;
    if (!initialized && initPromise && initSettled) {
      initPromise = null;
      initVK().catch(() => {});
    }
  });
}

/* ---------- Единое сохранение: localStorage + облако GamePush ---------- */

/** Читает локальный прогресс в единый объект сохранения. */
function readLocalSave() {
  let currentLevel = DEFAULT_LEVEL;
  let maxLocal = 0;
  let dailyDate = 0;
  let sound = null;

  try {
    const rawLevel = window.localStorage.getItem(LOCAL_KEY);
    if (rawLevel !== null && rawLevel !== '') currentLevel = normalizeLevel(rawLevel);
    maxLocal = normalizeMaxLevel(window.localStorage.getItem(LOCAL_MAX_KEY));
    dailyDate = normalizeDateSeed(window.localStorage.getItem(LOCAL_DAILY_KEY));
    const rawSound = window.localStorage.getItem(LOCAL_SOUND_KEY);
    if (rawSound === '0') sound = 0;
    else if (rawSound === '1') sound = 1;
  } catch (error) {
    console.warn('[vk] не удалось прочитать локальное сохранение:', error);
  }

  const skins = readLocalJson(LOCAL_SKINS_KEY);

  return {
    version: 1,
    currentLevel,
    maxUnlockedLevel: Math.max(currentLevel, maxLocal),
    boosters: normalizeBoosters(readLocalJson(LOCAL_BOOSTERS_KEY)),
    skins: skins && typeof skins === 'object' ? skins : null,
    bestTimes: normalizeBestTimes(readLocalJson(LOCAL_BEST_TIMES_KEY)),
    dailyDate,
    sound,
  };
}

/** Записывает объединённое сохранение в localStorage (его читают game/main/skins). */
function writeLocalSave(save) {
  if (!save) return;
  try {
    window.localStorage.setItem(LOCAL_KEY, String(normalizeLevel(save.currentLevel)));
    window.localStorage.setItem(LOCAL_MAX_KEY, String(normalizeLevel(save.maxUnlockedLevel)));
    const daily = normalizeDateSeed(save.dailyDate);
    if (daily > 0) window.localStorage.setItem(LOCAL_DAILY_KEY, String(daily));
    if (save.sound === 0 || save.sound === 1) {
      window.localStorage.setItem(LOCAL_SOUND_KEY, String(save.sound));
    }
  } catch (error) {
    console.warn('[vk] не удалось записать прогресс в localStorage:', error);
  }
  if (save.boosters && Object.keys(save.boosters).length > 0) {
    writeLocalJson(LOCAL_BOOSTERS_KEY, save.boosters);
  }
  if (save.skins) writeLocalJson(LOCAL_SKINS_KEY, save.skins);
  if (save.bestTimes && Object.keys(save.bestTimes).length > 0) {
    writeLocalJson(LOCAL_BEST_TIMES_KEY, save.bestTimes);
  }
}

/** Собирает актуальное сохранение из localStorage (для отправки в облако). */
function buildLocalSave() {
  return readLocalSave();
}

/** Приводит облачное сохранение к безопасному виду (null — если оно пустое). */
function normalizeSave(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const keys = ['currentLevel', 'maxUnlockedLevel', 'boosters', 'skins', 'bestTimes', 'dailyDate', 'sound'];
  const hasData = keys.some((key) => raw[key] !== undefined && raw[key] !== null);
  if (!hasData) return null;

  const currentLevel = normalizeLevel(raw.currentLevel);
  const skins = raw.skins && typeof raw.skins === 'object' ? raw.skins : null;
  let sound = null;
  if (raw.sound === 0 || raw.sound === '0' || raw.sound === false) sound = 0;
  else if (raw.sound === 1 || raw.sound === '1' || raw.sound === true) sound = 1;

  return {
    version: 1,
    currentLevel,
    maxUnlockedLevel: Math.max(currentLevel, normalizeMaxLevel(raw.maxUnlockedLevel)),
    boosters: normalizeBoosters(raw.boosters),
    skins,
    bestTimes: normalizeBestTimes(raw.bestTimes),
    dailyDate: normalizeDateSeed(raw.dailyDate),
    sound,
  };
}

/** Объединяет снимки скинов: просмотры рекламы — по максимуму, выбор — от «ведущего». */
function mergeSkinsRaw(localSkins, remoteSkins, leaderSkins) {
  const a = localSkins && typeof localSkins === 'object' ? localSkins : null;
  const b = remoteSkins && typeof remoteSkins === 'object' ? remoteSkins : null;
  if (!a && !b) return null;

  const watchedA = a && a.adsWatched && typeof a.adsWatched === 'object' ? a.adsWatched : {};
  const watchedB = b && b.adsWatched && typeof b.adsWatched === 'object' ? b.adsWatched : {};
  const adsWatched = {};
  Object.keys(watchedA)
    .concat(Object.keys(watchedB))
    .forEach((id) => {
      adsWatched[id] = Math.max(
        Math.floor(Number(watchedA[id])) || 0,
        Math.floor(Number(watchedB[id])) || 0
      );
    });

  const leader = leaderSkins && typeof leaderSkins === 'object' ? leaderSkins : null;
  const activeSkinId =
    (leader && typeof leader.activeSkinId === 'string' && leader.activeSkinId) ||
    (b && typeof b.activeSkinId === 'string' && b.activeSkinId) ||
    (a && typeof a.activeSkinId === 'string' && a.activeSkinId) ||
    'neon';

  return { activeSkinId, adsWatched };
}

/**
 * Объединяет локальное и облачное сохранения.
 * Приоритет у сохранения с более высоким maxUnlockedLevel: его currentLevel,
 * скины и настройка звука «побеждают», а бустеры, рекорды времени, просмотры
 * скинов и дата «Уровня дня» объединяются по максимуму.
 */
function mergeSaves(local, remote) {
  const localMax = normalizeMaxLevel(local.maxUnlockedLevel);
  const remoteMax = normalizeMaxLevel(remote.maxUnlockedLevel);
  const leader = remoteMax > localMax ? remote : local;

  const boosters = {};
  BOOSTER_IDS.forEach((id) => {
    const a = local.boosters[id];
    const b = remote.boosters[id];
    if (!a && !b) return;
    if (!a) { boosters[id] = b; return; }
    if (!b) { boosters[id] = a; return; }
    if (b.charges > a.charges) { boosters[id] = b; return; }
    if (b.charges < a.charges) { boosters[id] = a; return; }
    let regenStartTime = a.regenStartTime || b.regenStartTime || null;
    if (a.charges < MAX_BOOSTER_CHARGES && a.regenStartTime && b.regenStartTime) {
      regenStartTime = Math.min(a.regenStartTime, b.regenStartTime);
    }
    boosters[id] = {
      charges: a.charges,
      regenStartTime: a.charges >= MAX_BOOSTER_CHARGES ? null : regenStartTime,
    };
  });

  const bestTimes = Object.assign({}, local.bestTimes);
  Object.keys(remote.bestTimes).forEach((key) => {
    const value = remote.bestTimes[key];
    if (!bestTimes[key] || value < bestTimes[key]) bestTimes[key] = value;
  });

  const currentLevel = normalizeLevel(leader.currentLevel);
  const sound = leader.sound !== null && leader.sound !== undefined
    ? leader.sound
    : (local.sound !== null && local.sound !== undefined ? local.sound : remote.sound);

  return {
    version: 1,
    currentLevel,
    maxUnlockedLevel: Math.max(localMax, remoteMax, currentLevel),
    boosters,
    skins: mergeSkinsRaw(local.skins, remote.skins, leader.skins),
    bestTimes,
    dailyDate: Math.max(Number(local.dailyDate) || 0, Number(remote.dailyDate) || 0),
    sound,
  };
}

/** Рекорды времени в компактную строку: "1:12.3,2:45.6". */
function encodeBestTimes(value) {
  const best = normalizeBestTimes(value);
  return Object.keys(best)
    .map((key) => `${key}:${best[key]}`)
    .join(',');
}

/** Разбирает компактную строку рекордов в объект { "1": 12.3 }. */
function decodeBestTimes(raw) {
  if (typeof raw !== 'string' || raw === '') return {};
  const result = {};
  raw.split(',').forEach((part) => {
    const pair = part.split(':');
    if (pair.length < 2) return;
    const level = Math.floor(Number(pair[0]));
    const seconds = Number(pair[1]);
    if (!Number.isFinite(level) || level < DEFAULT_LEVEL) return;
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > MAX_BEST_TIME) return;
    result[String(level)] = Math.round(seconds * 10) / 10;
  });
  return result;
}

/** Объединяет рекорды времени: для каждого уровня берём лучшее (меньшее) время. */
function mergeBestTimes(a, b) {
  const result = Object.assign({}, normalizeBestTimes(a));
  const extra = normalizeBestTimes(b);
  Object.keys(extra).forEach((key) => {
    if (!result[key] || extra[key] < result[key]) result[key] = extra[key];
  });
  return result;
}

/** Читает облачное сохранение GamePush и объединяет его с локальным. */
async function loadCloudSave(gp) {
  if (!gp || !gp.player || typeof gp.player.get !== 'function') return;
  try {
    const [rawSave, rawBest] = await Promise.all([
      withTimeout(gp.player.get(SAVE_DATA_KEY), STORAGE_TIMEOUT, null),
      withTimeout(gp.player.get(SAVE_BEST_KEY), STORAGE_TIMEOUT, null),
    ]);

    const remote = normalizeSave(parseJsonValue(rawSave));
    const remoteBest = decodeBestTimes(rawBest);

    if (!remote && Object.keys(remoteBest).length === 0) {
      // в облаке ещё пусто — отправляем туда текущий локальный прогресс
      pushCloudSave();
      return;
    }

    // рекорды могли прийти и из старого формата (внутри saveData), и из отдельного поля
    const remoteData = normalizeSave(Object.assign({}, remote || {}, {
      bestTimes: mergeBestTimes(remote ? remote.bestTimes : {}, remoteBest),
    }));
    if (!remoteData) return;

    const local = readLocalSave();
    const merged = mergeSaves(local, remoteData);
    remoteSave = merged;
    writeLocalSave(merged);
    // синхронизируем объединённое сохранение обратно в облако
    pushCloudSave();
  } catch (error) {
    console.warn('[vk] не удалось прочитать облачное сохранение:', error);
  }
}

/**
 * Отправляет объединённое сохранение в GamePush (с небольшой задержкой,
 * чтобы частые вызовы склеивались в один запрос).
 * @returns {Promise<boolean>}
 */
function pushCloudSave() {
  return new Promise((resolve) => {
    pushResolvers.push(resolve);
    if (pushTimer) return;
    pushTimer = setTimeout(() => {
      pushTimer = 0;
      const resolvers = pushResolvers;
      pushResolvers = [];
      doPushCloudSave().then((ok) => {
        resolvers.forEach((fn) => fn(ok));
      });
    }, PUSH_DEBOUNCE);
  });
}

/** Пишет saveData + score в GamePush и вызывает gp.player.sync(). */
async function doPushCloudSave() {
  if (!initialized) return false; // локальный режим или облако ещё не подключено
  const gp = gpRef || readGP();
  if (!gp || !gp.player || typeof gp.player.set !== 'function') return false;

  const data = buildLocalSave();
  const score = Math.max(normalizeLevel(data.currentLevel), normalizeMaxLevel(data.maxUnlockedLevel));
  // рекорды времени — отдельным компактным полем: так основное поле остаётся маленьким
  const saveData = {
    version: 1,
    currentLevel: data.currentLevel,
    maxUnlockedLevel: data.maxUnlockedLevel,
    boosters: data.boosters,
    skins: data.skins,
    dailyDate: data.dailyDate,
    sound: data.sound,
  };

  try {
    await gp.player.set(SAVE_DATA_KEY, JSON.stringify(saveData));
    await gp.player.set(SAVE_BEST_KEY, encodeBestTimes(data.bestTimes));
    await gp.player.set(SAVE_SCORE_KEY, score);
    if (typeof gp.player.sync === 'function') await gp.player.sync();
    remoteSave = data;
    return true;
  } catch (error) {
    console.warn('[vk] не удалось сохранить прогресс в GamePush:', error);
    return false;
  }
}

/**
 * Инициализация платформы: ждём GamePush и подключаем облачное сохранение.
 * В обычном браузере GamePush нет — спокойно возвращаем false (локальный режим).
 * @returns {Promise<boolean>}
 */
export function initVK() {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    subscribeVKBridgeEvents();

    // обычный браузер (Live Server): облако и реклама площадки недоступны — локальный режим
    if (!isPlatformEnvironment()) {
      console.info('[vk] обычный браузер — локальный режим (localStorage).');
      return false;
    }

    const gp = await ensureGP();
    if (!gp) {
      console.info('[vk] GamePush не загружен — локальный режим (браузер).');
      return false;
    }

    initialized = true; // реклама и лидерборд доступны
    if (!playerReady) {
      console.warn('[vk] игрок GamePush ещё не готов — облако подключится позже');
      notifyReady();
      // как только игрок станет готов — догружаем облачное сохранение
      if (gp.player && gp.player.ready && typeof gp.player.ready.then === 'function') {
        gp.player.ready
          .then(async () => {
            if (!playerReady && !(await waitPlayerReady(gp))) return;
            await loadCloudSave(gp);
            console.info('[vk] GamePush подключён: облачные сохранения активны');
            // облако подключилось позже старта — просим страницу догрузить прогресс
            window.dispatchEvent(new Event('vk:ready'));
          })
          .catch(() => {});
      }
      return true;
    }

    await loadCloudSave(gp);
    console.info('[vk] GamePush подключён: облачные сохранения активны');
    notifyReady();
    return true;
  })();

  initPromise = initPromise.then(
    (ok) => { initSettled = true; return ok; },
    (error) => { initSettled = true; throw error; }
  );

  return initPromise;
}

/** Готов ли адаптер к работе с облаком/рекламой GamePush. */
export function isVKReady() {
  return initialized;
}

/* ---------- Прогресс: уровень и максимальный открытый уровень ---------- */

/**
 * Загружает прогресс (localStorage, уже объединён с облаком в initVK).
 * @returns {Promise<number>} уровень (минимум 1)
 */
export async function loadProgress() {
  try {
    const raw = window.localStorage.getItem(LOCAL_KEY);
    if (raw !== null && raw !== '') return normalizeLevel(raw);
  } catch (error) {
    console.warn('[vk] не удалось прочитать прогресс:', error);
  }
  return DEFAULT_LEVEL;
}

/**
 * Сохраняет достигнутый уровень: localStorage (мгновенно) + облако GamePush.
 * @param {number} level
 * @returns {Promise<boolean>} удалось ли сохранить хотя бы в одно хранилище
 */
export async function saveProgress(level) {
  const value = normalizeLevel(level);
  let localOk = false;
  try {
    window.localStorage.setItem(LOCAL_KEY, String(value));
    localOk = true;
  } catch (error) {
    console.warn('[vk] не удалось сохранить прогресс:', error);
  }
  const remoteOk = await pushCloudSave();
  return localOk || remoteOk;
}

/**
 * Максимальный открытый уровень (только растёт при победах).
 * @returns {Promise<number>} 0 — сохранения ещё нет (js/main.js сам подставит текущий уровень)
 */
export async function loadMaxUnlockedLevel() {
  try {
    return normalizeMaxLevel(window.localStorage.getItem(LOCAL_MAX_KEY));
  } catch (error) {
    console.warn('[vk] не удалось прочитать максимум уровней:', error);
    return 0;
  }
}

/**
 * Сохраняет максимальный открытый уровень: localStorage + облако GamePush.
 * @param {number} level
 * @returns {Promise<boolean>} удалось ли сохранить хотя бы в одно хранилище
 */
export async function saveMaxUnlockedLevel(level) {
  const value = normalizeLevel(level);
  let localOk = false;
  try {
    window.localStorage.setItem(LOCAL_MAX_KEY, String(value));
    localOk = true;
  } catch (error) {
    console.warn('[vk] не удалось сохранить максимум уровней:', error);
  }
  const remoteOk = await pushCloudSave();
  return localOk || remoteOk;
}

/**
 * Сбрасывает прогресс: чистит localStorage и перезаписывает сохранение в облаке.
 * @param {number} [level] — уровень, который записываем после сброса (по умолчанию 1)
 * @returns {Promise<boolean>} удалось ли сохранить хотя бы в одно хранилище
 */
export async function resetProgress(level = DEFAULT_LEVEL) {
  try {
    window.localStorage.removeItem(LOCAL_KEY);
    window.localStorage.removeItem(LOCAL_MAX_KEY);
  } catch (error) {
    console.warn('[vk] не удалось очистить localStorage:', error);
  }

  const value = normalizeLevel(level);
  const savedLevel = await saveProgress(value);
  const savedMax = await saveMaxUnlockedLevel(value);
  return savedLevel || savedMax;
}

/**
 * Открывает таблицу лидеров GamePush (gp.leaderboard.open).
 * Вне GamePush (или если метод недоступен) возвращает false — тогда UI
 * показывает подсказку. Счёт игрока ('score') уходит в облако при каждом
 * сохранении прогресса.
 * @param {number} level — текущий уровень (для совместимости вызова)
 * @returns {Promise<boolean>} удалось ли открыть таблицу лидеров
 */
export async function showLeaderBoard(level) {
  // таблица лидеров есть только на площадке
  if (!isPlatformEnvironment()) return false;

  const gp = await ensureGP();
  if (!gp || !gp.leaderboard || typeof gp.leaderboard.open !== 'function') {
    console.info('[vk] таблица лидеров недоступна — показываем подсказку');
    return false;
  }

  try {
    await gp.leaderboard.open();
    return true;
  } catch (error) {
    console.warn('[vk] не удалось открыть таблицу лидеров:', error);
    return false;
  }
}

/* ---------- «Уровень дня»: дата последнего пройденного испытания ---------- */

/**
 * Дата (YYYYMMDD) последнего пройденного «Уровня дня» (0 — ещё ни разу).
 * Облачное значение уже объединено с локальным в initVK.
 * @returns {Promise<number>}
 */
export async function loadDailyDate() {
  try {
    return normalizeDateSeed(window.localStorage.getItem(LOCAL_DAILY_KEY));
  } catch (error) {
    console.warn('[vk] не удалось прочитать дату «Уровня дня»:', error);
    return 0;
  }
}

/**
 * Сохраняет дату (YYYYMMDD) пройденного «Уровня дня»: localStorage + облако.
 * @param {number} dateSeed — например, 20261213
 * @returns {Promise<boolean>}
 */
export async function saveDailyDate(dateSeed) {
  const value = normalizeDateSeed(dateSeed);
  if (value <= 0) return false;

  let localOk = false;
  try {
    window.localStorage.setItem(LOCAL_DAILY_KEY, String(value));
    localOk = true;
  } catch (error) {
    console.warn('[vk] не удалось сохранить дату «Уровня дня»:', error);
  }
  const remoteOk = await pushCloudSave();
  return localOk || remoteOk;
}

/* ---------- Личные рекорды времени по уровням ---------- */

/**
 * Загружает личные рекорды времени (облачные уже объединены в initVK).
 * @returns {Promise<object>} объект вида { "1": 12.3 }
 */
export async function loadBestTimes() {
  try {
    return normalizeBestTimes(readLocalJson(LOCAL_BEST_TIMES_KEY));
  } catch (error) {
    console.warn('[vk] не удалось прочитать рекорды времени:', error);
    return {};
  }
}

/**
 * Сохраняет рекорд уровня, только если новое время лучше прежнего.
 * @param {number} level номер уровня
 * @param {number} seconds время прохождения в секундах
 * @returns {Promise<boolean>}
 */
export async function saveBestTime(level, seconds) {
  const levelNumber = Math.floor(Number(level));
  const time = Number(seconds);
  if (!Number.isFinite(levelNumber) || levelNumber < DEFAULT_LEVEL) return false;
  if (!Number.isFinite(time) || time <= 0) return false;

  const value = Math.round(Math.min(MAX_BEST_TIME, time) * 10) / 10;
  const best = normalizeBestTimes(readLocalJson(LOCAL_BEST_TIMES_KEY));
  const key = String(levelNumber);
  if (!best[key] || value < best[key]) best[key] = value;

  const localOk = writeLocalJson(LOCAL_BEST_TIMES_KEY, best);
  const remoteOk = await pushCloudSave();
  return localOk || remoteOk;
}

/* ---------- Магазин скинов ---------- */

/**
 * Загружает прогресс скинов из localStorage (облако объединено в initVK).
 * @returns {Promise<object|null>}
 */
export async function loadSkinsProgress() {
  return readLocalJson(LOCAL_SKINS_KEY);
}

/**
 * Прогресс скинов из облака GamePush — для объединения между устройствами.
 * Вне GamePush (или до инициализации облака) возвращает null.
 * @returns {Promise<object|null>}
 */
export async function loadSkinsProgressRemote() {
  if (!initialized || !remoteSave || !remoteSave.skins) return null;
  return remoteSave.skins;
}

/**
 * Сохраняет прогресс скинов: localStorage + облако GamePush.
 * @param {object} payload — { activeSkinId, adsWatched }
 * @returns {Promise<boolean>}
 */
export async function saveSkinsProgress(payload) {
  const value = payload && typeof payload === 'object' ? payload : {};
  const localOk = writeLocalJson(LOCAL_SKINS_KEY, value);
  const remoteOk = await pushCloudSave();
  return localOk || remoteOk;
}

/* ---------- Бустеры: заряды и восстановление по таймеру ---------- */

/** Метка старта восстановления: миллисекунды Date.now() или null. */
function normalizeRegenStart(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > MAX_REGEN_START) return null;
  return Math.floor(n);
}

/**
 * Приводит сохранение зарядов к виду
 * { hint: { charges: 2, regenStartTime: null }, net: {...}, flip: {...} }.
 * Неизвестные/битые значения отбрасываются.
 */
function normalizeBoosters(value) {
  const result = {};
  if (!value || typeof value !== 'object') return result;
  BOOSTER_IDS.forEach((id) => {
    const entry = value[id];
    if (!entry || typeof entry !== 'object') return;
    const charges = Math.floor(Number(entry.charges));
    if (!Number.isFinite(charges)) return;
    result[id] = {
      charges: Math.max(0, Math.min(MAX_BOOSTER_CHARGES, charges)),
      regenStartTime: normalizeRegenStart(entry.regenStartTime),
    };
  });
  return result;
}

/**
 * Загружает заряды бустеров из localStorage (если пусто — из облака).
 * @returns {Promise<object|null>}
 */
export async function loadBoosters() {
  const local = normalizeBoosters(readLocalJson(LOCAL_BOOSTERS_KEY));
  if (Object.keys(local).length > 0) return local;
  return loadBoostersRemote();
}

/**
 * Заряды бустеров из облака GamePush — для объединения прогресса
 * между устройствами. Вне GamePush (или до инициализации облака) — null.
 * @returns {Promise<object|null>}
 */
export async function loadBoostersRemote() {
  if (!initialized || !remoteSave) return null;
  const remote = normalizeBoosters(remoteSave.boosters);
  return Object.keys(remote).length > 0 ? remote : null;
}

/**
 * Сохраняет заряды бустеров и таймеры восстановления:
 * localStorage + облако GamePush.
 * @param {object} payload — { hint: { charges, regenStartTime }, ... }
 * @returns {Promise<boolean>}
 */
export async function saveBoosters(payload) {
  const value = normalizeBoosters(payload);
  const localOk = writeLocalJson(LOCAL_BOOSTERS_KEY, value);
  const remoteOk = await pushCloudSave();
  return localOk || remoteOk;
}

/* ---------- Настройка звука ---------- */

/**
 * Сохраняет настройку звука (localStorage + облако).
 * @param {boolean} muted — true, если звук выключен
 * @returns {Promise<boolean>}
 */
export async function saveSoundPreference(muted) {
  const value = muted ? 0 : 1;
  let localOk = false;
  try {
    window.localStorage.setItem(LOCAL_SOUND_KEY, String(value));
    localOk = true;
  } catch (error) {
    console.warn('[vk] не удалось сохранить настройку звука:', error);
  }
  const remoteOk = await pushCloudSave();
  return localOk || remoteOk;
}

/* ---------- Реклама GamePush ---------- */

/** Тестовый просмотр без GamePush (обычный браузер / Live Server). */
function fakeAd() {
  return new Promise((resolve) => {
    setTimeout(() => resolve({ ok: true, simulated: true }), FAKE_AD_DELAY);
  });
}

/**
 * Показывает Rewarded-рекламу (gp.ads.showRewardedVideo).
 * Полный просмотр — { ok: true }; закрыта раньше времени — { ok: false }.
 * Без GamePush включается безопасный тестовый режим (просмотр засчитывается).
 * @returns {Promise<{ ok: boolean, simulated: boolean }>}
 */
export async function showRewardedAd() {
  // в обычном браузере (не на площадке) реклама недоступна — тестовый просмотр
  if (!isPlatformEnvironment()) return fakeAd();

  const gp = await ensureGP();
  if (!gp || !gp.ads || typeof gp.ads.showRewardedVideo !== 'function') {
    return fakeAd();
  }

  try {
    const result = await withTimeout(gp.ads.showRewardedVideo(), AD_TIMEOUT, null);
    const ok = Boolean(result && result.success);
    if (ok) return { ok: true, simulated: false };
    // реклама не показана/закрыта раньше времени — не блокируем игру
    return { ok: false, simulated: false };
  } catch (error) {
    console.warn('[vk] Rewarded-реклама не показана:', error);
    return { ok: false, simulated: false };
  }
}

/**
 * Показывает Interstitial-рекламу (gp.ads.showFullscreen).
 * Без GamePush просто возвращает { ok: true, simulated: true } без задержки,
 * чтобы не тормозить переходы между уровнями.
 * @returns {Promise<{ ok: boolean, simulated: boolean }>}
 */
export async function showInterstitialAd() {
  // в обычном браузере межстраничную рекламу не запрашиваем
  if (!isPlatformEnvironment()) return { ok: true, simulated: true };

  const gp = await ensureGP();
  if (!gp || !gp.ads || typeof gp.ads.showFullscreen !== 'function') {
    return { ok: true, simulated: true };
  }

  try {
    const result = await withTimeout(gp.ads.showFullscreen(), AD_TIMEOUT, null);
    const ok = Boolean(result && result.success);
    return { ok, simulated: false };
  } catch (error) {
    console.warn('[vk] Interstitial-реклама не показана:', error);
    return { ok: false, simulated: false };
  }
}

