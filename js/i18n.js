/**
 * Локализация игры: русский (ru) и английский (en).
 * Язык определяется автоматически:
 *   1) GamePush (gp.language) — если платформа доступна;
 *   2) параметр URL ?lang=ru / ?lang=en (удобно для локальной проверки);
 *   3) язык браузера (ru* → ru, иначе en).
 *
 * Использование:
 *   import { t, getLang, applyTranslations } from './i18n.js';
 *   t('win.title')                      — перевод по ключу
 *   t('hearts.aria', { n: 2, max: 3 })  — подстановка {n}, {max}
 *   applyTranslations()                 — обновляет статические узлы с data-i18n
 *                                         и шлёт событие 'i18n:change' для динамики.
 */

const DICT = {
  /* --- Общее / шапка --- */
  'app.title': { ru: 'Головоломка', en: 'Puzzle' },
  'app.description': { ru: 'Головоломка для VK Mini Apps', en: 'Puzzle game for VK Mini Apps' },

  'mode.boss': { ru: 'БОСС', en: 'BOSS' },
  'mode.daily': { ru: 'УРОВЕНЬ ДНЯ', en: 'DAILY' },
  'mode.practice': { ru: 'ТРЕНИРОВКА', en: 'PRACTICE' },
  'level.cap': { ru: 'Уровень', en: 'Level' },

  'hearts.aria': { ru: 'Жизни: {n} из {max}', en: 'Lives: {n} of {max}' },
  'btn.daily': { ru: 'Испытание дня', en: 'Daily Challenge' },
  'btn.skins': { ru: 'Магазин скинов', en: 'Skin Shop' },
  'btn.soundOn': { ru: 'Звук включён', en: 'Sound on' },
  'btn.soundOff': { ru: 'Звук выключен', en: 'Sound off' },
  'btn.restartLevel': { ru: 'Начать уровень заново', en: 'Restart level' },
  'btn.pause': { ru: 'Пауза', en: 'Pause' },
  'btn.resume': { ru: 'Продолжить', en: 'Continue' },

  'canvas.aria': { ru: 'Игровое поле', en: 'Game board' },
  'counter.left': { ru: 'Осталось', en: 'Left' },
  'counter.aria': { ru: 'Осталось гусениц: {n}', en: 'Worms left: {n}' },

  /* --- Пауза --- */
  'pause.title': { ru: 'Пауза', en: 'Pause' },
  'pause.text': { ru: 'Нажми ▶, чтобы продолжить', en: 'Tap ▶ to continue' },
  'pause.levels': { ru: 'Уровни', en: 'Levels' },
  'pause.levelsAria': { ru: 'Выбор уровня', en: 'Level select' },

  'zoom.aria': { ru: 'Масштаб поля', en: 'Board zoom' },
  'zoom.sliderAria': { ru: 'Масштаб от 0.5x до 4.5x', en: 'Zoom from 0.5x to 4.5x' },

  /* --- Бустеры --- */
  'booster.hint': { ru: 'Подсказка', en: 'Hint' },
  'booster.net': { ru: 'Сачок', en: 'Net' },
  'booster.flip': { ru: 'Разворот', en: 'Flip' },
  'booster.prompt.net': {
    ru: 'Сачок активен: нажмите на гусеницу, чтобы поймать её',
    en: 'Net is active: tap a worm to catch it',
  },
  'booster.prompt.flip': {
    ru: 'Разворот активен: нажмите на гусеницу, чтобы развернуть её',
    en: 'Flip is active: tap a worm to flip it',
  },
  'booster.ariaMax': {
    ru: '{name}. Зарядов: {charges}. Максимум',
    en: '{name}. Charges: {charges}. Max',
  },
  'booster.ariaEmpty': {
    ru: '{name}. Зарядов нет. Следующий через {time}. Нажмите, чтобы пополнить за рекламу',
    en: '{name}. No charges. Next in {time}. Tap to refill with an ad',
  },
  'booster.ariaNext': {
    ru: '{name}. Зарядов: {charges}. Следующий через {time}. «+🎬» — пополнить до {max} за рекламу',
    en: '{name}. Charges: {charges}. Next in {time}. "+🎬" — refill to {max} with an ad',
  },
  'toast.boosterRestored': {
    ru: 'Восстановлен заряд: {names}',
    en: 'Charge restored: {names}',
  },
  'toast.adUnavailable': {
    ru: 'Реклама сейчас недоступна — попробуйте ещё раз',
    en: 'Ad is unavailable right now — try again',
  },
  'toast.boosterRefilled': {
    ru: '«{name}» пополнен до {max} 🎬',
    en: '“{name}” refilled to {max} 🎬',
  },
  'toast.nobodyCanMove': {
    ru: 'Сейчас никто не может уползти',
    en: 'Nobody can escape right now',
  },
  'toast.frozen': {
    ru: 'Змейка во льду — сначала расколи лёд',
    en: 'The worm is frozen — break the ice first',
  },
  'toast.asleep': {
    ru: 'Змейка спит — выпусти змеек того же цвета',
    en: 'The worm is asleep — clear worms of the same color',
  },
  'toast.locked': {
    ru: 'Замок закрыт — сначала выпусти змейку с ключом',
    en: 'The lock is shut — free the key worm first',
  },
  'toast.lockedLevel': {
    ru: 'Замок закрыт: сначала выпусти змейку с ключом',
    en: 'Lock is shut: free the key worm first',
  },
  'toast.levelLocked': {
    ru: 'Пройдите предыдущий уровень, чтобы открыть',
    en: 'Complete previous level to unlock',
  },
  'toast.campaignDone': {
    ru: 'Кампания пройдена! Дальше — бесконечные уровни.',
    en: 'Campaign complete! Endless levels ahead.',
  },
  'toast.practiceDone': {
    ru: 'Тренировка пройдена! «Ещё тренировка» — новый клубок',
    en: 'Practice complete! "Practice Again" gives you a new tangle',
  },
  'toast.dailyAlreadyDone': {
    ru: 'Награда за сегодня уже получена. Новое испытание — завтра!',
    en: 'Today’s reward is already claimed. New challenge tomorrow!',
  },
  'toast.dailyReward': {
    ru: 'Награда дня: +1 заряд «{name}»!',
    en: 'Daily reward: +1 charge of {name}!',
  },

  /* --- Победа и таблица лидеров --- */
  'win.title': { ru: 'Победа!', en: 'Victory!' },
  'win.bossDefeated': { ru: 'Босс повержен!', en: 'Boss defeated!' },
  'win.levelAria': { ru: 'Уровень пройден', en: 'Level complete' },
  'win.statsAria': { ru: 'Результат уровня', en: 'Level result' },
  'win.levelTitle': { ru: 'Уровень {n}', en: 'Level {n} Complete!' },
  'win.dailyTitle': { ru: 'Уровень дня', en: 'Daily Challenge' },
  'win.practiceTitle': { ru: 'Тренировка', en: 'Practice' },
  'win.yourTime': { ru: 'Ваше время', en: 'Your Time' },
  'win.newRecord': { ru: 'Новый рекорд!', en: 'New Record!' },
  'win.bestTime': { ru: 'Лучшее время', en: 'Best Time' },
  'win.you': { ru: 'Вы', en: 'You' },
  'win.playerFallback': { ru: 'Игрок {n}', en: 'Player {n}' },
  'btn.continue': { ru: 'Продолжить', en: 'Continue' },
  'btn.practiceAgain': { ru: 'Ещё тренировка', en: 'Practice Again' },
  'btn.backToLevel': { ru: 'Вернуться к уровню', en: 'Back to Level' },
  'btn.leaderboard': { ru: 'Таблица лидеров', en: 'Leaderboard' },
  'leaderboard.hint': {
    ru: 'Таблица лидеров доступна на платформе (Ваш рекорд: Уровень {level})',
    en: 'Leaderboard is available on the platform (Your record: Level {level})',
  },
  'level.lockedAria': {
    ru: 'Уровень {n} закрыт. Пройдите предыдущий уровень',
    en: 'Level {n} is locked. Complete the previous level',
  },
  'level.bossAria': { ru: 'Босс-уровень {n}', en: 'Boss level {n}' },
  'level.gotoAria': { ru: 'Перейти на уровень {n}', en: 'Go to level {n}' },

  /* --- Магазин скинов --- */
  'skins.title': { ru: 'Магазин скинов', en: 'Skin Shop' },
  'skins.sub': { ru: 'Смотри рекламу — открывай новых змеек', en: 'Watch ads to unlock new worms' },
  'skins.close': { ru: 'Закрыть магазин', en: 'Close shop' },
  'skins.previewAria': { ru: 'Змейка в скине «{name}»', en: 'Worm with the {name} skin' },
  'skins.selected': { ru: 'Выбрано', en: 'Selected' },
  'skins.select': { ru: 'Выбрать', en: 'Select' },
  'skins.unlock': { ru: 'Открыть ({watched}/{required} 🎬)', en: 'Unlock ({watched}/{required} 🎬)' },
  'skins.adLoading': { ru: 'Показ рекламы…', en: 'Loading ad…' },
  'skins.chosen': { ru: 'Скин «{name}» выбран', en: '“{name}” skin selected' },
  'skins.unlocked': { ru: 'Скин «{name}» открыт и выбран!', en: '“{name}” skin unlocked and selected!' },
  'skins.watched': { ru: 'Просмотр засчитан: {watched}/{required} 🎬', en: 'View counted: {watched}/{required} 🎬' },
  'skins.adFail': {
    ru: 'Реклама не была просмотрена. Попробуйте ещё раз',
    en: 'Ad was not watched. Try again',
  },
  'skins.neon.name': { ru: 'Неоновая классика', en: 'Neon Classic' },
  'skins.neon.desc': {
    ru: 'Классическое неоновое свечение — открыт сразу',
    en: 'Classic neon glow — unlocked from the start',
  },
  'skins.newyear.name': { ru: 'Новогодние', en: 'New Year' },
  'skins.newyear.desc': {
    ru: 'Карамельные красно-белые полоски и шапка Санты',
    en: 'Candy red-and-white stripes and a Santa hat',
  },
  'skins.love.name': { ru: 'Влюблённые', en: 'Lovebirds' },
  'skins.love.desc': {
    ru: 'Розовый неон, сердечки на сегментах и глазки-сердечки',
    en: 'Pink neon, heart segments and heart-shaped eyes',
  },
  'skins.gems.name': { ru: 'Самоцветы', en: 'Gemstones' },
  'skins.gems.desc': {
    ru: 'Рубин, изумруд, сапфир и аметист с яркими гранями',
    en: 'Ruby, emerald, sapphire and amethyst with bright facets',
  },
  'skins.gold.name': { ru: 'Золотой дракон', en: 'Golden Dragon' },
  'skins.gold.desc': {
    ru: 'Переливающееся золото, блики и золотой неон',
    en: 'Shimmering gold, sparkles and golden neon',
  },

  /* --- Испытание дня --- */
  'daily.aria': { ru: 'Испытание дня', en: 'Daily Challenge' },
  'daily.title': { ru: 'Испытание дня', en: 'Daily Challenge' },
  'daily.sub': { ru: 'Поле 19×19 и очень много гусениц', en: '19×19 board and lots of worms' },
  'daily.close': { ru: 'Закрыть испытание', en: 'Close challenge' },
  'daily.today': { ru: 'Сегодня', en: 'Today' },
  'daily.statusDone': {
    ru: 'Пройдено сегодня — награда получена',
    en: 'Completed today — reward claimed',
  },
  'daily.statusPending': {
    ru: 'Не пройдено — забери награду!',
    en: 'Not completed — claim your reward!',
  },
  'daily.next': { ru: 'Новое испытание через', en: 'New challenge in' },
  'daily.hintHtml': {
    ru: 'Награда за прохождение — <b>+1 заряд случайного бустера</b>. Один раз в день.',
    en: 'Reward for completion — <b>+1 charge of a random booster</b>. Once a day.',
  },
  'daily.play': { ru: 'Играть уровень дня', en: 'Play Daily' },
  'daily.practiceTitle': { ru: 'Тренировка', en: 'Practice' },
  'daily.practiceSub': {
    ru: 'Случайный сложный уровень без награды',
    en: 'Random hard level without a reward',
  },
  'daily.practiceAria': {
    ru: 'Тренировка. Случайный сложный уровень без награды',
    en: 'Practice. Random hard level without a reward',
  },
  'daily.back': { ru: 'Вернуться к обычным уровням', en: 'Back to Levels' },

  /* --- Внутриигровые экраны (js/game.js) --- */
  'game.adContinue': { ru: 'Продолжить за рекламу 🎬', en: 'Continue (Ad) 🎬' },
  'game.adLoading': { ru: 'Показ рекламы…', en: 'Loading ad…' },
  'game.loseTitle': { ru: 'Сердца кончились', en: 'Out of Hearts' },
  'game.loseText': {
    ru: 'Гусеницы ещё на поле — посмотри рекламу и продолжи с того же места',
    en: 'Worms are still on the board — watch an ad and continue from where you left off',
  },
  'game.loseTextUsed': {
    ru: 'Реклама за продолжение на этом уровне уже использована',
    en: 'The continue ad has already been used on this level',
  },
  'game.restart': { ru: 'Начать заново', en: 'Restart' },
};

