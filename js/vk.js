/**
 * js/vk.js — безопасная работа с VK Bridge + резервное сохранение в localStorage.
 *
 * Экспорт:
 *   initVK()          — инициализация моста (true / false)
 *   saveProgress(level) — сохранить достигнутый уровень (VK Storage + localStorage)
 *   loadProgress()    — загрузить уровень (localStorage, затем VK Storage)
 *   resetProgress()   — очистить прогресс и записать 1-й уровень (утилита, в UI не используется)
 *   loadDailyDate()   — дата последнего пройденного «Уровня дня» (YYYYMMDD)
 *   saveDailyDate(seed) — сохранить дату «Уровня дня» (localStorage + VK Storage)
 *   showLeaderBoard(level) — открыть таблицу лидеров ВКонтакте, передав уровень как счёт
 *   loadSkinsProgress() — загрузить прогресс скинов (localStorage, затем VK Storage)
 *   loadSkinsProgressRemote() — загрузить прогресс скинов только из VK Storage
 *   saveSkinsProgress(state) — сохранить прогресс скинов (localStorage + VK Storage)
 *   showRewardedAd()  — показать Rewarded-рекламу (VKWebAppShowNativeAds, ad_format: 'reward')
 */

const LOCAL_KEY = 'gusw_progress';
const VK_STORAGE_KEY = 'gusw_progress';
const LOCAL_SKINS_KEY = 'gusw_skins';
const VK_SKINS_KEY = 'gusw_skins';
const DEFAULT_LEVEL = 1;
const INIT_TIMEOUT = 4000;
const STORAGE_TIMEOUT = 4000;
const LEADERBOARD_TIMEOUT = 8000;
const AD_TIMEOUT = 60000;

let bridgeRef = null;
let initPromise = null;
let initialized = false;

/** Возвращает VK Bridge, если он реально доступен (иначе null). */
function getBridge() {
  if (typeof window === 'undefined') return null;
  const b = window.vkBridge;
  if (b && typeof b.send === 'function') return b;
  return null;
}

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

function readLocal() {
  try {
    const raw = window.localStorage.getItem(LOCAL_KEY);
    if (raw === null || raw === '') return null;
    const n = Math.floor(Number(raw));
    if (!Number.isFinite(n) || n < DEFAULT_LEVEL) return null;
    return n;
  } catch (error) {
    console.warn('[vk] localStorage недоступен для чтения:', error);
    return null;
  }
}

function writeLocal(level) {
  try {
    window.localStorage.setItem(LOCAL_KEY, String(level));
    return true;
  } catch (error) {
    console.warn('[vk] localStorage недоступен для записи:', error);
    return false;
  }
}

/** Разбирает ответ VKWebAppStorageGet. */
function parseRemote(response) {
  if (!response || !Array.isArray(response.keys)) return null;
  const item = response.keys.find((entry) => entry && entry.key === VK_STORAGE_KEY);
  if (!item || item.value === undefined || item.value === null || item.value === '') return null;
  const n = Math.floor(Number(item.value));
  if (!Number.isFinite(n) || n < DEFAULT_LEVEL) return null;
  return n;
}

/** Обработка событий моста: сворачивание/возврат приложения. */
function handleBridgeEvent(event) {
  const type = event && event.detail && event.detail.type;
  if (!type) return;

  if (type === 'VKWebAppViewHide') {
    window.dispatchEvent(new Event('vk:viewhide'));
  } else if (type === 'VKWebAppViewRestore') {
    window.dispatchEvent(new Event('vk:viewrestore'));
  }
}

/**
 * Инициализация VK Bridge.
 * В обычном браузере моста нет — спокойно возвращаем false.
 * @returns {Promise<boolean>}
 */
export function initVK() {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const bridge = getBridge();
    if (!bridge) {
      console.info('[vk] VK Bridge не найден — локальный режим (браузер).');
      return false;
    }

    bridgeRef = bridge;
    const response = await withTimeout(bridge.send('VKWebAppInit'), INIT_TIMEOUT, null);
    initialized = !!response && response.result !== false;

    try {
      bridge.subscribe(handleBridgeEvent);
    } catch (error) {
      console.warn('[vk] не удалось подписаться на события:', error);
    }

    console.info('[vk] инициализация:', initialized ? 'ok' : 'локальный режим');
    return initialized;
  })();

  return initPromise;
}

/** Готов ли VK Bridge к работе. */
export function isVKReady() {
  return initialized;
}

/**
 * Сохраняет прогресс: всегда в localStorage, плюс в VK Storage при наличии моста.
 * @param {number} level
 * @returns {Promise<boolean>} удалось ли сохранить хотя бы одно из хранилищ
 */
