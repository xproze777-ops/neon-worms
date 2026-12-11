/**
 * js/vk.js — безопасная работа с VK Bridge + резервное сохранение в localStorage.
 *
 * Экспорт:
 *   initVK()          — инициализация моста (true / false)
 *   saveProgress(level) — сохранить достигнутый уровень (VK Storage + localStorage)
 *   loadProgress()    — загрузить уровень (localStorage, затем VK Storage)
 *   resetProgress()   — очистить прогресс и записать 1-й уровень (утилита, в UI не используется)
 */

const LOCAL_KEY = 'gusw_progress';
const VK_STORAGE_KEY = 'gusw_progress';
const DEFAULT_LEVEL = 1;
const INIT_TIMEOUT = 4000;
const STORAGE_TIMEOUT = 4000;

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