/* Названия месяцев для даты «Уровня дня» */
const MONTHS = {
  ru: [
    'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
  ],
  en: [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ],
};

const SUPPORTED = ['ru', 'en'];

/** Приводит строку языка к 'ru' или 'en' (или '' если язык не поддерживается). */
function normalizeLang(raw) {
  if (typeof raw !== 'string') return '';
  const value = raw.trim().toLowerCase();
  if (value.startsWith('ru')) return 'ru';
  if (value.startsWith('en')) return 'en';
  return '';
}

function readGPLang() {
  try {
    const gp = (typeof window !== 'undefined' && (window.__gpInstance || window.gp)) || null;
    if (gp && typeof gp.language === 'string') return normalizeLang(gp.language);
  } catch (error) {
    console.warn('[i18n] не удалось прочитать язык GamePush:', error);
  }
  return '';
}

function readQueryLang() {
  try {
    const params = new URLSearchParams(window.location.search || '');
    return normalizeLang(params.get('lang') || '');
  } catch (error) {
    return '';
  }
}

function readNavigatorLang() {
  try {
    const list = [];
    if (navigator.language) list.push(navigator.language);
    if (Array.isArray(navigator.languages)) list.push(...navigator.languages);
    for (const item of list) {
      const lang = normalizeLang(item);
      if (lang) return lang;
    }
  } catch (error) {
    // игнорируем
  }
  return 'ru';
}