export async function saveProgress(level) {
  const value = normalizeLevel(level);
  const localOk = writeLocal(value);

  const bridge = bridgeRef || getBridge();
  if (!bridge) return localOk;

  const response = await withTimeout(
    bridge.send('VKWebAppStorageSet', { key: VK_STORAGE_KEY, value: String(value) }),
    STORAGE_TIMEOUT,
    null
  );
  const remoteOk = !!response && response.result !== false;

  if (!remoteOk) console.warn('[vk] сохранение в VK Storage не удалось');
  return localOk || remoteOk;
}

/**
 * Открывает таблицу лидеров ВКонтакте и отправляет текущий уровень как счёт.
 * Вне ВКонтакте (или если метод недоступен) возвращает false — тогда UI
 * показывает подсказку «Таблица лидеров доступна внутри ВКонтакте».
 * @param {number} level — пройденный уровень (счёт игрока)
 * @returns {Promise<boolean>} удалось ли открыть таблицу лидеров
 */
export async function showLeaderBoard(level) {
  const value = normalizeLevel(level);
  const bridge = bridgeRef || getBridge();
  if (!bridge) return false;

  const response = await withTimeout(
    bridge.send('VKWebAppShowLeaderBoardBox', { user_result: value }),
    LEADERBOARD_TIMEOUT,
    null
  );

  const ok = !!response && response.result !== false;
  if (!ok) console.info('[vk] таблица лидеров недоступна — показываем подсказку');
  return ok;
}

/**
 * Сбрасывает прогресс: чистит localStorage и перезаписывает уровень в VK Storage.
 * После сброса и локально, и в облаке лежит DEFAULT_LEVEL (1), поэтому
 * loadProgress() уже не вернёт старый уровень, даже если облако недоступно.
 * @param {number} [level] — уровень, который записываем после сброса (по умолчанию 1)
 * @returns {Promise<boolean>} удалось ли сохранить хотя бы в одно хранилище
 */
export async function resetProgress(level = DEFAULT_LEVEL) {
  try {
    window.localStorage.removeItem(LOCAL_KEY);
  } catch (error) {
    console.warn('[vk] не удалось очистить localStorage:', error);
  }

  // запись значения по умолчанию перекрывает старый прогресс и в VK Storage
  return saveProgress(normalizeLevel(level));
}

/**
 * Загружает прогресс.
 * Сначала localStorage (мгновенно), если пусто — VK Storage.
 * @returns {Promise<number>} уровень (минимум 1)
 */
export async function loadProgress() {
  const local = readLocal();
  if (local !== null) return local;

  const bridge = bridgeRef || getBridge();
  if (!bridge) return DEFAULT_LEVEL;

  const response = await withTimeout(
    bridge.send('VKWebAppStorageGet', { keys: [VK_STORAGE_KEY] }),
    STORAGE_TIMEOUT,
    null
  );
  const remote = parseRemote(response);

  if (remote !== null) {
    writeLocal(remote);
    return remote;
  }

  return DEFAULT_LEVEL;
}

/* ---------- «Уровень дня»: дата последнего пройденного испытания ---------- */

const LOCAL_DAILY_KEY = 'gusw_daily_date';
const VK_DAILY_KEY = 'gusw_daily_date';

/** Приводит дату-награду к виду YYYYMMDD (иначе 0). */
function normalizeDateSeed(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= 20000101 && n <= 29991231 ? n : 0;
}

/**
 * Дата (YYYYMMDD) последнего пройденного «Уровня дня».
 * Нужна, чтобы награду нельзя было получить дважды за один день.
 * Сначала localStorage, затем VK Storage (общий прогресс между устройствами).
 * @returns {Promise<number>} 0 — ещё ни разу не проходил
 */
export async function loadDailyDate() {
  try {
    const local = normalizeDateSeed(window.localStorage.getItem(LOCAL_DAILY_KEY));
    if (local > 0) return local;
  } catch (error) {
    console.warn('[vk] не удалось прочитать дату «Уровня дня»:', error);
  }

  if (!initialized) return 0;
  const bridge = bridgeRef || getBridge();
  if (!bridge) return 0;

  const response = await withTimeout(
    bridge.send('VKWebAppStorageGet', { keys: [VK_DAILY_KEY] }),
    STORAGE_TIMEOUT,
    null
  );
  if (!response || !Array.isArray(response.keys)) return 0;
  const item = response.keys.find((entry) => entry && entry.key === VK_DAILY_KEY);
  const remote = normalizeDateSeed(item ? item.value : '');
  if (remote > 0) {
    try {
      window.localStorage.setItem(LOCAL_DAILY_KEY, String(remote));
    } catch (error) {
      console.warn('[vk] не удалось записать дату «Уровня дня»:', error);
    }
    return remote;
  }
  return 0;
}

/**
 * Сохраняет дату (YYYYMMDD) пройденного «Уровня дня»: localStorage + VK Storage.
 * @param {number} dateSeed — например, 20261213
 * @returns {Promise<boolean>} удалось ли сохранить хотя бы в одно хранилище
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

  if (!initialized) return localOk;
  const bridge = bridgeRef || getBridge();
  if (!bridge) return localOk;

  const response = await withTimeout(
    bridge.send('VKWebAppStorageSet', { key: VK_DAILY_KEY, value: String(value) }),
    STORAGE_TIMEOUT,
    null
  );
  const remoteOk = !!response && response.result !== false;
  if (!remoteOk) console.warn('[vk] сохранение даты «Уровня дня» в VK Storage не удалось');
  return localOk || remoteOk;
}

/* ---------- Магазин скинов: сохранение прогресса и Rewarded-реклама ---------- */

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
  if (typeof raw !== 'string' || raw === '') return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (error) {
    console.warn('[vk] не удалось разобрать JSON из VK Storage:', error);
    return null;
  }
}

/**
 * Загружает прогресс скинов: сначала localStorage (мгновенно), затем VK Storage.
 * @returns {Promise<object|null>}
 */
export async function loadSkinsProgress() {
  const local = readLocalJson(LOCAL_SKINS_KEY);
  if (local) return local;

  const remote = await loadSkinsProgressRemote();
  if (remote) {
    writeLocalJson(LOCAL_SKINS_KEY, remote);
    return remote;
  }
  return null;
}

/**
 * Загружает прогресс скинов только из VK Storage — нужно, чтобы объединить
 * прогресс между устройствами. Вне ВКонтакте (или до инициализации моста)
 * возвращает null.
 * @returns {Promise<object|null>}
 */
export async function loadSkinsProgressRemote() {
  if (!initialized) return null;
  const bridge = bridgeRef || getBridge();
  if (!bridge) return null;

  const response = await withTimeout(
    bridge.send('VKWebAppStorageGet', { keys: [VK_SKINS_KEY] }),
    STORAGE_TIMEOUT,
    null
  );
  if (!response || !Array.isArray(response.keys)) return null;
  const item = response.keys.find((entry) => entry && entry.key === VK_SKINS_KEY);
  return item ? parseJsonValue(item.value) : null;
}

/**
 * Сохраняет прогресс скинов: всегда в localStorage, плюс в VK Storage при наличии моста.
 * @param {object} payload — { activeSkinId, adsWatched }
 * @returns {Promise<boolean>}
 */
export async function saveSkinsProgress(payload) {
  const value = payload && typeof payload === 'object' ? payload : {};
  const localOk = writeLocalJson(LOCAL_SKINS_KEY, value);

  // вне ВКонтакте (мост не инициализирован) хватает localStorage
  if (!initialized) return localOk;

  const bridge = bridgeRef || getBridge();
  if (!bridge) return localOk;

  const response = await withTimeout(
    bridge.send('VKWebAppStorageSet', { key: VK_SKINS_KEY, value: JSON.stringify(value) }),
    STORAGE_TIMEOUT,
    null
  );
  const remoteOk = !!response && response.result !== false;
  if (!remoteOk) console.warn('[vk] сохранение скинов в VK Storage не удалось');
  return localOk || remoteOk;
}

/**
 * Показывает Rewarded-рекламу через VKWebAppShowNativeAds (ad_format: 'reward').
 * Полный просмотр — { ok: true }. Закрыта раньше времени — { ok: false }.
 * Вне ВКонтакте и пока мост не инициализирован включается тестовый режим:
 * просмотр «засчитывается» с небольшой задержкой (удобно проверять магазин
 * скинов в обычном браузере).
 * @returns {Promise<{ ok: boolean, simulated: boolean }>}
 */
export async function showRewardedAd() {
  // вне ВКонтакте (мост не инициализирован) — сразу тестовый просмотр,
  // чтобы магазин скинов можно было проверять в обычном браузере
  if (!initialized) {
    await new Promise((resolve) => setTimeout(resolve, 700));
    return { ok: true, simulated: true };
  }

  const bridge = bridgeRef || getBridge();
  if (!bridge) {
    await new Promise((resolve) => setTimeout(resolve, 700));
    return { ok: true, simulated: true };
  }

  const response = await withTimeout(
    bridge.send('VKWebAppShowNativeAds', { ad_format: 'reward', use_waterfall: true }),
    AD_TIMEOUT,
    null
  );
  const ok = !!response && response.result !== false;
  if (ok) return { ok: true, simulated: false };
  return { ok: false, simulated: false };
}