/** Определяет язык: GamePush → ?lang= → язык браузера. */
export function detectLanguage() {
  return readGPLang() || readQueryLang() || readNavigatorLang();
}

let currentLang = detectLanguage();

/** Текущий язык интерфейса ('ru' или 'en'). */
export function getLang() {
  return currentLang;
}

/** Принудительно задаёт язык (используется при смене языка платформы). */
export function setLang(lang) {
  const next = normalizeLang(lang);
  if (!next || next === currentLang) return currentLang;
  currentLang = next;
  applyTranslations();
  return currentLang;
}

/** Названия месяцев текущего языка (для даты «Уровня дня»). */
export function getMonths() {
  return MONTHS[currentLang] || MONTHS.ru;
}

/**
 * Перевод по ключу с подстановкой переменных.
 * @param {string} key ключ словаря
 * @param {Record<string, string|number>} [vars] значения для {name}
 * @returns {string}
 */
export function t(key, vars) {
  const entry = DICT[key];
  let text = entry ? (entry[currentLang] || entry.ru || key) : key;
  if (vars) {
    text = text.replace(/\{(\w+)\}/g, (match, name) => (
      Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
    ));
  }
  return text;
}

/**
 * Обновляет статические узлы разметки:
 *   data-i18n         — textContent
 *   data-i18n-html    — innerHTML (для строк с тегами)
 *   data-i18n-aria    — aria-label
 *   data-i18n-title   — title
 *   data-i18n-content — content (meta)
 * Затем шлёт событие 'i18n:change', чтобы динамические блоки перерисовались.
 */
export function applyTranslations() {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = currentLang;

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-html]').forEach((el) => {
    el.innerHTML = t(el.dataset.i18nHtml);
  });
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    el.setAttribute('aria-label', t(el.dataset.i18nAria));
  });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.setAttribute('title', t(el.dataset.i18nTitle));
  });
  document.querySelectorAll('[data-i18n-content]').forEach((el) => {
    el.setAttribute('content', t(el.dataset.i18nContent));
  });

  try {
    window.dispatchEvent(new CustomEvent('i18n:change', { detail: { lang: currentLang } }));
  } catch (error) {
    // CustomEvent недоступен — просто пропускаем
  }
}

/**
 * Перепроверяет язык (например, после инициализации GamePush) и обновляет интерфейс.
 * @returns {boolean} изменился ли язык
 */
export function syncLanguage() {
  const next = detectLanguage();
  const changed = next !== currentLang;
  currentLang = next;
  applyTranslations();
  return changed;
}

/* Глобальные хелперы для разметки (onGPInit в index.html) */
if (typeof window !== 'undefined') {
  window.__i18n = { t, getLang, setLang, detectLanguage, syncLanguage, applyTranslations, getMonths };
  window.__syncI18n = syncLanguage;
}

/* Применяем переводы сразу при загрузке страницы */
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => applyTranslations(), { once: true });
  } else {
    applyTranslations();
  }
}


