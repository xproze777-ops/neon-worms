/**
 * js/game.js — игровая логика и отрисовка поля с гусеницами.
 *
 * Уровни берутся из js/levels.js (getLevel), прогресс сохраняется через js/vk.js.
 * Панель управления в js/main.js общается с игрой событиями window:
 *   game:restart, game:pause, game:sound, game:zoomchange, game:firstinput,
 *   game:booster { type: 'hint' } — бустер «Подсказка»,
 *   game:boostermode { mode: 'net' | 'flip' | null } — режим выбора цели
 * Игра отвечает событиями:
 *   game:levelchange { level }, game:heartchange { hearts },
 *   game:boosterused { type, ok } — заряд бустера можно списывать только при ok === true
 *   game:locked { id, color } — первый тап по запертой змейке на уровне (подсказка)
 *   game:win { level, boss, finished, shapeName, mode, time, wormCount } — уровень пройден
 *   (экран победы, панель результата и мини-топ времени — js/main.js)
 * Кнопка «Продолжить» на экране победы присылает game:wincontinue — игра грузит следующий уровень.
 * Окно поражения: кнопка «Продолжить за рекламу» (доступна 1 раз за попытку уровня)
 * отправляет game:adcontinue — рекламу показывает js/main.js через js/vk.js
 * (showRewardedAd). Результат приходит событием game:adcontinue-result { ok }:
 * игра восстанавливает все 3 сердца и продолжает уровень с того же места.
 *
 * «Уровень дня» и «Тренировка» (js/levels.js, getDailyLevel):
 * один и тот же клубок на всю календарную дату (mode: 'daily') или новый случайный
 * на каждый запуск (mode: 'practice'). Номер обычного уровня при этом не меняется —
 * он хранится в state.mainLevel, а сам испытание — в state.specialLevel.
 * API игры: startDaily(dateSeed), startPractice(), backToMainLevel(), getMode().
 *
 * «Парные змейки» (с 6-го уровня): две соседние по порядку разборки змейки связаны
 * неоновой нитью за хвосты (одинаковый pairId). Нажатие на любую из них запускает
 * сразу обе; если у одной впереди препятствие — она врезается (минус 1 сердце на
 * двоих), а напарница только «дёргается» и остаётся на месте.
 *
 * «Ледяные змейки» (с 5-го уровня, флаг frozen): змейка скована ледяной коркой
 * и не уползает — тап по ней только даёт дрожь и глухой ледяной стук, сердце
 * не списывается. Лёд раскалывается с анимацией осколков, когда любая змейка,
 * касающаяся её по горизонтали или вертикали (levels.js морозит только тех,
 * у кого соседка уползает раньше), успешно покидает поле или ловится сачком.
 * «Разворот» на ледяную змейку не действует, «Сачок» берёт и её.
 *
 * «Спящие змейки» (с 10-го уровня, счётчик sleepMoves): над головой висит неоновый
 * бейдж «Zzz» с числом оставшихся ходов, глазки закрыты, свечение приглушено.
 * Тап по спящей змейке только сонно покачивает её — она не едет и сердце не
 * отнимает. Просыпается змейка ТОЛЬКО от змеек своего цвета: каждый уход
 * одноцветной змейки (или её поимка сачком) уменьшает счётчик на 1, змейки
 * других цветов сон не трогают. На нуле змейка открывает глаза со вспышкой.
 * Ошибка игрока (удар с потерей сердца) возвращает +1 к счётчику, но не выше
 * initialSleepMoves. «Сачок» берёт спящую сразу, «Подсказка» и «Разворот» её
 * не берут, пока счётчик не дошёл до 0.
 *
 * «Ключ и Замок» (с 15-го уровня, поля keyId / lockId / lockColor): на поле есть
 * пара связанных змеек одного неонового цвета. На змейке с ключом нарисован ключ,
 * на запертой — замок. Пока замок закрыт, змейка не уползает: тап только
 * покачивает её, сердце не списывается. Как только змейка с ключом покидает поле
 * (или попадает в сачок), замок открывается со вспышкой и змейка снова свободна.
 * «Сачок» берёт и запертую змейку, «Подсказка» и «Разворот» её игнорируют.
 * При наведении мыши подсвечиваются оба конца связки, между ними бежит пунктир.
 *
 * «Комбо» за скорость: если змейки уходят (или ловятся сачком) чаще, чем раз
 * в 2.2 с, звук ухода поднимается по мажорной пентатонике (до 12 шагов),
 * с 3-го шага добавляется тихий обертон на октаву выше. Ошибка с потерей
 * сердца, новый уровень и рестарт сбрасывают серию. Парная змейка (pairId)
 * считается одним шагом и звучит восходящим двойным аккордом.
 */

import { getLevel, getDailyLevel, TOTAL_LEVELS } from './levels.js';
import { saveProgress } from './vk.js';
import { getActiveSkinId, drawSkinBody, drawSkinHead, skinHeartEyes } from './skins.js';
import { t } from './i18n.js';

const SOUND_KEY = 'gusw_sound';
const MAX_HEARTS = 3;
/** Надпись кнопки «Продолжить за рекламу» (по текущему языку). */
function adContinueLabel() {
  return t('game.adContinue');
}
const WORM_SPEED = 10;         // клеток в секунду
const WINK_TIME = 0.3;         // подмигивание перед уползанием, сек
const CHARGE_SPEED = 12;       // рывок к препятствию перед ударом, клеток/с
const STUN_TIME = 2.0;         // оглушение после столкновения, сек
const STUN_FADE = 0.3;         // затухание звёздочек и красных глаз, сек
const STUN_SPIN = 5.5;         // скорость вращения звёздочек, рад/с
const SHAKE_TIME = 0.45;       // тряска поля, сек
const HINT_TIME = 3;           // подсветка подсказки, сек
const CAPTURE_TIME = 0.55;     // анимация «Сачка» (вспышка и пузырьки), сек
const NUDGE_TIME = 0.5;        // «дёрнулась и вернулась» напарница пары, сек
const NUDGE_DIST = 0.85;       // насколько клеток она при этом выезжает
const FROZEN_SHIVER_TIME = 0.55;  // дрожь ледяной змейки от тапа, сек
const FROZEN_SHIVER_STEP = 0.12;  // амплитуда дрожи, в клетках
const THAW_TIME = 0.7;            // анимация раскалывания льда, сек
const SLEEP_SWAY_TIME = 0.6;      // сонное покачивание спящей змейки от тапа, сек
const SLEEP_SWAY_STEP = 0.09;     // амплитуда сонного покачивания, в клетках
const SLEEP_DIM = 0.42;           // приглушение свечения спящей змейки
const WAKE_TIME = 0.7;            // вспышка пробуждения спящей змейки, сек
const SLEEP_BOOST_TIME = 0.9;     // всплеск «Zzz» после ошибки игрока (сон +1), сек
const LOCK_SHAKE_TIME = 0.55;     // покачивание запертой змейки от тапа, сек
const LOCK_SHAKE_STEP = 0.11;     // амплитуда покачивания запертой змейки, в клетках
const UNLOCK_TIME = 0.85;         // вспышка открытия замка, сек
// «Комбо»: быстрые уборки змеек подряд — звук поднимается по нотам
const COMBO_WINDOW = 2200;        // мс: уборки чаще — шаг комбо растёт, реже — серия сбрасывается
const COMBO_MAX = 12;             // потолок серии: выше звук ушёл бы в ультразвук
const COMBO_PAIR_GAP = 0.07;      // с: задержка второй ноты за парную змейку (двойной аккорд)
const COMBO_BASE_FREQ = 330;      // Гц: базовая нота серии
// мажорная пентатоника с октавами — серия из 10–12 змеек звучит музыкально
const COMBO_SEMITONES = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26];
const EXIT_MARGIN = 12;        // запас клеток за краем поля для «улёта»
const PAN_THRESHOLD = 9;       // px: меньше сдвиг — это клик, больше — перетаскивание поля
const PAN_KEEP_VISIBLE = 72;   // px: сколько поля обязано оставаться в кадре при перетаскивании
// 1.5 достаточно для чёткой картинки на телефоне: DPR 3x только зря
// расходует память и время GPU (особенно на больших полях)
const MAX_DPR = 1.5;
// границы масштаба поля: от «всё поле целиком» до «одна клетка крупно»
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4.5;
// на больших полях (21x21 и больше) уровень открывается уже приближенным
const AUTO_ZOOM_FROM = 21;
const AUTO_ZOOM_MIN = 1.5;
const AUTO_ZOOM_MAX = 2.2;
const STYLE_ID = 'gusw-game-styles';

/* ---------- Стили оверлея победы/поражения ---------- */
const OVERLAY_CSS = `
.gs-overlay {
  position: absolute;
  inset: 0;
  z-index: 6;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 16px;
  background: rgba(15, 19, 26, 0.74);
  -webkit-backdrop-filter: blur(4px);
  backdrop-filter: blur(4px);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.22s ease;
}
.gs-overlay.is-open {
  opacity: 1;
  pointer-events: auto;
}
.gs-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  max-width: 86%;
  padding: 20px 24px;
  border-radius: 18px;
  text-align: center;
  background: rgba(35, 41, 54, 0.94);
  border: 1px solid rgba(69, 224, 255, 0.3);
  box-shadow: 0 0 26px rgba(69, 224, 255, 0.2);
}
.gs-title {
  font-size: 17px;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #eaf4ff;
}
.gs-text {
  font-size: 12px;
  color: #8b98b3;
}
.gs-btn {
  margin-top: 4px;
  padding: 10px 22px;
  border-radius: 12px;
  border: 1px solid rgba(69, 224, 255, 0.55);
  background: rgba(69, 224, 255, 0.14);
  color: #eaf4ff;
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: transform 0.12s ease, box-shadow 0.2s ease;
}
.gs-btn:active {
  transform: scale(0.95);
  box-shadow: 0 0 18px rgba(69, 224, 255, 0.4);
}
.gs-btn--danger {
  border-color: rgba(255, 71, 87, 0.6);
  background: rgba(255, 71, 87, 0.16);
  box-shadow: 0 0 16px rgba(255, 71, 87, 0.22);
}
/* «Продолжить за рекламу»: главное спасительное действие — зелёно-золотой неон */
.gs-btn--ad {
  margin-top: 6px;
  padding: 12px 26px;
  min-width: 200px;
  border: 1px solid rgba(190, 255, 120, 0.9);
  background: linear-gradient(135deg, #1fc96a 0%, #8ef05a 45%, #ffd75e 100%);
  color: #0d2412;
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.02em;
  text-shadow: 0 1px 0 rgba(255, 255, 255, 0.45);
  box-shadow: 0 0 16px rgba(120, 255, 120, 0.5), 0 0 34px rgba(255, 214, 90, 0.3);
  animation: gs-ad-pulse 1.8s ease-in-out infinite;
}
.gs-btn--ad:active {
  transform: scale(0.96);
  box-shadow: 0 0 24px rgba(150, 255, 120, 0.75), 0 0 40px rgba(255, 214, 90, 0.45);
}
.gs-btn--ad:disabled {
  cursor: default;
  filter: saturate(0.55) brightness(0.85);
  animation: none;
}
@keyframes gs-ad-pulse {
  0%, 100% {
    box-shadow: 0 0 14px rgba(120, 255, 120, 0.45), 0 0 30px rgba(255, 214, 90, 0.25);
  }
  50% {
    box-shadow: 0 0 22px rgba(150, 255, 120, 0.75), 0 0 44px rgba(255, 214, 90, 0.45);
  }
}
`;

/* ---------- Мелкие утилиты ---------- */

function clampLevelNumber(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

function inBounds(x, y, cols, rows) {
  return x >= 0 && y >= 0 && x < cols && y < rows;
}

function readMutePreference() {
  try {
    return window.localStorage.getItem(SOUND_KEY) === '0';
  } catch (error) {
    return false;
  }
}

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = OVERLAY_CSS;
  document.head.appendChild(style);
}

function roundRect(context, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  context.beginPath();
  if (typeof context.roundRect === 'function') {
    context.roundRect(x, y, w, h, radius);
    return;
  }
  context.moveTo(x + radius, y);
  context.lineTo(x + w - radius, y);
  context.arcTo(x + w, y, x + w, y + radius, radius);
  context.lineTo(x + w, y + h - radius);
  context.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  context.lineTo(x + radius, y + h);
  context.arcTo(x, y + h, x, y + h - radius, radius);
  context.lineTo(x, y + radius);
  context.arcTo(x, y, x + radius, y, radius);
  context.closePath();
}

/** Плавно смешивает два цвета [r, g, b] и возвращает css-строку. */
function mixRgb(r1, g1, b1, r2, g2, b2, t) {
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(r1 + (r2 - r1) * k);
  const g = Math.round(g1 + (g2 - g1) * k);
  const b = Math.round(b1 + (b2 - b1) * k);
  return `rgb(${r}, ${g}, ${b})`;
}


/**
 * Создаёт игру и вешает её на готовый canvas.
 * @param {{ canvas: HTMLCanvasElement, holder: HTMLElement, level?: number, muted?: boolean }} options
 * @returns {object|null}
 */
export function createGame(options) {
  const config = options || {};
  const canvas = config.canvas;
  const holder = config.holder || (canvas ? canvas.parentElement : null);
  if (!canvas || !holder) {
    console.warn('[game] не найден canvas или контейнер поля');
    return null;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    console.warn('[game] не удалось получить 2d-контекст canvas');
    return null;
  }

  injectStyles();

  const view = { w: 0, h: 0, dpr: 1, scale: 0 };
  const board = { x: 0, y: 0, baseX: 0, baseY: 0, cell: 24, cols: 9, rows: 9, w: 0, h: 0 };
  /** Видимая часть поля в клетках — по ней отсекаем отрисовку на больших уровнях. */
  const cull = { left: 0, right: 0, top: 0, bottom: 0 };

  const state = {
    level: clampLevelNumber(config.level),
    hearts: MAX_HEARTS,
    phase: 'play',            // play | win | lose
    adReviveUsed: false,      // «Продолжить за рекламу»: 1 раз за попытку уровня
    adRevivePending: false,   // реклама за продолжение сейчас показывается
    paused: false,
    muted: config.muted === undefined ? readMutePreference() : !!config.muted,
    zoom: 1,
    // во сколько раз игрок сам приблизил/отъехал поле относительно авто-масштаба
    // уровня: переносится на следующий уровень (ползунок, колесо, «щипок»)
    zoomFactor: 1,
    worms: [],
    mask: [],
    silhouette: null,         // «БОСС»: маска силуэта (1 — клетка силуэта) для подсветки поля
    isBoss: false,
    shapeName: '',
    // режим игры: 'normal' — обычные уровни, 'daily' — «Уровень дня», 'practice' — «Тренировка»
    mode: 'normal',
    // обычный уровень игрока: в него возвращаемся из «Уровня дня» и пробного режима
    mainLevel: clampLevelNumber(config.level),
    // готовый уровень дня/пробный — для рестарта того же клубка
    specialLevel: null,
    shake: 0,
    shakeX: 0,
    shakeY: 0,
    time: 0,                  // общее время анимаций (пульсация неоновой нити)
    elapsed: 0,               // время прохождения уровня, сек (паузы не считаются)
    // «Комбо»: сколько змеек убрано подряд быстро и когда ушла последняя
    comboCount: 0,
    lastClearTime: 0,
    hint: 0,
    boosterMode: null,        // null | 'net' | 'flip' — режим выбора цели
    lockTipShown: false,      // «Ключ и Замок»: подсказку на уровне показываем один раз
    rafId: 0,
    lastTs: 0,
    bg: null,
    bgDirty: true,
    grid: null,               // скрытый canvas с подложкой клеток и силуэтом босса
    gridDirty: true,          // подложку нужно перерисовать (новый уровень)
    gridPx: 0,                // пикселей на клетку во внутреннем кэше подложки
    destroyed: false,
  };

  /* ---------- Оверлей победы / поражения ---------- */

  const overlay = document.createElement('div');
  overlay.className = 'gs-overlay';

  const card = document.createElement('div');
  card.className = 'gs-card';

  const overlayTitle = document.createElement('span');
  overlayTitle.className = 'gs-title';

  const overlayText = document.createElement('span');
  overlayText.className = 'gs-text';

  const overlayButton = document.createElement('button');
  overlayButton.type = 'button';
  overlayButton.className = 'gs-btn';

  // «Продолжить за рекламу» — над «Начать заново» (см. showOverlay)
  const overlayAdButton = document.createElement('button');
  overlayAdButton.type = 'button';
  overlayAdButton.className = 'gs-btn gs-btn--ad';
  overlayAdButton.textContent = adContinueLabel();
  overlayAdButton.hidden = true;

  card.appendChild(overlayTitle);
  card.appendChild(overlayText);
  card.appendChild(overlayAdButton);
  card.appendChild(overlayButton);
  overlay.appendChild(card);
  holder.appendChild(overlay);

  /* ---------- Счётчик оставшихся гусениц ---------- */

  let counter = document.getElementById('worms-left');
  let counterValue = document.getElementById('worms-left-value');

  if (!counter || !counterValue) {
    // страховка, если разметки счётчика нет в index.html
    counter = document.createElement('div');
    counter.id = 'worms-left';
    counter.className = 'worms-left';
    counter.innerHTML =
      '<span class="worms-left__icon" aria-hidden="true">🐍</span>' +
      '<span class="worms-left__text">' +
      '<span class="worms-left__cap">' + t('counter.left') + '</span>' +
      '<span id="worms-left-value" class="worms-left__num">0</span>' +
      '</span>';
    holder.appendChild(counter);
    counterValue = document.getElementById('worms-left-value');
  }
  counter.setAttribute('role', 'status');
  counter.setAttribute('aria-live', 'polite');

  let counterShown = -1;

  /** Сколько гусениц ещё на поле. Пойманная сачком уже не считается. */
  function updateCounter() {
    if (!counter || !counterValue) return;
    let left = 0;
    for (let i = 0; i < state.worms.length; i += 1) {
      const wormState = state.worms[i].state;
      if (wormState !== 'gone' && wormState !== 'capturing') left += 1;
    }
    if (left === counterShown) return;
    counterShown = left;
    counterValue.textContent = String(left);
    counter.classList.toggle('is-empty', left === 0);
    counter.setAttribute('aria-label', t('counter.aria', { n: left }));
  }

  let overlayAction = 'next';

  overlayButton.addEventListener('click', () => {
    if (overlayAction === 'retry') restartLevel();
    else nextLevel();
  });

  overlayAdButton.addEventListener('click', requestAdContinue);

  /** «Продолжить за рекламу»: просим js/main.js показать Rewarded-рекламу. */
  function requestAdContinue() {
    if (state.phase !== 'lose' || state.adReviveUsed || state.adRevivePending) return;
    state.adRevivePending = true;
    overlayAdButton.disabled = true;
    overlayAdButton.textContent = t('game.adLoading');
    emit('game:adcontinue', { level: state.level, mode: state.mode });
  }

  /** Результат рекламы из js/main.js: ok — восстанавливаем 3 сердца и играем дальше. */
  function onAdContinueResult(event) {
    const ok = !!(event.detail && event.detail.ok);
    state.adRevivePending = false;
    overlayAdButton.disabled = false;
    overlayAdButton.textContent = adContinueLabel();
    if (!ok || state.phase !== 'lose') return;
    state.adReviveUsed = true;   // 1 раз за попытку уровня
    state.hearts = MAX_HEARTS;   // полностью восстанавливаем все сердца
    state.phase = 'play';
    hideOverlay();
    emitHearts();                // иконки в верхней панели
    playSound('revive');
  }

  function showOverlay(title, text, buttonLabel, action, danger, adLabel) {
    overlayTitle.textContent = title;
    overlayText.textContent = text;
    overlayButton.textContent = buttonLabel;
    overlayAction = action;
    overlayButton.classList.toggle('gs-btn--danger', !!danger);
    // кнопка продолжения за рекламу — над «Начать заново», пока не использована
    overlayAdButton.hidden = !adLabel;
    overlayAdButton.disabled = false;
    overlayAdButton.textContent = adLabel || adContinueLabel();
    overlay.classList.add('is-open');
  }

  function hideOverlay() {
    overlay.classList.remove('is-open');
    state.adRevivePending = false;
    overlayAdButton.disabled = false;
    overlayAdButton.textContent = adContinueLabel();
  }

  /** Смена языка: обновляем надписи открытого окна поражения и счётчик. */
  function refreshTexts() {
    if (state.phase === 'lose') {
      const adLabel = state.adReviveUsed ? null : adContinueLabel();
      overlayTitle.textContent = t('game.loseTitle');
      overlayText.textContent = state.adReviveUsed ? t('game.loseTextUsed') : t('game.loseText');
      overlayButton.textContent = t('game.restart');
      overlayAdButton.hidden = !adLabel;
      overlayAdButton.textContent = state.adRevivePending ? t('game.adLoading') : (adLabel || adContinueLabel());
    } else if (overlayAdButton.textContent !== t('game.adLoading')) {
      overlayAdButton.textContent = adContinueLabel();
    }
    // подпись счётчика (в разметке обновляется через data-i18n, здесь — страховка)
    const capNode = counter ? counter.querySelector('.worms-left__cap') : null;
    if (capNode) capNode.textContent = t('counter.left');
    counterShown = -1;
    updateCounter();
  }
  window.addEventListener('i18n:change', refreshTexts);

  /* ---------- Звук (WebAudio, включается после первого касания) ---------- */

  let audioCtx = null;

  function ensureAudio() {
    if (state.muted) return null;
    try {
      if (!audioCtx) {
        const Ctor = window.AudioContext || window.webkitAudioContext;
        if (!Ctor) return null;
        audioCtx = new Ctor();
      }
      if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        audioCtx.resume();
      }
      return audioCtx;
    } catch (error) {
      audioCtx = null;
      return null;
    }
  }

  function tone(frequency, duration, type, volume, delay) {
    const audio = ensureAudio();
    if (!audio) return;
    const start = audio.currentTime + (delay || 0);
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume || 0.05, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(start);
    osc.stop(start + duration + 0.03);
  }

  /**
   * Короткий звук игры.
   * @param {string} name
   * @param {number} [comboStep] для 'clear': номер шага серии (1..COMBO_MAX)
   * @param {number} [extraDelay] для 'clear': задержка ноты, сек
   */
  function playSound(name, comboStep, extraDelay) {
    if (state.muted) return;
    if (name === 'move') {
      tone(620, 0.1, 'triangle', 0.05, 0);
      tone(880, 0.12, 'triangle', 0.04, 0.05);
    } else if (name === 'bump') {
      tone(150, 0.22, 'sawtooth', 0.05, 0);
    } else if (name === 'wink') {
      tone(940, 0.07, 'sine', 0.035, 0);
      tone(1180, 0.09, 'sine', 0.03, 0.06);
    } else if (name === 'win') {
      tone(523, 0.16, 'sine', 0.05, 0);
      tone(659, 0.16, 'sine', 0.05, 0.1);
      tone(784, 0.2, 'sine', 0.05, 0.2);
      tone(1046, 0.26, 'sine', 0.05, 0.3);
    } else if (name === 'lose') {
      tone(330, 0.2, 'sine', 0.05, 0);
      tone(247, 0.22, 'sine', 0.05, 0.14);
      tone(165, 0.3, 'sine', 0.05, 0.28);
    } else if (name === 'revive') {
      // восстановление сердец за рекламу — светлый «спасительный» аккорд
      tone(523, 0.12, 'sine', 0.05, 0);
      tone(659, 0.12, 'sine', 0.05, 0.09);
      tone(784, 0.14, 'sine', 0.05, 0.18);
      tone(1175, 0.2, 'sine', 0.04, 0.28);
    } else if (name === 'hint') {
      tone(980, 0.1, 'sine', 0.04, 0);
      tone(1240, 0.12, 'sine', 0.03, 0.09);
    } else if (name === 'capture') {
      tone(760, 0.1, 'triangle', 0.05, 0);
      tone(1180, 0.12, 'triangle', 0.04, 0.06);
      tone(1560, 0.16, 'sine', 0.035, 0.13);
    } else if (name === 'flip') {
      tone(520, 0.1, 'sine', 0.045, 0);
      tone(392, 0.14, 'sine', 0.04, 0.08);
    } else if (name === 'ice') {
      // глухой ледяной стук: змейка заблокирована коркой
      tone(104, 0.2, 'sine', 0.075, 0);
      tone(156, 0.12, 'triangle', 0.045, 0.015);
      tone(88, 0.22, 'sine', 0.05, 0.06);
    } else if (name === 'thaw') {
      // хрустальный звон раскалывающегося льда
      tone(1320, 0.1, 'sine', 0.04, 0);
      tone(1760, 0.12, 'sine', 0.03, 0.055);
      tone(990, 0.16, 'triangle', 0.03, 0.11);
    } else if (name === 'sleep') {
      // сонное покачивание: мягкий низкий вздох
      tone(240, 0.18, 'sine', 0.05, 0);
      tone(180, 0.22, 'sine', 0.04, 0.08);
    } else if (name === 'wake') {
      // пробуждение: короткий искристый перезвон
      tone(720, 0.1, 'triangle', 0.045, 0);
      tone(980, 0.12, 'sine', 0.04, 0.07);
      tone(1320, 0.14, 'sine', 0.03, 0.14);
    } else if (name === 'locked') {
      // замок закрыт: тяжёлый металлический лязг
      tone(96, 0.18, 'square', 0.05, 0);
      tone(148, 0.12, 'triangle', 0.04, 0.015);
      tone(74, 0.24, 'sine', 0.055, 0.05);
    } else if (name === 'unlock') {
      // замок открылся: щелчок и искристый перезвон
      tone(640, 0.07, 'square', 0.035, 0);
      tone(920, 0.1, 'triangle', 0.04, 0.06);
      tone(1240, 0.16, 'sine', 0.035, 0.13);
    } else if (name === 'clear') {
      // змейка благополучно ушла: нота мажорной пентатоники, каждый шаг серии — выше
      const step = Math.max(1, Math.min(COMBO_MAX, Math.floor(Number(comboStep) || 1)));
      const freq = COMBO_BASE_FREQ * Math.pow(2, COMBO_SEMITONES[step - 1] / 12);
      const delay = Math.max(0, Number(extraDelay) || 0);
      tone(freq, 0.16, 'sine', 0.05, delay);
      if (step >= 3) {
        // мягкий обертон на октаву выше: тихий и быстро затухает — чувствуется разгон серии
        tone(freq * 2, 0.09, 'sine', 0.016, delay + 0.008);
      }
    }
  }

  /* ---------- Комбо: быстрый уход змеек подряд ---------- */

  let comboPairId = null;   // pairId, за который шаг комбо уже засчитан
  let comboPairAt = 0;      // когда это было (performance.now)

  /** Сбрасывает серию: ошибка, новый уровень или рестарт. */
  function resetCombo() {
    state.comboCount = 0;
    state.lastClearTime = 0;
    comboPairId = null;
    comboPairAt = 0;
  }

  /**
   * Змейка успешно ушла с поля (уползла или поймана сачком).
   * Уборки подряд чаще COMBO_WINDOW растят comboCount, звук поднимается
   * по мажорной пентатонике. Пара по неоновой нити — один шаг и двойной аккорд.
   */
  function registerClear(worm) {
    const now = performance.now();
    const pairId = worm && worm.pairId !== undefined ? worm.pairId : null;

    // вторая змейка пары: шаг комбо уже засчитан за первую, звук тоже отыграл
    if (pairId !== null && pairId === comboPairId && now - comboPairAt <= COMBO_WINDOW) {
      comboPairId = null;
      comboPairAt = 0;
      return;
    }

    state.comboCount =
      state.lastClearTime && now - state.lastClearTime <= COMBO_WINDOW
        ? Math.min(COMBO_MAX, state.comboCount + 1)
        : 1;
    state.lastClearTime = now;

    playSound('clear', state.comboCount, 0);

    if (pairId !== null) {
      // парная змейка: вторая нота на шаг выше с лёгкой задержкой —
      // получается восходящий двойной аккорд
      playSound('clear', Math.min(COMBO_MAX, state.comboCount + 1), COMBO_PAIR_GAP);
      comboPairId = pairId;
      comboPairAt = now;
    } else {
      comboPairId = null;
      comboPairAt = 0;
    }
  }

  /* ---------- Размеры и раскладка поля ---------- */

  function measure() {
    const rect = holder.getBoundingClientRect();
    let w = Math.floor(rect.width);
    let h = Math.floor(rect.height);
    if (!Number.isFinite(w) || w < 8) w = canvas.clientWidth || 320;
    if (!Number.isFinite(h) || h < 8) h = canvas.clientHeight || 320;
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    // масштаб — это «лупа» на содержимом поля, поэтому размер холста от него
    // не зависит: рисуем ровно в разрешении экрана (чётко при любом зуме)
    const scale = dpr;
    if (view.w === w && view.h === h && view.scale === scale) return false;

    view.w = w;
    view.h = h;
    view.dpr = dpr;
    view.scale = scale;
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    return true;
  }

  /** Верхняя полоска поля, свободная от гусениц: под бейдж-счётчик. */
  function counterReserve() {
    if (!counter) return 0;
    const h = counter.offsetHeight || 0;
    return h > 0 ? h + 14 : 0; // 8px отступ сверху + 6px зазор до клеток
  }

  /** Текущий масштаб с гарантией попадания в допустимые границы. */
  function currentZoom() {
    const value = Number(state.zoom);
    if (!Number.isFinite(value) || value <= 0) return 1;
    return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
  }

  /**
   * Стартовый масштаб уровня: маленькие поля видны целиком, а большие
   * (48x48) открываются приближенными, чтобы змейки было удобно нажимать.
   * Игрок всегда может отъехать ползунком до 0.5x и увидеть всё поле.
   */
  function zoomForGrid(size) {
    const cells = Math.max(1, Math.floor(Number(size) || 1));
    if (cells < AUTO_ZOOM_FROM) return 1;
    const maxSize = 48;   // максимальная сетка кампании (см. js/levels.js)
    const t = Math.min(1, (cells - AUTO_ZOOM_FROM) / (maxSize - AUTO_ZOOM_FROM));
    const zoom = AUTO_ZOOM_MIN + t * (AUTO_ZOOM_MAX - AUTO_ZOOM_MIN);
    return Math.round(zoom * 20) / 20;
  }

  function layoutBoard() {
    const cols = Math.max(1, board.cols);
    const rows = Math.max(1, board.rows);
    const pad = Math.max(8, Math.min(view.w, view.h) * 0.05);
    const topPad = Math.max(pad, counterReserve());
    const availW = Math.max(1, view.w - pad * 2);
    const availH = Math.max(1, view.h - topPad - pad);
    // сначала «вписываем всё поле», потом умножаем на масштаб:
    // при зуме поле выходит за экран и его можно тащить пальцем
    const cell = Math.min(availW / cols, availH / rows) * currentZoom();
    board.cell = cell;
    board.w = cell * cols;
    board.h = cell * rows;
    // baseX/baseY — центр поля, а board.x/board.y — с учётом перетаскивания
    board.baseX = (view.w - board.w) / 2;
    board.baseY = topPad + (view.h - topPad - pad - board.h) / 2;
    applyCamera();
    state.bgDirty = true;
    // подложка клеток зависит только от маски и плотности пикселей — её
    // пересобирает buildGridCache() при необходимости (см. gridCacheStale)
  }

  /**
   * Масштаб поля: ползунок, колесо мыши, «щипок» двумя пальцами.
   * Масштабируется содержимое: клетка пересчитывается, а камера удерживает
   * точку поля под якорем (координаты холста) — зум «идёт» от пальца/курсора.
   */
  function applyZoom(value, anchor) {
    const next = Number(value);
    if (!Number.isFinite(next) || next <= 0) return;
    const zoom = Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next)) * 100) / 100;
    if (Math.abs(zoom - currentZoom()) < 0.004) {
      // масштаб не изменился, но подпись/ползунок всё равно держим в синхроне
      emit('game:zoomui', { zoom: currentZoom() });
      return;
    }

    // какая точка поля сейчас под якорем (в клетках) — её и оставляем на месте
    const focus = anchor || { x: view.w / 2, y: view.h / 2 };
    let anchorCellX = null;
    let anchorCellY = null;
    if (board.cell > 0) {
      anchorCellX = (focus.x - board.x) / board.cell;
      anchorCellY = (focus.y - board.y) / board.cell;
    }

    state.zoom = zoom;
    // запоминаем «ручной» масштаб относительно авто-масштаба поля этого размера
    state.zoomFactor = zoom / zoomForGrid(Math.max(board.cols, board.rows));
    layoutBoard();

    if (anchorCellX !== null) {
      camera.x = focus.x - anchorCellX * board.cell - board.baseX;
      camera.y = focus.y - anchorCellY * board.cell - board.baseY;
      applyCamera();
    }

    emit('game:zoomui', { zoom });
    draw();
  }

  /* ---------- Камера: свободное перетаскивание поля ---------- */

  /** Смещение поля относительно центра (в координатах холста). */
  const camera = { x: 0, y: 0 };

  const drag = {
    active: false,     // палец/кнопка сейчас нажаты
    moved: false,      // сдвиг больше порога — это перетаскивание, а не клик
    id: null,          // pointerId (для мыши и мультитача)
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
  };

  /** Все пальцы, которые сейчас на экране: нужно для «щипка» двумя пальцами. */
  const pointers = new Map();

  /** «Щипок»: два пальца меняют масштаб поля. */
  const pinch = {
    active: false,
    startDist: 1,
    startZoom: 1,
  };

  /**
   * Видимая часть холста. Масштаб теперь применяется к содержимому поля,
   * поэтому камера работает по всему холсту (раньше canvas растягивался CSS).
   */
  function visibleRect() {
    return { x: 0, y: 0, w: view.w, h: view.h };
  }

  /** Мягкое ограничение: край поля всегда остаётся в зоне видимости. */
  function clampCamera() {
    if (!view.w || !view.h) return;
    const area = visibleRect();
    const keepX = Math.min(PAN_KEEP_VISIBLE, Math.max(24, board.w * 0.45));
    const keepY = Math.min(PAN_KEEP_VISIBLE, Math.max(24, board.h * 0.45));
    const minX = area.x + keepX - board.w - board.baseX;
    const maxX = area.x + area.w - keepX - board.baseX;
    const minY = area.y + keepY - board.h - board.baseY;
    const maxY = area.y + area.h - keepY - board.baseY;
    camera.x = minX > maxX ? (minX + maxX) / 2 : Math.max(minX, Math.min(maxX, camera.x));
    camera.y = minY > maxY ? (minY + maxY) / 2 : Math.max(minY, Math.min(maxY, camera.y));
  }

  /** Переносит смещение камеры в координаты поля. */
  function applyCamera() {
    clampCamera();
    board.x = board.baseX + camera.x;
    board.y = board.baseY + camera.y;
  }

  /** Центрирует камеру по центру клубка (новый уровень, рестарт). */
  function resetCamera() {
    camera.x = 0;
    camera.y = 0;
    applyCamera();
  }

  /** Сдвиг экранных пикселей → координаты холста (с учётом CSS-масштаба). */
  function screenDelta(dx, dy) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: dx, y: dy };
    return { x: dx * (view.w / rect.width), y: dy * (view.h / rect.height) };
  }

  /** Точка экрана (clientX/clientY) → координаты холста. */
  function screenToCanvasPoint(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: view.w / 2, y: view.h / 2 };
    return {
      x: (clientX - rect.left) * (view.w / rect.width),
      y: (clientY - rect.top) * (view.h / rect.height),
    };
  }

  function buildBackground() {
    const w = Math.max(1, Math.round(view.w * view.scale));
    const h = Math.max(1, Math.round(view.h * view.scale));
    if (!state.bg) state.bg = document.createElement('canvas');
    state.bg.width = w;
    state.bg.height = h;
    const bctx = state.bg.getContext('2d');
    if (!bctx) return;

    bctx.setTransform(view.scale, 0, 0, view.scale, 0, 0);
    bctx.clearRect(0, 0, view.w, view.h);

    const grad = bctx.createLinearGradient(0, 0, view.w, view.h);
    grad.addColorStop(0, '#1e2430');
    grad.addColorStop(1, '#161b24');
    bctx.fillStyle = grad;
    roundRect(bctx, 0, 0, view.w, view.h, 16);
    bctx.fill();

    state.bgDirty = false;
  }

  /* ---------- Кэш подложки поля (клетки клубка + силуэт босса) ---------- */

  // лестница разрешений кэша: перестраиваем подложку только при переходе
  // на соседнюю ступень, а не на каждом кадре зума
  const GRID_PX_STEPS = [12, 16, 20, 24, 32, 40, 48];
  const GRID_MAX_SIDE = 1024;

  /** Рисует подложку клеток в произвольный контекст (основной или скрытый). */
  function paintCells(g, cell, originX, originY, x0, x1, y0, y1) {
    const mask = state.mask;
    if (!mask || !mask.length) return;
    const silhouette = state.silhouette;

    const radius = Math.max(1.5, cell * 0.16);
    const pad = cell * 0.06;
    const size = cell * 0.88;
    // на мелких клетках рисуем простыми квадратами без скруглений — заметно быстрее
    const fast = cell < 7;
    const thin = cell >= 5;

    g.shadowBlur = 0;
    g.shadowColor = 'transparent';
    g.lineWidth = 1;

    for (let y = y0; y <= y1; y += 1) {
      const maskRow = mask[y];
      const shapeRow = silhouette ? silhouette[y] : null;
      for (let x = x0; x <= x1; x += 1) {
        const occupied = !!maskRow && maskRow[x] === 1;
        const inShape = !!shapeRow && shapeRow[x] === 1;
        if (!occupied && !inShape) continue;

        const px = originX + x * cell;
        const py = originY + y * cell;

        // «БОСС»: еле заметная тёмно-неоновая подложка клеток силуэта
        if (inShape) {
          g.fillStyle = 'rgba(160, 107, 255, 0.085)';
          if (fast) {
            g.fillRect(px + pad, py + pad, size, size);
          } else {
            roundRect(g, px + pad, py + pad, size, size, radius);
            g.fill();
            if (thin) {
              g.strokeStyle = 'rgba(190, 150, 255, 0.16)';
              g.stroke();
            }
          }
        }

        if (occupied) {
          // нейтральная подложка под клетками клубка
          g.fillStyle = 'rgba(255, 255, 255, 0.035)';
          if (fast) {
            g.fillRect(px + pad, py + pad, size, size);
          } else {
            roundRect(g, px + pad, py + pad, size, size, radius);
            g.fill();
            if (thin) {
              g.strokeStyle = 'rgba(120, 170, 220, 0.08)';
              g.stroke();
            }
          }
        } else if (inShape) {
          // пустая клетка силуэта: точка, чтобы форма читалась,
          // даже когда часть змеек уже уползла
          g.fillStyle = 'rgba(200, 160, 255, 0.32)';
          g.beginPath();
          g.arc(px + cell * 0.5, py + cell * 0.5, Math.max(1, cell * 0.06), 0, Math.PI * 2);
          g.fill();
        }
      }
    }
  }

  /** Нужное разрешение кэша подложки (пикселей на клетку). */
  function gridCacheTargetPx() {
    const deviceCell = Math.max(1, board.cell * (view.dpr || 1));
    let px = GRID_PX_STEPS[GRID_PX_STEPS.length - 1];
    for (let i = 0; i < GRID_PX_STEPS.length; i += 1) {
      if (GRID_PX_STEPS[i] >= deviceCell) {
        px = GRID_PX_STEPS[i];
        break;
      }
    }
    // очень большие поля ограничиваем по размеру холста
    const limit = GRID_MAX_SIDE / Math.max(1, board.cols, board.rows);
    return Math.max(4, Math.min(px, limit));
  }

  /**
   * Подложка клеток и силуэт босса статичны для уровня, поэтому рисуем их
   * один раз в скрытый canvas. В основном цикле остаётся один drawImage.
   */
  function buildGridCache() {
    const mask = state.mask;
    const cols = Math.max(1, board.cols);
    const rows = Math.max(1, board.rows);
    if (!mask || !mask.length) {
      state.grid = null;
      state.gridDirty = false;
      return;
    }

    const px = gridCacheTargetPx();
    const w = Math.max(1, Math.ceil(cols * px));
    const h = Math.max(1, Math.ceil(rows * px));
    if (!state.grid) state.grid = document.createElement('canvas');
    if (state.grid.width !== w || state.grid.height !== h) {
      state.grid.width = w;
      state.grid.height = h;
    }
    const gctx = state.grid.getContext('2d');
    if (!gctx) {
      state.grid = null;
      state.gridDirty = false;
      return;
    }

    gctx.setTransform(1, 0, 0, 1, 0, 0);
    gctx.clearRect(0, 0, w, h);
    paintCells(gctx, px, 0, 0, 0, cols - 1, 0, rows - 1);

    state.gridPx = px;
    state.gridDirty = false;
  }

  /** Пора ли перерисовать кэш подложки (новый уровень или сменился масштаб). */
  function gridCacheStale() {
    if (!state.grid || state.gridDirty) return true;
    const px = gridCacheTargetPx();
    return Math.abs(px - state.gridPx) > 0.5;
  }

  /** Подложка клеток в основном цикле — один drawImage из кэша. */
  function drawCellLayer() {
    if (!state.grid) return;
    ctx.drawImage(state.grid, board.x, board.y, board.cols * board.cell, board.rows * board.cell);
  }

  /* ---------- События для main.js ---------- */

  function emit(name, detail) {
    window.dispatchEvent(new CustomEvent(name, { detail: detail || {} }));
  }

  function emitHearts() {
    emit('game:heartchange', { hearts: state.hearts });
  }

  /* ---------- Гусеницы: подготовка траектории ---------- */

  /**
   * Строит путь гусеницы: хвост → голова → выход за край поля.
   * Движение идёт «змейкой» вдоль этого пути, поэтому тело не задевает соседей.
   */
  function buildRuntimeWorm(source) {
    const segments = Array.isArray(source.segments) ? source.segments : [];
    const count = Math.max(1, segments.length);
    const dir = source.direction || { x: 0, y: -1 };
    const head = segments[0] || { x: 0, y: 0 };

    const path = [];
    for (let i = segments.length - 1; i >= 0; i -= 1) {
      path.push({ x: segments[i].x, y: segments[i].y });
    }

    let insideSteps = 0;
    let outsideSteps = 0;
    let cx = head.x;
    let cy = head.y;
    let guard = board.cols + board.rows + EXIT_MARGIN + 4;

    while (outsideSteps < EXIT_MARGIN && guard > 0) {
      guard -= 1;
      cx += dir.x;
      cy += dir.y;
      path.push({ x: cx, y: cy });
      if (inBounds(cx, cy, board.cols, board.rows)) insideSteps += 1;
      else outsideSteps += 1;
    }

    // голова стоит в конце «тела» пути
    const headArc = Math.max(0, path.length - 1 - (insideSteps + outsideSteps));
    const exitTravel = insideSteps + 1 + (count - 1) + 0.5;

    return {
      id: source.id,
      color: source.color,
      order: source.order,
      pairId: source.pairId === undefined || source.pairId === null ? null : source.pairId,
      // «Ледяные змейки»: frozen — скована льдом, thawT — идёт анимация раскола
      frozen: !!source.frozen,
      thawT: Math.max(0, Number(source.thawT) || 0),
      shiverT: 0,           // таймер дрожи от тапа по льду
      shiverSeed: 0,        // фаза дрожи, чтобы змейки дрожали по-разному
      // «Спящие змейки»: sleepMoves — сколько ходов ещё спать (0 — проснулась),
      // initialSleepMoves — изначальная длительность сна (предел для штрафа за ошибку)
      sleepMoves: Math.max(0, Math.floor(Number(source.sleepMoves) || 0)),
      initialSleepMoves: Math.max(
        Math.floor(Number(source.sleepMoves) || 0),
        Math.floor(Number(source.initialSleepMoves) || 0)
      ),
      wakeT: Math.max(0, Number(source.wakeT) || 0),
      // «Ключ и Замок»: keyId — змейка несёт ключ от замка lockId (тот же номер),
      // lockColor — общий неоновый цвет связки; пока lockId не null — змейка заперта
      keyId: source.keyId === undefined || source.keyId === null ? null : source.keyId,
      lockId: source.lockId === undefined || source.lockId === null ? null : source.lockId,
      lockColor: source.lockColor || null,
      lockShakeT: 0,        // таймер покачивания запертой змейки от тапа
      lockSeed: 0,          // фаза покачивания
      unlockT: 0,           // вспышка открытия замка, сек
      sleepBoostT: 0,       // всплеск «Zzz» после ошибки игрока
      swayT: 0,             // таймер сонного покачивания от тапа
      swaySeed: 0,          // фаза покачивания
      direction: dir,
      segments,
      count,
      path,
      headArc,
      headStart: headArc,
      exitTravel,
      state: 'idle',        // idle | wink | moving | charge | stun | nudge | capturing | gone
      bumpOffset: 0,        // смещение вдоль направления: рывок / откат
      winkT: 0,             // таймер подмигивания
      winkEye: 1,           // какой глаз прищурен: -1 | 1
      chargeT: 0,           // таймер рывка к препятствию
      chargeTarget: 0,      // сколько свободных клеток до препятствия
      skipHeart: false,     // у парной змейки сердце списывается только один раз
      pairReacted: false,   // напарница уже отреагировала на текущий тап
      nudgeT: 0,            // таймер «дёрнулась и вернулась»
      nudgeFrom: 0,         // с какого смещения начался возврат
      nudgePeak: 0,         // дополнительный выезд вперёд при возврате
      stunTimer: 0,         // остаток оглушения, сек
      stunStartOffset: 0,   // точка старта отката
      spin: 0,              // фаза вращения звёздочек
      hint: false,
    };
  }

  /** Точка на пути по длине дуги (клетки, дробные). */
  function pointAtArc(worm, arc) {
    const path = worm.path;
    const last = path.length - 1;
    if (arc <= 0) return { x: path[0].x, y: path[0].y };
    if (arc >= last) return { x: path[last].x, y: path[last].y };
    const index = Math.floor(arc);
    const t = arc - index;
    const a = path[index];
    const b = path[index + 1] || a;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }

  /* ---------- Отрисовка ---------- */

  function wormPoints(worm) {
    const pts = [];
    const offset = worm.bumpOffset || 0;
    // дрожь ледяной змейки: поперечное подрагивание, затухающее за FROZEN_SHIVER_TIME
    const shiver = worm.shiverT > 0
      ? Math.sin(worm.shiverT * 62 + (worm.shiverSeed || 0)) * FROZEN_SHIVER_STEP *
        Math.min(1, worm.shiverT / FROZEN_SHIVER_TIME)
      : 0;
    // сонное покачивание спящей змейки от тапа
    const sway = (worm.sleepMoves > 0 && worm.swayT > 0)
      ? Math.sin(worm.swayT * 26 + (worm.swaySeed || 0)) * SLEEP_SWAY_STEP *
        Math.min(1, worm.swayT / SLEEP_SWAY_TIME)
      : 0;
    // «Ключ и Замок»: запертая змейка покачивается от тапа, но не уползает
    const lockShake = worm.lockShakeT > 0
      ? Math.sin(worm.lockShakeT * 58 + (worm.lockSeed || 0)) * LOCK_SHAKE_STEP *
        Math.min(1, worm.lockShakeT / LOCK_SHAKE_TIME)
      : 0;
    const wobble = shiver + sway + lockShake;
    const perpX = -worm.direction.y;
    const perpY = worm.direction.x;
    for (let i = 0; i < worm.count; i += 1) {
      const p = pointAtArc(worm, worm.headArc - i);
      pts.push({
        x: p.x + worm.direction.x * offset + perpX * wobble,
        y: p.y + worm.direction.y * offset + perpY * wobble,
      });
    }
    return pts;
  }

  function tracePath(points) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i].x, points[i].y);
  }

  /**
   * Быстрый «многослойный неон» вместо дорогого ctx.shadowBlur:
   * широкий полупрозрачный ореол + средний слой + (по флагу) аура вокруг головы.
   * Аддитивное смешивание даёт яркое свечение, а линия рисуется в разы дешевле тени.
   * @param {boolean} [headAura] — круглый ореол вокруг головы рисуем только при
   *   наведении, активной подсказке или оглушении; в обычном виде его нет.
   */
  function drawWormGlow(pts, cell, color, strength, headAura) {
    if (!color || pts.length === 0) return;
    const boost = Math.max(0, strength === undefined ? 1 : strength);
    if (boost <= 0.02) return;

    const base = cell * 0.66;
    // «толщина» ореола привязана к клетке: на плотных полях мелкие змейки
    // не сливаются в одно пятно, на крупных — свечение заметное
    const extra = Math.min(12, Math.max(3, cell * 0.42));
    const head = pts[0];

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.globalCompositeOperation = 'lighter';

    // внешний ореол
    ctx.globalAlpha = 0.22 * boost;
    ctx.lineWidth = base + extra;
    tracePath(pts);
    ctx.stroke();

    // среднее свечение
    ctx.globalAlpha = 0.45 * boost;
    ctx.lineWidth = base + extra * 0.45;
    tracePath(pts);
    ctx.stroke();

    // мягкая аура вокруг головы: широкое пятно + небольшое яркое ядро.
    // В обычном состоянии голова остаётся «чистой» — без круглого ореола.
    if (headAura) {
      ctx.globalAlpha = 0.16 * boost;
      ctx.beginPath();
      ctx.arc(head.x, head.y, cell * 0.86, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 0.12 * boost;
      ctx.beginPath();
      ctx.arc(head.x, head.y, cell * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  /** Напарница змейки под курсором — подсвечиваем обе, чтобы связь была видна. */
  function isPairMateOfHover(worm) {
    if (!hoverWorm || hoverWorm === worm) return false;
    if (worm.pairId === null || worm.pairId === undefined) return false;
    return worm.pairId === hoverWorm.pairId;
  }

  /** Есть ли у змейки роль в связке «Ключ + Замок». */
  function isKeyLockWorm(worm) {
    if (!worm) return false;
    return (worm.keyId !== null && worm.keyId !== undefined) ||
      (worm.lockId !== null && worm.lockId !== undefined);
  }

  /** Закрыт ли замок на змейке прямо сейчас. */
  function isLockedWorm(worm) {
    if (!worm) return false;
    return worm.lockId !== null && worm.lockId !== undefined;
  }

  /** Вторая змейка связки «Ключ + Замок» (или null). */
  function findKeyLockMate(worm) {
    if (!worm) return null;
    const carriesKey = worm.keyId !== null && worm.keyId !== undefined;
    const locked = worm.lockId !== null && worm.lockId !== undefined;
    if (!carriesKey && !locked) return null;
    for (let i = 0; i < state.worms.length; i += 1) {
      const other = state.worms[i];
      if (other === worm) continue;
      if (other.state === 'gone' || other.state === 'capturing') continue;
      if (carriesKey) {
        if (other.lockId === worm.keyId) return other;
      } else if (other.keyId === worm.lockId) {
        return other;
      }
    }
    return null;
  }

  function drawWorm(worm) {
    const cell = board.cell;
    const pts = wormPoints(worm).map((p) => ({
      x: board.x + (p.x + 0.5) * cell,
      y: board.y + (p.y + 0.5) * cell,
    }));
    if (pts.length === 0) return;

    // Отсечение невидимых змеек по габаритному прямоугольнику (viewport culling).
    // Запас учитывает свечение, голову, иконки ключа/замка и бейдж «Zzz».
    let minX = pts[0].x;
    let maxX = pts[0].x;
    let minY = pts[0].y;
    let maxY = pts[0].y;
    for (let i = 1; i < pts.length; i += 1) {
      const p = pts[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const cullPad = Math.max(28, cell * 1.8);
    if (
      maxX + cullPad < 0 || minX - cullPad > view.w ||
      maxY + cullPad < 0 || minY - cullPad > view.h
    ) {
      return;
    }

    const dir = worm.direction;
    const perp = { x: -dir.y, y: dir.x };
    const moving = worm.state === 'moving' || worm.state === 'charge';
    const head = pts[0];
    // «Ледяные змейки»: 1 — корка цела, 0..1 — идёт раскол льда
    const iceAlpha = worm.frozen
      ? 1
      : (worm.thawT > 0 ? Math.max(0, 1 - (1 - worm.thawT / THAW_TIME) * 2.2) : 0);
    // «Спящие змейки»: пока sleepMoves > 0 — змейка спит, свечение приглушено
    const sleeping = worm.sleepMoves > 0;
    // вспышка пробуждения кратко усиливает неон
    const wakeBoost = worm.wakeT > 0 ? Math.min(1, worm.wakeT / WAKE_TIME) : 0;
    const glowScale = sleeping ? SLEEP_DIM : 1 + wakeBoost * 0.6;
    // неон светится на всех уровнях, даже когда клетки мелкие;
    // свечение теперь дешёвое (два прохода без shadowBlur), поэтому не отключаем его
    const bodyGlow = Math.max(cell * (moving ? 0.7 : 0.4), 5) * glowScale;
    const headGlow = Math.max(cell * 0.55, 4) * glowScale;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // неоновое свечение: два обычных прохода линии без shadowBlur (быстро
    // даже на 100-х уровнях, где на поле сотни змеек). Рисуем под тёмным
    // контуром, чтобы ореол оставался снаружи, а зазор между змейками — чётким.
    // Круглый ореол вокруг головы — только у «активной» змейки: наведение,
    // подсказка или оглушение; в обычном виде голова без свечения-пятна.
    const headHighlighted =
      worm === hoverWorm ||
      isPairMateOfHover(worm) ||
      worm === hoverLockMate ||
      (worm.hint && state.hint > 0) ||
      worm.state === 'stun';
    drawWormGlow(pts, cell, worm.color, glowScale, headHighlighted);

    // тёмный контур: даёт чёткий зазор между соседними змейками на плотной сетке
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(7, 11, 17, 0.95)';
    ctx.lineWidth = cell * 0.8;
    tracePath(pts);
    ctx.stroke();

    // наведение мышью: мягкое свечение-обводка, «змейку можно нажать».
    // Если змейка парная или из связки «ключ + замок» — подсвечиваются сразу
    // обе, чтобы связь была очевидна.
    if (worm === hoverWorm || isPairMateOfHover(worm) || worm === hoverLockMate) {
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.shadowColor = isKeyLockWorm(worm) ? (worm.lockColor || worm.color) : worm.color;
      ctx.shadowBlur = Math.max(cell * 0.9, 6);
      ctx.lineWidth = cell * 0.78;
      tracePath(pts);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    // тело в выбранном скине (по умолчанию — неоновое тело змейки)
    const skinId = getActiveSkinId();
    const nowSec = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    const visual = { bodyGlow, headGlow, sleeping, moving, time: nowSec, flatGlow: true };
    drawSkinBody(ctx, skinId, worm, pts, cell, visual);

    // ледяная корка, блики и кристаллы поверх тела (голова рисуется следом)
    if (iceAlpha > 0.02) drawIceShell(worm, pts, cell, iceAlpha);

    // голова в выбранном скине (тёмная кайма входит в отрисовку скина)
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    drawSkinHead(ctx, skinId, worm, head, dir, perp, cell, visual);

    // глазки: при оглушении краснеют со свечением, при подмигивании один закрыт
    const heartEyes = skinHeartEyes(skinId);
    const eyeR = Math.max(1.7, cell * 0.13);
    const forward = cell * 0.15;
    const side = cell * 0.17;
    const redness = worm.state === 'stun' ? Math.min(1, worm.stunTimer / STUN_FADE) : 0;
    const winking = worm.state === 'wink';
    const scleraColor = redness > 0 ? mixRgb(255, 255, 255, 255, 42, 85, redness) : '#ffffff';
    const pupilColor = redness > 0 ? mixRgb(17, 23, 34, 90, 6, 30, redness) : '#111722';
    for (let s = -1; s <= 1; s += 2) {
      const ex = head.x + dir.x * forward + perp.x * side * s;
      const ey = head.y + dir.y * forward + perp.y * side * s;

      if (sleeping) {
        // закрытые спящие глазки: спокойная дуга вниз
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#111722';
        ctx.lineWidth = Math.max(1.4, eyeR * 0.6);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(ex, ey - eyeR * 0.18, eyeR * 0.95, Math.PI * 0.16, Math.PI * 0.84);
        ctx.stroke();
        continue;
      }

      if (winking && s === (worm.winkEye || 1)) {
        // закрытый глаз: аккуратная дуга-«улыбка»
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#111722';
        ctx.lineWidth = Math.max(1.4, eyeR * 0.62);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(ex, ey + eyeR * 0.2, eyeR * 0.98, Math.PI * 1.12, Math.PI * 1.88);
        ctx.stroke();
        continue;
      }

      if (heartEyes && redness <= 0.02) {
        // скин «Влюблённые»: вместо точек — сердечки
        drawHeartEye(ex, ey, eyeR * 0.95);
        continue;
      }

      if (redness > 0) {
        ctx.shadowColor = '#ff2a55';
        ctx.shadowBlur = Math.max(3, cell * 0.5) * redness;
      }
      ctx.fillStyle = scleraColor;
      ctx.beginPath();
      ctx.arc(ex, ey, eyeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = pupilColor;
      ctx.beginPath();
      ctx.arc(ex + dir.x * eyeR * 0.35, ey + dir.y * eyeR * 0.35, eyeR * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.shadowColor = 'transparent';

    // стрелка направления движения: чистый белый шеврон с тёмной обводкой.
    // Стоит перед глазками, размытие выключено — края остаются резкими.
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    const arrowTip = cell * 0.66;
    const arrowBase = cell * 0.38;
    const wing = Math.max(3, cell * 0.16);
    const tipX = head.x + dir.x * arrowTip;
    const tipY = head.y + dir.y * arrowTip;
    const baseX = head.x + dir.x * arrowBase;
    const baseY = head.y + dir.y * arrowBase;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(baseX + perp.x * wing, baseY + perp.y * wing);
    ctx.lineTo(baseX - perp.x * wing, baseY - perp.y * wing);
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#11151c';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    // ледяная «шапка» на голове: ободок инея, глазки остаются видны
    if (iceAlpha > 0.02) drawIceCap(head, cell, iceAlpha);

    // лёгкая вспышка пробуждения: расходящееся кольцо и искры
    if (worm.wakeT > 0) drawWakeFlash(worm, head, cell);

    // «Ключ и Замок»: иконка ключа у змейки с ключом, иконка замка у запертой
    if (isKeyLockWorm(worm)) drawKeyLockBadge(worm, pts, cell);
    // вспышка открытия замка, когда ключ уполз
    if (worm.unlockT > 0) drawUnlockFlash(worm, cell);

    // подсветка из бустера «Подсказка»: золотой пульсирующий контур
    if (worm.hint && state.hint > 0) {
      const elapsed = HINT_TIME - state.hint;
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 9);
      ctx.globalAlpha = 0.45 + 0.5 * pulse;
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = cell * (0.14 + 0.06 * pulse);
      ctx.shadowColor = '#ffd166';
      ctx.shadowBlur = cell * (0.7 + 0.6 * pulse);
      tracePath(pts);
      ctx.stroke();
      ctx.stroke();

      // стрелка «куда уползёт»
      drawHintArrow(head, dir, perp, cell, pulse);
    }

    // «головокружение»: золотые звёздочки кружат вокруг головы, пока змейка оглушена
    if (worm.state === 'stun') {
      const fadeIn = Math.min(1, (STUN_TIME - worm.stunTimer) / 0.18);
      const fadeOut = Math.min(1, worm.stunTimer / STUN_FADE);
      drawDizzyStars(worm, head, cell, Math.max(0, fadeIn * fadeOut));
    }

    // осколки льда, разлетающиеся при размораживании
    if (worm.thawT > 0) drawThawShards(worm, pts, cell);

    // обязательно снимаем тень после змейки — иначе canvas «тормозит»
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    ctx.restore();
  }

  /** Глазки-сердечки для скина «Влюблённые». */
  function drawHeartEye(x, y, r) {
    ctx.save();
    // неоновый ореол сердечка без shadowBlur — глазки есть у каждой змейки
    ctx.fillStyle = 'rgba(255, 47, 125, 0.32)';
    ctx.beginPath();
    ctx.arc(x, y, r * 1.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(x, y + r * 0.8);
    ctx.bezierCurveTo(x - r * 1.3, y - r * 0.05, x - r * 0.55, y - r * 1.05, x, y - r * 0.3);
    ctx.bezierCurveTo(x + r * 0.55, y - r * 1.05, x + r * 1.3, y - r * 0.05, x, y + r * 0.8);
    ctx.closePath();
    ctx.fill();
    // тонкая тёмная обводка — сердечко читается и на светлых оттенках
    ctx.strokeStyle = 'rgba(58, 15, 34, 0.55)';
    ctx.lineWidth = Math.max(0.6, r * 0.16);
    ctx.stroke();
    ctx.restore();
  }

  /** Золотая стрелка направления движения для бустера «Подсказка». */
  function drawHintArrow(head, dir, perp, cell, pulse) {
    const reach = cell * (1.02 + 0.2 * pulse);
    const start = cell * 0.54;
    const tipX = head.x + dir.x * reach;
    const tipY = head.y + dir.y * reach;
    const baseX = head.x + dir.x * start;
    const baseY = head.y + dir.y * start;
    const wing = cell * (0.26 + 0.05 * pulse);

    ctx.save();
    ctx.globalAlpha = 0.6 + 0.4 * pulse;
    ctx.fillStyle = '#ffd166';
    ctx.shadowColor = '#ffd166';
    ctx.shadowBlur = cell * 0.55;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(baseX + perp.x * wing, baseY + perp.y * wing);
    ctx.lineTo(baseX - perp.x * wing, baseY - perp.y * wing);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  /** Полупрозрачная ледяная корка на теле змейки + белые блики и кристаллы. */
  function drawIceShell(worm, pts, cell, alpha) {
    if (alpha <= 0.02 || pts.length === 0) return;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // голубое свечение вокруг ледяной змейки: два дешёвых прохода линии
    ctx.globalAlpha = alpha * 0.3;
    ctx.strokeStyle = 'rgba(143, 232, 255, 0.55)';
    ctx.lineWidth = cell * 0.98;
    tracePath(pts);
    ctx.stroke();

    ctx.globalAlpha = alpha;
    ctx.strokeStyle = 'rgba(160, 235, 255, 0.4)';
    ctx.lineWidth = cell * 0.78;
    tracePath(pts);
    ctx.stroke();

    // сама ледяная корка
    ctx.strokeStyle = 'rgba(160, 235, 255, 0.55)';
    ctx.lineWidth = cell * 0.64;
    tracePath(pts);
    ctx.stroke();

    // белый блик по спине — «мокрый лёд»
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = Math.max(1.2, cell * 0.16);
    tracePath(pts);
    ctx.stroke();

    // трещины и ледяные кристаллы поверх сегментов
    const step = cell < 18 ? 2 : 1;
    for (let i = 0; i < pts.length; i += step) {
      const p = pts[i];
      const seed = (worm.id || 1) * 17 + i * 5;
      const angle = hash01(seed) * Math.PI;
      const len = cell * (0.16 + hash01(seed + 3) * 0.14);

      ctx.globalAlpha = alpha * (0.3 + 0.35 * hash01(seed + 7));
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1, cell * 0.05);
      ctx.beginPath();
      ctx.moveTo(p.x - Math.cos(angle) * len, p.y - Math.sin(angle) * len);
      ctx.lineTo(p.x + Math.cos(angle) * len, p.y + Math.sin(angle) * len);
      const angle2 = angle + 1.1 + hash01(seed + 11);
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + Math.cos(angle2) * len * 0.8, p.y + Math.sin(angle2) * len * 0.8);
      ctx.stroke();

      // ледяной кристалл на сегменте
      drawIceCrystal(
        p.x + Math.cos(angle * 2) * cell * 0.1,
        p.y + Math.sin(angle * 2) * cell * 0.1,
        cell * (0.1 + hash01(seed + 13) * 0.06),
        angle,
        alpha * 0.9
      );
    }

    ctx.restore();
  }

  /** Маленький ледяной кристалл (ромб-иголка) с белым бликом. */
  function drawIceCrystal(x, y, size, angle, alpha) {
    if (alpha <= 0.02 || size <= 0.2) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(235, 252, 255, 0.92)';
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.36, 0);
    ctx.lineTo(0, size);
    ctx.lineTo(-size * 0.36, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = Math.max(0.7, size * 0.16);
    ctx.stroke();
    ctx.restore();
  }

  /** Ледяная «шапка» на голове: ободок инея, глазки остаются видны. */
  function drawIceCap(head, cell, alpha) {
    if (alpha <= 0.02) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    // дешёвый ореол инея: широкое полупрозрачное кольцо + яркий ободок
    ctx.strokeStyle = 'rgba(143, 232, 255, 0.55)';
    ctx.lineWidth = Math.max(4, cell * 0.34);
    ctx.beginPath();
    ctx.arc(head.x, head.y, cell * 0.4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(160, 235, 255, 0.75)';
    ctx.lineWidth = Math.max(1.6, cell * 0.12);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.lineWidth = Math.max(1, cell * 0.06);
    ctx.beginPath();
    ctx.arc(head.x, head.y, cell * 0.4, Math.PI * 1.05, Math.PI * 1.55);
    ctx.stroke();
    ctx.restore();
  }

  /** Осколки льда, разлетающиеся при размораживании змейки. */
  function drawThawShards(worm, pts, cell) {
    const left = Math.max(0, Math.min(THAW_TIME, worm.thawT || 0));
    const p = 1 - left / THAW_TIME;
    if (p <= 0 || p >= 1) return;

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (let i = 0; i < pts.length; i += 1) {
      const point = pts[i];
      for (let k = 0; k < 3; k += 1) {
        const seed = (worm.id || 1) * 31 + i * 11 + k * 7;
        const angle = hash01(seed) * Math.PI * 2;
        const spread = cell * (0.35 + hash01(seed + 2) * 0.85) * p;
        const rise = cell * 0.35 * p * (0.4 + hash01(seed + 5));
        const x = point.x + Math.cos(angle) * spread;
        const y = point.y + Math.sin(angle) * spread - rise;
        const size = Math.max(1.6, cell * 0.11) * (1 - p * 0.45);
        const fade = 1 - p;
        const rot = angle + p * 2.4;

        ctx.globalAlpha = fade * 0.9;
        ctx.fillStyle = k === 0 ? '#ffffff' : '#bff2ff';
        ctx.shadowColor = '#9fe9ff';
        ctx.shadowBlur = Math.max(2, cell * 0.3) * fade;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(rot) * size, y + Math.sin(rot) * size);
        ctx.lineTo(x + Math.cos(rot + 2.3) * size * 0.7, y + Math.sin(rot + 2.3) * size * 0.7);
        ctx.lineTo(x + Math.cos(rot - 2.3) * size * 0.7, y + Math.sin(rot - 2.3) * size * 0.7);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    ctx.restore();
  }

  /** Лёгкая вспышка пробуждения: расходящееся кольцо и искры вокруг головы. */
  function drawWakeFlash(worm, head, cell) {
    const left = Math.max(0, Math.min(WAKE_TIME, worm.wakeT || 0));
    const p = 1 - left / WAKE_TIME;
    if (p <= 0 || p >= 1) return;
    const fade = 1 - p;
    const ringR = cell * (0.42 + p * 1.15);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.globalAlpha = fade * 0.9;
    ctx.strokeStyle = '#dffbff';
    ctx.shadowColor = worm.color;
    ctx.shadowBlur = Math.max(4, cell * 0.7) * fade;
    ctx.lineWidth = Math.max(1.5, cell * 0.12);
    ctx.beginPath();
    ctx.arc(head.x, head.y, ringR, 0, Math.PI * 2);
    ctx.stroke();

    // белые искры — «змейка просыпается»
    for (let k = 0; k < 4; k += 1) {
      const seed = (worm.id || 1) * 13 + k * 7;
      const angle = hash01(seed) * Math.PI * 2;
      const dist = cell * (0.35 + p * 0.95) * (0.7 + hash01(seed + 3) * 0.6);
      const x = head.x + Math.cos(angle) * dist;
      const y = head.y + Math.sin(angle) * dist;
      ctx.globalAlpha = fade;
      ctx.fillStyle = k % 2 === 0 ? '#ffffff' : worm.color;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1.2, cell * 0.07) * (1 - p * 0.4), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    ctx.restore();
  }

  /**
   * Неоновый бейдж «Zzz» прямо над головой спящей змейки:
   * цифра оставшихся ходов + маленькие плавающие буквы «Zzz».
   */
  function drawSleepBadges() {
    const cell = board.cell;
    if (!cell) return;

    for (let i = 0; i < state.worms.length; i += 1) {
      const worm = state.worms[i];
      if (worm.state === 'gone' || worm.state === 'capturing') continue;
      if (!(worm.sleepMoves > 0)) continue;

      const pts = wormPoints(worm);
      if (pts.length === 0) continue;
      const hx = board.x + (pts[0].x + 0.5) * cell;
      const hy = board.y + (pts[0].y + 0.5) * cell;

      // на мелких клетках (уровни 20+) бейдж не сжимаем ниже читаемого размера
      const r = Math.max(cell * 0.42, 8);
      const bx = hx;
      const by = hy - cell * 0.7 - r;
      // отсечение: бейджи далеко за экраном не рисуем
      const badgePad = r * 4;
      if (
        bx + badgePad < 0 || bx - badgePad > view.w ||
        by + badgePad < 0 || by - badgePad > view.h
      ) {
        continue;
      }
      const pulse = 0.5 + 0.5 * Math.sin(state.time * 3.4 + (worm.id || 1));
      const scale = Math.max(0.85, Math.min(1.5, cell / 22));
      // «засыпание обратно» после ошибки игрока: секундный всплеск «Zzz»
      const boost = worm.sleepBoostT > 0
        ? Math.min(1, worm.sleepBoostT / SLEEP_BOOST_TIME)
        : 0;

      ctx.save();

      // тёмная подложка — цифра читается на любой плотности поля
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(9, 13, 20, 0.9)';
      ctx.beginPath();
      ctx.arc(bx, by, r * (1.26 + 0.16 * boost), 0, Math.PI * 2);
      ctx.fill();

      // неоновый ободок в цвете змейки — сразу видно, кого нужно выпускать.
      // Свечение — широкое полупрозрачное кольцо, без дорогого shadowBlur.
      ctx.strokeStyle = worm.color;
      const ringW = Math.max(1.6, r * (0.2 + 0.12 * boost));
      ctx.globalAlpha = Math.min(1, 0.2 + 0.14 * pulse + 0.22 * boost);
      ctx.lineWidth = ringW + 6 * scale;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = ringW;
      ctx.stroke();

      // цифра оставшихся ходов — в цвете змейки, с тёмной обводкой для читаемости
      const digitSize = Math.round(r * (1.25 + 0.3 * boost));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `800 ${digitSize}px system-ui, -apple-system, "Segoe UI", sans-serif`;
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(2, digitSize * 0.24);
      ctx.strokeStyle = 'rgba(6, 10, 16, 0.95)';
      ctx.strokeText(String(worm.sleepMoves), bx, by + r * 0.06);
      ctx.fillStyle = worm.color;
      ctx.fillText(String(worm.sleepMoves), bx, by + r * 0.06);

      // плавающие «Zzz» — того же цвета, с тёмной обводкой; поднимаются и тают
      const letters = ['Z', 'z', 'z'];
      for (let k = 0; k < letters.length; k += 1) {
        const t = (state.time * (0.55 + 0.5 * boost) + k / letters.length + (worm.id || 1) * 0.13) % 1;
        const drift = Math.sin((t + k * 0.3) * Math.PI * 2) * r * (0.42 + 0.2 * boost);
        const lx = bx + r * 0.95 + t * r * 1.15 + drift;
        const ly = by - r * 0.35 - t * r * 2.1;
        const size = Math.max(
          6,
          r * (0.85 - k * 0.16) * (0.75 + 0.35 * (1 - t)) * (1 + 0.35 * boost)
        );
        ctx.globalAlpha = Math.min(1, (1 - t) * 0.95 + boost * 0.25);
        ctx.font = `800 ${Math.round(size)}px system-ui, -apple-system, "Segoe UI", sans-serif`;
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(1.5, size * 0.26);
        ctx.strokeStyle = 'rgba(6, 10, 16, 0.92)';
        ctx.strokeText(letters[k], lx, ly);
        ctx.fillStyle = worm.color;
        ctx.fillText(letters[k], lx, ly);
      }

      ctx.globalAlpha = 1;
      ctx.restore();
    }
  }

  /** Контур пятиконечной звезды. */
  function traceStar(cx, cy, spikes, outer, inner, rotation) {
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i += 1) {
      const r = i % 2 === 0 ? outer : inner;
      const a = rotation - Math.PI / 2 + (i * Math.PI) / spikes;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  /** Три золотые звёздочки, кружащие по орбите вокруг головы оглушённой змейки. */
  function drawDizzyStars(worm, head, cell, alpha) {
    if (alpha <= 0.01) return;
    const count = 3;
    const spin = worm.spin || 0;
    const radiusX = cell * 0.82;
    const radiusY = cell * 0.4;
    const baseSize = Math.max(2.4, cell * 0.21);
    const orbitY = head.y - cell * 0.12;

    ctx.save();
    ctx.fillStyle = '#ffd700';
    ctx.shadowColor = '#ffd700';
    for (let i = 0; i < count; i += 1) {
      const angle = spin + (Math.PI * 2 * i) / count;
      const depth = 0.74 + 0.26 * (0.5 + 0.5 * Math.sin(angle)); // ближе к нам — крупнее
      const twinkle = 0.86 + 0.14 * Math.sin(spin * 2.4 + i * 2.1);
      const size = baseSize * depth * twinkle;
      const px = head.x + Math.cos(angle) * radiusX;
      const py = orbitY + Math.sin(angle) * radiusY;
      ctx.globalAlpha = alpha * (0.65 + 0.35 * depth);
      ctx.shadowBlur = cell * 0.5 * depth;
      traceStar(px, py, 5, size, size * 0.46, angle * 0.35 + i * 0.5);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    ctx.restore();
  }

  /** Стабильное «случайное» число 0..1 для пузырьков (без Math.random). */
  function hash01(seed) {
    const value = Math.sin(seed * 127.1) * 43758.5453;
    return value - Math.floor(value);
  }

  /** «Сачок»: гусеница растворяется во вспышке и пузырьках. */
  function drawCapture(worm) {
    const cell = board.cell;
    const t = Math.min(1, Math.max(0, (worm.captureT || 0) / CAPTURE_TIME));
    const pts = wormPoints(worm).map((p) => ({
      x: board.x + (p.x + 0.5) * cell,
      y: board.y + (p.y + 0.5) * cell,
    }));
    if (pts.length === 0) return;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // тело растворяется
    ctx.globalAlpha = Math.max(0, 1 - t * 1.2);
    ctx.strokeStyle = worm.color;
    ctx.lineWidth = cell * 0.66 * (1 - t * 0.35);
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = cell * (0.5 + t * 1.1);
    tracePath(pts);
    ctx.stroke();

    // круги-вспышки от сегментов
    ctx.shadowBlur = 0;
    for (let i = 0; i < pts.length; i += 1) {
      const p = pts[i];
      const local = (t - i * 0.045) / 0.72;
      if (local <= 0 || local >= 1) continue;
      ctx.globalAlpha = (1 - local) * 0.85;
      ctx.strokeStyle = '#ffe9a8';
      ctx.lineWidth = cell * 0.09;
      ctx.beginPath();
      ctx.arc(p.x, p.y, cell * (0.16 + local * 0.74), 0, Math.PI * 2);
      ctx.stroke();
    }

    // пузырьки, всплывающие вверх
    for (let i = 0; i < pts.length; i += 1) {
      const p = pts[i];
      for (let k = 0; k < 2; k += 1) {
        const seed = i * 7 + k * 3 + 1;
        const local = (t - (0.05 + hash01(seed) * 0.28)) / 0.68;
        if (local <= 0 || local >= 1) continue;
        const sway = Math.sin(local * Math.PI * 2 + seed) * cell * 0.26;
        const rise = local * cell * (0.85 + hash01(seed + 11) * 0.7);
        ctx.globalAlpha = (1 - local) * 0.8;
        ctx.fillStyle = k === 0 ? '#ffffff' : worm.color;
        ctx.beginPath();
        ctx.arc(p.x + sway, p.y - rise, cell * 0.09 * (1 - local * 0.4), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  /** Хвост змейки в клеточных координатах (с учётом рывка/отката). */
  function tailPoint(worm) {
    const p = pointAtArc(worm, worm.headArc - (worm.count - 1));
    const offset = worm.bumpOffset || 0;
    return { x: p.x + worm.direction.x * offset, y: p.y + worm.direction.y * offset };
  }

  /** Перебирает пары связанных змеек, которые сейчас лежат на поле. */
  function eachWormPair(callback) {
    const drawn = [];
    for (let i = 0; i < state.worms.length; i += 1) {
      const worm = state.worms[i];
      if (worm.pairId === null || worm.pairId === undefined) continue;
      if (drawn.indexOf(worm) >= 0) continue;
      const mate = findPairMate(worm, false);
      if (!mate) continue;
      drawn.push(worm, mate);

      const a = tailPoint(worm);
      const b = tailPoint(mate);
      const cell = board.cell;
      const info = {
        worm,
        mate,
        cell,
        ax: board.x + (a.x + 0.5) * cell,
        ay: board.y + (a.y + 0.5) * cell,
        bx: board.x + (b.x + 0.5) * cell,
        by: board.y + (b.y + 0.5) * cell,
        pulse: 0.5 + 0.5 * Math.sin(state.time * 3.4 + worm.pairId * 1.7),
        lit: hoverWorm !== null && hoverWorm !== undefined && hoverWorm.pairId === worm.pairId,
      };
      // отсечение: связки целиком за экраном не рисуем
      const pad = Math.max(30, cell * 2);
      if (
        Math.max(info.ax, info.bx) + pad < 0 || Math.min(info.ax, info.bx) - pad > view.w ||
        Math.max(info.ay, info.by) + pad < 0 || Math.min(info.ay, info.by) - pad > view.h
      ) {
        continue;
      }
      callback(info);
    }
  }

  /**
   * Контрастный «энергокабель» между хвостами пары.
   * Рисуется самым последним слоем — строго поверх тел и голов всех змеек,
   * чтобы соседи никогда не перекрывали линию связи.
   */
  function drawPairThreads() {
    if (!board.cell) return;
    eachWormPair((info) => {
      const dx = info.bx - info.ax;
      const dy = info.by - info.ay;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.5) return;

      // на крупных клетках кабель чуть толще, но базовые px сохраняем
      const scale = Math.max(0.9, Math.min(1.6, info.cell / 26));
      const glowBoost = info.lit ? 1.35 : 1;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // 1-й слой: широкая тёмная обводка-подложка — отсекает цветные тела под кабелем
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#0d1117';
      ctx.lineWidth = 6.5 * scale;
      ctx.beginPath();
      ctx.moveTo(info.ax, info.ay);
      ctx.lineTo(info.bx, info.by);
      ctx.stroke();

      // 2-й слой: яркая неоновая полоса. Свечение — широкая полупрозрачная
      // линия того же градиента (без shadowBlur: кабелей может быть много).
      const grad = ctx.createLinearGradient(info.ax, info.ay, info.bx, info.by);
      grad.addColorStop(0, info.worm.color);
      grad.addColorStop(0.5, '#00f5d4');
      grad.addColorStop(1, info.mate.color);
      ctx.strokeStyle = grad;
      ctx.globalAlpha = Math.min(1, 0.26 * glowBoost + 0.1 * info.pulse);
      ctx.lineWidth = 11 * scale * (1 + 0.14 * info.pulse);
      ctx.beginPath();
      ctx.moveTo(info.ax, info.ay);
      ctx.lineTo(info.bx, info.by);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 3.5 * scale * (1 + 0.1 * info.pulse);
      ctx.stroke();

      // 3-й слой: тонкая белая сердцевина — «жила» кабеля
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5 * scale;
      ctx.beginPath();
      ctx.moveTo(info.ax, info.ay);
      ctx.lineTo(info.bx, info.by);
      ctx.stroke();

      // бегущая искра: ходит от одного хвоста к другому и обратно
      const t = 0.5 - 0.5 * Math.cos(state.time * 1.9 + (info.worm.pairId || 0) * 1.3);
      const sx = info.ax + dx * t;
      const sy = info.ay + dy * t;
      const sparkR = 3.4 * scale;
      ctx.globalAlpha = Math.min(1, 0.3 * glowBoost);
      ctx.fillStyle = '#00f5d4';
      ctx.beginPath();
      ctx.arc(sx, sy, sparkR * 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#9ffff0';
      ctx.beginPath();
      ctx.arc(sx, sy, sparkR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(sx, sy, sparkR * 0.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    });
  }

  /**
   * Заметные круглые «узлы-кольца» на кончиках хвостов пары.
   * Рисуются поверх тел: тёмная окантовка + яркий неоновый ободок + белая точка.
   */
  function drawPairTailRings() {
    if (!board.cell) return;
    eachWormPair((info) => {
      const scale = Math.max(0.9, Math.min(1.6, info.cell / 26));
      const ring = (5.6 + 0.7 * info.pulse) * scale;
      const ends = [
        { x: info.ax, y: info.ay, color: info.worm.color },
        { x: info.bx, y: info.by, color: info.mate.color },
      ];
      ctx.save();
      for (let k = 0; k < ends.length; k += 1) {
        const end = ends[k];

        // тёмная окантовка-подложка, чтобы узел читался на любом теле
        ctx.globalAlpha = 1;
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#0d1117';
        ctx.beginPath();
        ctx.arc(end.x, end.y, ring * 1.5, 0, Math.PI * 2);
        ctx.fill();

        // яркий неоновый ободок: широкое полупрозрачное кольцо + чёткая линия
        ctx.strokeStyle = end.color;
        ctx.globalAlpha = Math.min(1, 0.3 * (info.lit ? 1.4 : 1));
        ctx.lineWidth = 2.6 * scale + 6;
        ctx.beginPath();
        ctx.arc(end.x, end.y, ring, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 2.6 * scale;
        ctx.stroke();

        // белая точка в центре узла
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(end.x, end.y, ring * 0.42, 0, Math.PI * 2);
        ctx.fill();

        // тонкая белая искра по ободку — узел «живёт»
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.lineWidth = 1 * scale;
        const sparkA = state.time * 2.2 + k * Math.PI + (info.worm.pairId || 0);
        ctx.beginPath();
        ctx.arc(end.x, end.y, ring, sparkA, sparkA + 0.9);
        ctx.stroke();
      }
      ctx.restore();
    });
  }

  /* ---------- «Ключ и Замок»: иконки, вспышка и связка ---------- */

  /** Контрастная иконка ключа: тёмная обводка + неоновое свечение цвета связки. */
  function drawKeyIcon(x, y, r, color, lit, pulse) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // дешёвый неоновый ореол вместо shadowBlur (под тёмной подложкой)
    ctx.globalAlpha = Math.min(1, 0.2 * (lit ? 1.6 : 1) + 0.12 * pulse);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r * 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // тёмная подложка — ключ читается на любом теле
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(7, 11, 17, 0.9)';
    ctx.beginPath();
    ctx.arc(x, y, r * 1.16, 0, Math.PI * 2);
    ctx.fill();

    const ringX = x - r * 0.34;
    const ringR = r * 0.34;

    // 1) тёмный силуэт ключа
    ctx.strokeStyle = '#070b11';
    ctx.lineWidth = Math.max(2, r * 0.36);
    ctx.beginPath();
    ctx.arc(ringX, y, ringR, 0, Math.PI * 2);
    ctx.moveTo(x - r * 0.02, y);
    ctx.lineTo(x + r * 0.8, y);
    ctx.moveTo(x + r * 0.52, y);
    ctx.lineTo(x + r * 0.52, y + r * 0.34);
    ctx.moveTo(x + r * 0.76, y);
    ctx.lineTo(x + r * 0.76, y + r * 0.28);
    ctx.stroke();

    // 2) неоновая сердцевина ключа
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.1, r * 0.19);
    ctx.beginPath();
    ctx.arc(ringX, y, ringR, 0, Math.PI * 2);
    ctx.moveTo(x - r * 0.02, y);
    ctx.lineTo(x + r * 0.8, y);
    ctx.moveTo(x + r * 0.52, y);
    ctx.lineTo(x + r * 0.52, y + r * 0.34);
    ctx.moveTo(x + r * 0.76, y);
    ctx.lineTo(x + r * 0.76, y + r * 0.28);
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    ctx.restore();
  }

  /** Контрастная иконка замка: тёмная окантовка, цепь и свечение цвета связки. */
  function drawLockIcon(x, y, r, color, lit, pulse) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // тёмная подложка
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(7, 11, 17, 0.9)';
    ctx.beginPath();
    ctx.arc(x, y, r * 1.16, 0, Math.PI * 2);
    ctx.fill();

    // звенья цепи по бокам замка: дешёвый ореол + тонкая линия
    ctx.strokeStyle = color;
    for (let s = -1; s <= 1; s += 2) {
      ctx.globalAlpha = 0.3;
      ctx.lineWidth = Math.max(1, r * 0.13) + 4;
      ctx.beginPath();
      ctx.arc(x + s * r * 1.28, y + r * 0.16, r * 0.16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = Math.max(1, r * 0.13);
      ctx.stroke();
    }

    // дужка замка: сначала тёмный контур, затем цветная дуга
    const shackleY = y - r * 0.26;
    const shackleR = r * 0.36;
    ctx.strokeStyle = '#070b11';
    ctx.lineWidth = Math.max(2, r * 0.42);
    ctx.beginPath();
    ctx.arc(x, shackleY, shackleR, Math.PI, Math.PI * 2);
    ctx.moveTo(x - shackleR, shackleY);
    ctx.lineTo(x - shackleR, y + r * 0.04);
    ctx.moveTo(x + shackleR, shackleY);
    ctx.lineTo(x + shackleR, y + r * 0.04);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.1, r * 0.24);
    ctx.beginPath();
    ctx.arc(x, shackleY, shackleR, Math.PI, Math.PI * 2);
    ctx.moveTo(x - shackleR, shackleY);
    ctx.lineTo(x - shackleR, y + r * 0.04);
    ctx.moveTo(x + shackleR, shackleY);
    ctx.lineTo(x + shackleR, y + r * 0.04);
    ctx.stroke();

    // корпус замка: ореол, яркая заливка + тёмная окантовка
    ctx.fillStyle = color;
    ctx.globalAlpha = Math.min(1, 0.22 * (lit ? 1.3 : 1) + 0.1 * pulse);
    roundRect(ctx, x - r * 0.82, y - r * 0.28, r * 1.64, r * 1.38, r * 0.32);
    ctx.fill();
    ctx.globalAlpha = 1;
    roundRect(ctx, x - r * 0.56, y - r * 0.02, r * 1.12, r * 0.86, r * 0.2);
    ctx.fill();
    ctx.strokeStyle = '#070b11';
    ctx.lineWidth = Math.max(1.4, r * 0.26);
    ctx.stroke();

    // замочная скважина
    ctx.fillStyle = '#070b11';
    ctx.beginPath();
    ctx.arc(x, y + r * 0.28, r * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(x - r * 0.05, y + r * 0.3, r * 0.1, r * 0.26);

    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    ctx.restore();
  }

  /** Иконка ключа или замка на теле змейки (не на голове, чтобы не закрыть глазки). */
  function drawKeyLockBadge(worm, pts, cell) {
    if (!pts || pts.length === 0) return;
    const index = Math.min(pts.length - 1, Math.max(1, Math.floor(pts.length / 2)));
    const p = pts[index];
    const x = p.x;
    const y = p.y;
    const r = Math.max(cell * 0.34, 7);
    const color = worm.lockColor || '#ffd700';
    const lit = worm === hoverWorm || (hoverLockMate !== null && worm === hoverLockMate);
    const pulse = 0.5 + 0.5 * Math.sin(state.time * 4.2 + (worm.id || 1) * 0.9);
    if (worm.keyId !== null && worm.keyId !== undefined) {
      drawKeyIcon(x, y, r, color, lit, pulse);
    } else if (worm.lockId !== null && worm.lockId !== undefined) {
      drawLockIcon(x, y, r, color, lit, pulse);
    }
  }

  /** Пиксельная точка иконки ключа/замка (тот же сегмент, что и у иконки). */
  function keyLockAnchor(worm) {
    const cell = board.cell;
    if (!worm || !cell) return null;
    const pts = wormPoints(worm);
    if (pts.length === 0) return null;
    const index = Math.min(pts.length - 1, Math.max(1, Math.floor(pts.length / 2)));
    return {
      x: board.x + (pts[index].x + 0.5) * cell,
      y: board.y + (pts[index].y + 0.5) * cell,
    };
  }

  /** Вспышка открытия замка: расходящееся кольцо и разлетающиеся звенья цепи. */
  function drawUnlockFlash(worm, cell) {
    const left = Math.max(0, Math.min(UNLOCK_TIME, worm.unlockT || 0));
    const p = 1 - left / UNLOCK_TIME;
    if (p <= 0 || p >= 1) return;
    const anchor = keyLockAnchor(worm);
    if (!anchor) return;
    const color = worm.lockColor || '#ffd700';
    const fade = 1 - p;

    ctx.save();
    // кольцо вспышки: широкий цветной ореол + белая линия (без shadowBlur)
    ctx.strokeStyle = color;
    ctx.globalAlpha = fade * 0.35;
    ctx.lineWidth = Math.max(1.4, cell * 0.1) + 7;
    ctx.beginPath();
    ctx.arc(anchor.x, anchor.y, cell * (0.35 + p * 0.9), 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.globalAlpha = fade * 0.9;
    ctx.lineWidth = Math.max(1.4, cell * 0.1);
    ctx.stroke();

    // разлетающиеся звенья цепи
    for (let k = 0; k < 5; k += 1) {
      const seed = (worm.id || 1) * 19 + k * 7;
      const angle = hash01(seed) * Math.PI * 2;
      const dist = cell * (0.3 + p * 0.85) * (0.7 + hash01(seed + 3) * 0.6);
      const x = anchor.x + Math.cos(angle) * dist;
      const y = anchor.y + Math.sin(angle) * dist - cell * 0.25 * p;
      ctx.globalAlpha = fade;
      ctx.fillStyle = k % 2 === 0 ? '#ffffff' : color;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1.4, cell * 0.09) * (1 - p * 0.4), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    ctx.restore();
  }

  /**
   * Пунктирная неоновая связка между ключом и замком — только когда курсор
   * наведён на одного из них. На плотных уровнях так легко найти пару.
   */
  function drawKeyLockLink() {
    if (!hoverWorm || !hoverLockMate || !board.cell) return;
    const cell = board.cell;
    const a = keyLockAnchor(hoverWorm);
    const b = keyLockAnchor(hoverLockMate);
    if (!a || !b) return;
    const color = hoverWorm.lockColor || '#ffd700';
    const pulse = 0.5 + 0.5 * Math.sin(state.time * 5);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.setLineDash([cell * 0.24, cell * 0.2]);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.6, cell * 0.09);
    // дешёвое свечение: сначала широкая полупрозрачная связка, затем яркая
    ctx.globalAlpha = 0.28 + 0.18 * pulse;
    ctx.lineWidth = Math.max(1.6, cell * 0.09) + 7;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.globalAlpha = 0.55 + 0.35 * pulse;
    ctx.lineWidth = Math.max(1.6, cell * 0.09);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  /** Пересчитывает видимую часть поля (в клетках) для отсечения отрисовки. */
  function updateCullBounds() {
    const cell = board.cell > 0 ? board.cell : 1;
    const margin = EXIT_MARGIN + 2;   // уползающая змейка рисуется и за краем поля
    cull.left = (0 - board.x) / cell - margin;
    cull.right = (view.w - board.x) / cell + margin;
    cull.top = (0 - board.y) / cell - margin;
    cull.bottom = (view.h - board.y) / cell + margin;
  }

  /** Попадает ли змейка в кадр хотя бы одним сегментом. */
  function wormInView(worm) {
    const segments = worm.segments || [];
    for (let s = 0; s < segments.length; s += 1) {
      const seg = segments[s];
      if (seg.x >= cull.left && seg.x <= cull.right && seg.y >= cull.top && seg.y <= cull.bottom) {
        return true;
      }
    }
    return false;
  }

  function draw() {
    if (!view.w || !view.h || !view.scale) return;
    ctx.setTransform(view.scale, 0, 0, view.scale, 0, 0);
    ctx.clearRect(0, 0, view.w, view.h);

    if (state.bgDirty) buildBackground();

    // видимая часть поля в клетках — по ней отсекаем отрисовку больших уровней
    updateCullBounds();

    // «Ключ и Замок»: подсветка второго конца связки при наведении
    hoverLockMate = findKeyLockMate(hoverWorm);

    ctx.save();
    if (state.shake > 0) ctx.translate(state.shakeX, state.shakeY);

    if (state.bg) ctx.drawImage(state.bg, 0, 0, view.w, view.h);
    // подложка клеток (кэш в скрытом canvas): пересобираем только при смене
    // уровня/масштаба, в кадре — один drawImage
    if (gridCacheStale()) buildGridCache();
    drawCellLayer();

    for (let i = 0; i < state.worms.length; i += 1) {
      const worm = state.worms[i];
      if (worm.state === 'gone') continue;
      if (worm.state === 'capturing') drawCapture(worm);
      else if (wormInView(worm)) drawWorm(worm);
    }

    // Связи парных змеек — самым последним слоем: строго поверх тел и голов.
    // Сначала «энергокабель», затем узлы-кольца на хвостах.
    drawPairThreads();
    drawPairTailRings();

    // Пунктирная связка «ключ — замок» при наведении на одного из них
    drawKeyLockLink();

    // Бейджи «Zzz» над спящими змейками — поверх тел, цифру всегда видно
    drawSleepBadges();

    // сбрасываем тени в конце кадра, чтобы интерфейс не тормозил
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';

    ctx.restore();
  }

  /* ---------- Правила: можно ли уползти ---------- */

  function buildOccupancy() {
    const map = new Set();
    for (let i = 0; i < state.worms.length; i += 1) {
      const worm = state.worms[i];
      if (worm.state === 'moving' || worm.state === 'gone' || worm.state === 'capturing') continue;
      for (let s = 0; s < worm.segments.length; s += 1) {
        const seg = worm.segments[s];
        map.add(seg.y * board.cols + seg.x);
      }
    }
    return map;
  }

  /** Свободен ли прямой путь от головы до края поля. */
  function canMove(worm, occupancy) {
    const dir = worm.direction;
    const head = worm.segments[0];
    if (!head) return false;
    let x = head.x + dir.x;
    let y = head.y + dir.y;
    let guard = board.cols + board.rows + 2;
    while (inBounds(x, y, board.cols, board.rows) && guard > 0) {
      guard -= 1;
      if (occupancy && occupancy.has(y * board.cols + x)) return false;
      x += dir.x;
      y += dir.y;
    }
    return true;
  }

  function findWormAt(point) {
    let best = null;
    let bestScore = Infinity;
    for (let i = 0; i < state.worms.length; i += 1) {
      const worm = state.worms[i];
      if (worm.state !== 'idle') continue;
      for (let s = 0; s < worm.segments.length; s += 1) {
        const seg = worm.segments[s];
        const distance = Math.hypot(seg.x - point.x, seg.y - point.y) - (s === 0 ? 0.18 : 0);
        if (distance < 0.62 && distance < bestScore) {
          bestScore = distance;
          best = worm;
        }
      }
    }
    return best;
  }

  /**
   * Напарница змейки по неоновой нити (та же pairId) или null.
   * requireIdle — для нажатия: связь работает, только если обе стоят на месте.
   */
  function findPairMate(worm, requireIdle) {
    if (!worm) return null;
    if (worm.pairId === null || worm.pairId === undefined) return null;
    if (worm.state === 'gone' || worm.state === 'capturing') return null;
    for (let i = 0; i < state.worms.length; i += 1) {
      const other = state.worms[i];
      if (other === worm || other.pairId !== worm.pairId) continue;
      if (other.state === 'gone' || other.state === 'capturing') continue;
      if (requireIdle && other.state !== 'idle') continue;
      return other;
    }
    return null;
  }

  function toCellPoint(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const px = (clientX - rect.left) * (view.w / rect.width);
    const py = (clientY - rect.top) * (view.h / rect.height);
    return {
      x: (px - board.x) / board.cell - 0.5,
      y: (py - board.y) / board.cell - 0.5,
    };
  }

  /* ---------- Курсор мыши: «рука» над змейкой, «хват» на поле ---------- */

  const pointer = { x: 0, y: 0, inside: false, type: '' };
  let hoverWorm = null;      // змейка под курсором (для подсветки и курсора-«руки»)
  let hoverLockMate = null;  // напарник по связке «ключ + замок» под курсором

  /** Меняет курсор только когда он реально отличается (без лишних перерисовок). */
  function setCursor(value) {
    const next = value || '';
    if (canvas.style.cursor === next) return;
    canvas.style.cursor = next;
  }

  /** Подсвечивает змейку под курсором и выбирает нужный вид курсора. */
  function refreshHover() {
    if (state.destroyed) return;

    // тащим поле — «кулак», подсветку змейки убираем
    if (drag.active) {
      hoverWorm = null;
      setCursor(drag.moved ? 'grabbing' : 'grab');
      return;
    }

    // курсор вне холста или это палец — наведения нет
    if (!pointer.inside || pointer.type === 'touch') {
      hoverWorm = null;
      setCursor('');
      return;
    }

    const active = state.phase === 'play' && !state.paused;
    const point = active ? toCellPoint(pointer.x, pointer.y) : null;
    const worm = point ? findWormAt(point) : null;
    hoverWorm = worm;
    setCursor(worm ? 'pointer' : 'grab');
  }

  /** Запоминает позицию курсора, обновляет его вид и подсветку. */
  function updatePointer(clientX, clientY, type) {
    const rect = canvas.getBoundingClientRect();
    pointer.x = clientX;
    pointer.y = clientY;
    pointer.inside =
      clientX >= rect.left && clientX <= rect.right &&
      clientY >= rect.top && clientY <= rect.bottom;
    if (type) pointer.type = type;
    refreshHover();
  }

  /** Курсор ушёл с игрового поля. */
  function onPointerLeave() {
    pointer.inside = false;
    refreshHover();
  }

  function startMove(worm) {
    // сначала 0.3 с подмигиваем одним глазом, затем уползаем
    worm.state = 'wink';
    worm.winkT = 0;
    worm.winkEye = Math.random() < 0.5 ? -1 : 1;
    worm.hint = false;
    playSound('wink');
  }

  /** Короткий «дёрг» вперёд и возврат на исходные клетки (неудача пары). */
  function nudgeWorm(worm, from) {
    if (!worm || worm.state === 'gone' || worm.state === 'capturing') return;
    worm.hint = false;
    worm.state = 'nudge';
    worm.nudgeT = 0;
    worm.nudgeFrom = Math.max(0, from || 0);
    worm.nudgePeak = NUDGE_DIST;
    worm.pairReacted = true;   // на этот тап напарница уже отреагировала
  }

  function shake() {
    state.shake = SHAKE_TIME;
  }

  /* ---------- «Ледяные змейки»: дрожь, раскол льда ---------- */

  /** Замороженная змейка не уползает: слегка дрожит на месте с ледяным стуком. */
  function shiverWorm(worm) {
    if (!worm || worm.state === 'gone' || worm.state === 'capturing') return;
    worm.hint = false;
    worm.shiverT = FROZEN_SHIVER_TIME;
    if (!worm.shiverSeed) worm.shiverSeed = Math.random() * Math.PI * 2;
    playSound('ice');
  }

  /** Касаются ли змейки друг друга хотя бы одной клеткой по вертикали/горизонтали. */
  function wormsTouch(a, b) {
    if (!a || !b || !Array.isArray(a.segments) || !Array.isArray(b.segments)) return false;
    const cols = board.cols;
    const rows = board.rows;
    const cells = new Set();
    for (let i = 0; i < b.segments.length; i += 1) {
      cells.add(b.segments[i].y * cols + b.segments[i].x);
    }
    for (let i = 0; i < a.segments.length; i += 1) {
      const seg = a.segments[i];
      if (seg.x + 1 < cols && cells.has(seg.y * cols + seg.x + 1)) return true;
      if (seg.x > 0 && cells.has(seg.y * cols + seg.x - 1)) return true;
      if (seg.y + 1 < rows && cells.has((seg.y + 1) * cols + seg.x)) return true;
      if (seg.y > 0 && cells.has((seg.y - 1) * cols + seg.x)) return true;
    }
    return false;
  }

  /**
   * Змейка уползла (или попалась в сачок) — раскалываем лёд у всех ледяных
   * змеек, которых она касалась. Раскол идёт с анимацией осколков.
   */
  function thawAround(leaver) {
    if (!leaver) return;
    let cracked = false;
    for (let i = 0; i < state.worms.length; i += 1) {
      const worm = state.worms[i];
      if (!worm.frozen) continue;
      if (worm.state === 'gone' || worm.state === 'capturing') continue;
      if (!wormsTouch(leaver, worm)) continue;
      worm.frozen = false;
      worm.thawT = THAW_TIME;
      worm.hint = false;
      cracked = true;
    }
    if (cracked) playSound('thaw');
  }

  /* ---------- «Спящие змейки»: покачивание, счётчик, пробуждение ---------- */

  /** Спящая змейка не уползает: мягко покачивается на месте, сердце не списывается. */
  function swaySleeping(worm) {
    if (!worm || worm.state === 'gone' || worm.state === 'capturing') return;
    worm.hint = false;
    worm.swayT = SLEEP_SWAY_TIME;
    if (!worm.swaySeed) worm.swaySeed = Math.random() * Math.PI * 2;
    playSound('sleep');
  }

  /**
   * Змейка уползла (или попалась в сачок) — на 1 ход просыпаются только спящие
   * ЕЁ цвета. Цвет цифры и букв «Zzz» показывает, кого нужно выпускать.
   * Змейки других цветов продолжают спать, их счётчик не меняется.
   * Когда счётчик дошёл до 0, змейка открывает глаза со вспышкой.
   */
  function wakeSleepers(leaver) {
    if (!leaver) return;
    const color = leaver.color;
    let woken = false;
    for (let i = 0; i < state.worms.length; i += 1) {
      const worm = state.worms[i];
      if (worm === leaver) continue;
      if (!(worm.sleepMoves > 0)) continue;
      if (worm.color !== color) continue;   // чужой цвет сон не будит
      worm.sleepMoves = Math.max(0, worm.sleepMoves - 1);
      if (worm.sleepMoves === 0) {
        worm.sleepBoostT = 0;
        worm.wakeT = WAKE_TIME;
        woken = true;
      }
    }
    if (woken) playSound('wake');
  }

  /**
   * Игрок ошибся (удар с потерей сердца) — непроснувшиеся спящие змейки
   * «засыпают обратно» на один ход, но не глубже initialSleepMoves.
   *
   * Важно: прибавку ограничиваем числом одноцветных змеек, которые ещё уйдут
   * РАНЬШЕ этой по порядку разборки. Именно их уходы гарантированно сжигают
   * счётчик, поэтому уровень остаётся проходимым при любом числе ошибок.
   */
  function sleepPenalty() {
    if (state.phase !== 'play') return;
    let punished = false;

    for (let i = 0; i < state.worms.length; i += 1) {
      const worm = state.worms[i];
      if (worm.state === 'gone' || worm.state === 'capturing') continue;
      if (!(worm.sleepMoves > 0)) continue;                      // проснувшихся не усыпляем
      if (worm.sleepMoves >= worm.initialSleepMoves) continue;    // глубже изначального сна не уходим

      const order = typeof worm.order === 'number' ? worm.order : i;
      let room = 0;   // сколько одноцветных змеек ещё уползёт раньше неё
      for (let j = 0; j < state.worms.length; j += 1) {
        const other = state.worms[j];
        if (other === worm) continue;
        if (other.state === 'gone' || other.state === 'capturing') continue;
        if (other.color !== worm.color) continue;
        const otherOrder = typeof other.order === 'number' ? other.order : j;
        if (otherOrder < order) room += 1;
      }

      const cap = Math.min(worm.initialSleepMoves, room);
      if (cap <= worm.sleepMoves) continue;                       // не хватит «будильщиков» — не рискуем
      worm.sleepMoves = Math.min(cap, worm.sleepMoves + 1);
      worm.sleepBoostT = SLEEP_BOOST_TIME;
      punished = true;
    }
    if (punished) playSound('sleep');
  }

  /* ---------- «Ключ и Замок»: покачивание, открытие ---------- */

  /** Запертая змейка не уползает: покачивается на месте с лязгом, сердце цело. */
  function shakeLocked(worm) {
    if (!worm || worm.state === 'gone' || worm.state === 'capturing') return;
    worm.hint = false;
    worm.lockShakeT = LOCK_SHAKE_TIME;
    if (!worm.lockSeed) worm.lockSeed = Math.random() * Math.PI * 2;
    playSound('locked');
    // первый тап по запертой змейке на уровне — короткая подсказка в интерфейсе
    if (!state.lockTipShown) {
      state.lockTipShown = true;
      emit('game:locked', { id: worm.lockId, color: worm.lockColor || '' });
    }
  }

  /** Змейка с ключом ушла (уползла или попалась в сачок) — открывает свой замок. */
  function unlockByKey(worm) {
    if (!worm || worm.keyId === null || worm.keyId === undefined) return;
    const keyId = worm.keyId;
    worm.keyId = null;
    for (let i = 0; i < state.worms.length; i += 1) {
      const other = state.worms[i];
      if (other === worm) continue;
      if (other.lockId !== keyId) continue;
      other.lockId = null;
      other.unlockT = UNLOCK_TIME;
      other.lockShakeT = 0;
      other.hint = false;
      playSound('unlock');
    }
  }

  /** Замок ушёл с поля (например, в сачке) — ключ больше не нужен. */
  function releaseKeyOfLock(worm) {
    if (!worm || worm.lockId === null || worm.lockId === undefined) return;
    const lockId = worm.lockId;
    for (let i = 0; i < state.worms.length; i += 1) {
      const other = state.worms[i];
      if (other === worm) continue;
      if (other.keyId === lockId) other.keyId = null;
    }
  }

  /** Сколько свободных клеток впереди — от головы до клетки перед препятствием. */
  function freeStepsAhead(worm, occupancy) {
    const dir = worm.direction;
    const head = worm.segments[0];
    if (!head) return 0;
    let x = head.x + dir.x;
    let y = head.y + dir.y;
    let free = 0;
    let guard = board.cols + board.rows + 2;
    while (inBounds(x, y, board.cols, board.rows) && guard > 0) {
      guard -= 1;
      if (occupancy && occupancy.has(y * board.cols + x)) break;
      free += 1;
      x += dir.x;
      y += dir.y;
    }
    return free;
  }

  /**
   * Удар о препятствие: тряска поля, минус сердце и оглушение.
   * skipHeart — у пары сердце списывается один раз за двоих.
   */
  function collide(worm, skipHeart) {
    worm.state = 'stun';
    worm.stunTimer = STUN_TIME;
    // сколько клеток успели проползти — с этой точки начнётся откат назад
    worm.stunStartOffset = Math.max(0, worm.headArc - worm.headStart);
    worm.spin = 0;
    shake();
    playSound('bump');
    abortPairMate(worm);
    if (!skipHeart) {
      loseHeart();
      sleepPenalty();   // ошибка игрока: спящие змейки «засыпают обратно» на 1 ход
    }
  }

  /** Напарница прерывает ход и возвращается на свои исходные клетки. */
  function abortPairMate(worm) {
    const mate = findPairMate(worm, false);
    if (!mate) return;
    if (mate.pairReacted) return;   // уже «дёрнулась» на этот тап
    if (mate.state === 'charge' || mate.state === 'stun' || mate.state === 'nudge') return;
    nudgeWorm(mate, Math.max(0, mate.headArc - mate.headStart));
  }

  function bumpWorm(worm, skipHeart) {
    const occupancy = buildOccupancy();
    for (let s = 0; s < worm.segments.length; s += 1) {
      occupancy.delete(worm.segments[s].y * board.cols + worm.segments[s].x);
    }
    const free = freeStepsAhead(worm, occupancy);

    worm.hint = false;
    worm.state = 'charge';      // ползёт вперёд, пока не упрётся в препятствие
    worm.chargeT = 0;
    worm.chargeTarget = free;
    worm.bumpOffset = 0;
    worm.skipHeart = !!skipHeart;

    if (free <= 0) collide(worm, worm.skipHeart); // препятствие вплотную — удар сразу
  }

  function loseHeart() {
    if (state.phase !== 'play') return;
    resetCombo();   // ошибка игрока обрывает серию
    state.hearts = Math.max(0, state.hearts - 1);
    emitHearts();
    if (state.hearts === 0) loseLevel();
  }

  /* ---------- Состояния уровня ---------- */

  function winLevel() {
    if (state.phase !== 'play') return;
    state.phase = 'win';
    playSound('win');
    hideOverlay();   // на победе карточка не нужна — экран победы рисует js/main.js
    emit('game:win', {
      level: state.level,
      boss: !!state.isBoss,
      finished: state.mode === 'normal' && state.level === TOTAL_LEVELS,
      shapeName: state.shapeName,
      // режим: 'daily' — «Уровень дня» (награда), 'practice' — «Пробный уровень»
      mode: state.mode,
      isDaily: state.mode === 'daily',
      isPractice: state.mode === 'practice',
      // время прохождения в секундах и число змеек — для панели результата
      time: state.elapsed,
      wormCount: state.worms.length,
    });
  }

  function loseLevel() {
    state.phase = 'lose';
    playSound('lose');
    showOverlay(
      t('game.loseTitle'),
      state.adReviveUsed ? t('game.loseTextUsed') : t('game.loseText'),
      t('game.restart'),
      'retry',
      true,
      state.adReviveUsed ? null : adContinueLabel()
    );
  }

  /** Возврат к обычному уровню игрока (из «Уровня дня» или пробного режима). */
  function backToMainLevel() {
    const level = state.mainLevel;
    loadLevel(level);
    saveProgress(level);
    emit('game:levelchange', { level, mode: 'normal' });
  }

  function nextLevel() {
    if (state.phase !== 'win') return;
    // «Тренировка»: «Ещё тренировка» = ещё один случайный сложный уровень
    if (state.mode === 'practice') {
      startPractice();
      return;
    }
    // «Уровень дня»: «Продолжить» возвращает к обычным уровням
    if (state.mode === 'daily') {
      hideOverlay();
      backToMainLevel();
      return;
    }
    // после 200-го уровня кампания не заканчивается — идёт бесконечный режим
    const next = state.level + 1;
    hideOverlay();
    loadLevel(next);
    saveProgress(next);
    emit('game:levelchange', { level: next, mode: 'normal' });
  }

  function restartLevel() {
    hideOverlay();
    // «Уровень дня»/«Пробный уровень» перезапускаем с тем же клубком
    if (state.mode !== 'normal' && state.specialLevel) {
      applyLevelData(state.specialLevel, { mode: state.mode });
      draw();
      emit('game:levelchange', { level: state.mainLevel, mode: state.mode });
      return;
    }
    loadLevel(state.level);
    emit('game:levelchange', { level: state.level, mode: 'normal' });
  }

  /** Загрузка обычного уровня по номеру. */
  function loadLevel(levelNumber) {
    applyLevelData(getLevel(levelNumber), null);
  }

  /** Старт «Уровня дня»: один и тот же уровень на всю календарную дату dateSeed. */
  function startDaily(dateSeed) {
    applyLevelData(getDailyLevel(dateSeed, false), { mode: 'daily' });
    draw();
    emit('game:levelchange', { level: state.mainLevel, mode: 'daily' });
  }

  /** Старт «Тренировки»: новый случайный сложный уровень без награды. */
  function startPractice() {
    applyLevelData(getDailyLevel(null, true), { mode: 'practice' });
    draw();
    emit('game:levelchange', { level: state.mainLevel, mode: 'practice' });
  }

  /**
   * Кладёт готовый уровень на поле.
   * @param {object} level уровень из js/levels.js
   * @param {{mode: string}|null} special режим, если это «Уровень дня»/пробный
   */
  function applyLevelData(level, special) {
    const mask = Array.isArray(level.gridMask) ? level.gridMask : [];
    board.rows = Math.max(1, mask.length);
    board.cols = Math.max(1, mask[0] ? mask[0].length : 1);

    state.mask = mask;
    state.shapeName = level.shapeName || '';
    // «БОСС»-уровень: маска силуэта для подсветки поля и флаг для текста победы
    state.silhouette = Array.isArray(level.silhouette) ? level.silhouette : null;
    // силуэт/маска нового уровня — подложку кэшируем заново
    state.gridDirty = true;
    state.isBoss = level.isBoss !== undefined
      ? !!level.isBoss
      : ((level.levelNumber || 0) % 10 === 0);

    if (special && special.mode) {
      // «Уровень дня»/«Пробный уровень»: номер уровня игрока не меняется
      state.mode = special.mode;
      state.specialLevel = level;
      state.level = state.mainLevel;
    } else {
      const n = level.levelNumber || clampLevelNumber(state.level);
      state.mode = 'normal';
      state.specialLevel = null;
      state.mainLevel = n;
      state.level = n;
    }

    state.hearts = MAX_HEARTS;
    state.elapsed = 0;   // новый уровень или рестарт — таймер с нуля
    state.phase = 'play';
    resetCombo();   // новый уровень или рестарт — серия начинается заново
    state.shake = 0;
    state.adReviveUsed = false;      // новая попытка уровня — реклама снова доступна
    state.adRevivePending = false;
    state.shakeX = 0;
    state.shakeY = 0;
    state.hint = 0;
    state.boosterMode = null;
    state.lockTipShown = false;   // на новом уровне подсказка про ключ показывается снова
    state.worms = (level.worms || []).map(buildRuntimeWorm);
    hoverWorm = null;         // подсветка наведения сбрасывается при смене уровня

    // масштаб уровня: большие поля открываются приближенными, чтобы змейки
    // было удобно нажимать; ручной зум игрока переносится как множитель
    const autoZoom = zoomForGrid(Math.max(board.cols, board.rows));
    state.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, autoZoom * (state.zoomFactor || 1)));
    emit('game:zoomui', { zoom: state.zoom });

    layoutBoard();
    // новый уровень и рестарт — камера снова по центру клубка
    resetCamera();
    hideOverlay();
    updateCounter();
    emitHearts();
  }

  /** Может ли гусеница прямо сейчас уползти без столкновений. */
  function canWormEscape(worm) {
    if (!worm || worm.state !== 'idle' || worm.segments.length === 0) return false;
    if (worm.frozen) return false;   // лёд не даёт уползти (и подсказка её не берёт)
    if (worm.sleepMoves > 0) return false;   // спящую подсказка не берёт, пока счётчик не 0
    if (worm.lockId !== null && worm.lockId !== undefined) return false;  // запертую не берём
    return canMove(worm, wormOccupancy(worm));
  }

  /** Пройдёт ли вся пара: обе должны уползти одновременно. */
  function canPairEscape(worm) {
    if (!canWormEscape(worm)) return false;
    const mate = findPairMate(worm, true);
    return !mate || canWormEscape(mate);
  }

  /** Снимает подсветку подсказки со всех гусениц. */
  function clearHintMarks() {
    state.hint = 0;
    for (let i = 0; i < state.worms.length; i += 1) state.worms[i].hint = false;
  }

  /** Бустер «Подсказка»: подсвечивает гусеницу, которая может уползти. */
  function showHint() {
    if (state.phase !== 'play' || state.paused) {
      emit('game:boosterused', { type: 'hint', ok: false, reason: 'inactive' });
      return false;
    }

    let pick = null;
    let pickMate = null;
    for (let i = 0; i < state.worms.length; i += 1) {
      if (canPairEscape(state.worms[i])) {
        pick = state.worms[i];
        pickMate = findPairMate(pick, true);
        break;
      }
    }

    if (!pick) {
      emit('game:boosterused', { type: 'hint', ok: false, reason: 'blocked' });
      return false;
    }

    clearHintMarks();
    pick.hint = true;
    if (pickMate) pickMate.hint = true;   // парную подсказываем сразу двумя концами
    state.hint = HINT_TIME;
    playSound('hint');
    emit('game:boosterused', { type: 'hint', ok: true });
    return true;
  }

  /* ---------- Бустеры «Сачок» и «Разворот»: режим выбора цели ---------- */

  /** Включает (или выключает) режим выбора гусеницы. */
  function setBoosterMode(mode) {
    const next = mode === 'net' || mode === 'flip' ? mode : null;
    state.boosterMode = next;
    if (next) clearHintMarks();
  }

  function finishBoosterMode() {
    state.boosterMode = null;
  }

  /** «Сачок» рвёт неоновую нить: напарница становится обычной одиночной змейкой. */
  function breakPair(worm) {
    if (!worm || worm.pairId === null || worm.pairId === undefined) return;
    const pairId = worm.pairId;
    for (let i = 0; i < state.worms.length; i += 1) {
      if (state.worms[i].pairId === pairId) state.worms[i].pairId = null;
    }
  }

  /** «Сачок»: гусеница лопается пузырьками и убирается с поля. */
  function captureWorm(worm) {
    if (!worm || worm.state !== 'idle') return false;
    worm.hint = false;
    breakPair(worm);            // связь по нити разрывается
    // «Ключ и Замок»: сачок берёт и запертую. Если поймали ключ — замок
    // открывается; если поймали замок — ключ больше не нужен.
    unlockByKey(worm);
    releaseKeyOfLock(worm);
    worm.state = 'capturing';
    worm.captureT = 0;
    worm.frozen = false;        // лёд не мешает сачку: змейка поймана
    worm.thawT = 0;
    playSound('capture');
    registerClear(worm);        // «Сачок» тоже участвует в комбо
    thawAround(worm);           // соседний лёд раскалывается
    wakeSleepers(worm);         // спящие просыпаются на один ход
    finishBoosterMode();
    updateCounter();
    emit('game:boosterused', { type: 'net', ok: true });
    return true;
  }

  /** «Разворот»: голова и хвост меняются местами (глазки — на новом конце). */
  function flipWorm(worm) {
    if (!worm || worm.state !== 'idle') return false;
    if (!Array.isArray(worm.segments) || worm.segments.length < 2) return false;

    worm.segments.reverse();
    const head = worm.segments[0];
    const neck = worm.segments[1];
    const dir = { x: Math.sign(head.x - neck.x), y: Math.sign(head.y - neck.y) };
    if (dir.x === 0 && dir.y === 0) return false;

    const rebuilt = buildRuntimeWorm({
      id: worm.id,
      color: worm.color,
      order: worm.order,
      pairId: worm.pairId,      // связь по нити сохраняется
      frozen: worm.frozen,      // лёд (если змейку развернули до заморозки) сохраняется
      thawT: worm.thawT,        // незаконченная анимация раскола не обрывается
      sleepMoves: worm.sleepMoves,  // счётчик «Zzz» сохраняется
      initialSleepMoves: worm.initialSleepMoves,  // предел сна для штрафа за ошибку
      wakeT: worm.wakeT,            // вспышка пробуждения не обрывается
      keyId: worm.keyId,            // роль ключа/замка сохраняется
      lockId: worm.lockId,
      lockColor: worm.lockColor,
      segments: worm.segments,
      direction: dir,
    });

    const index = state.worms.indexOf(worm);
    if (index >= 0) state.worms[index] = rebuilt;
    else state.worms.push(rebuilt);
    if (hoverWorm === worm) hoverWorm = rebuilt;

    playSound('flip');
    finishBoosterMode();
    emit('game:boosterused', { type: 'flip', ok: true });
    return true;
  }

  /* ---------- Обновление состояния ---------- */

  /**
   * Скорость уползания. На больших полях (до 48x48) путь до края в клетках
   * в разы длиннее, поэтому ускоряем движение — иначе уборка змейки длится
   * по несколько секунд. На маленьких полях остаётся прежней.
   */
  function wormSpeed() {
    const size = Math.max(board.cols, board.rows);
    if (size <= 14) return WORM_SPEED;
    return WORM_SPEED * Math.min(2.6, size / 14);
  }

  function update(dt) {
    state.time += dt;   // общее время анимаций: пульсация неоновой нити
    // таймер прохождения: update() не вызывается на паузе (меню, магазин,
    // «Уровень дня», окно поражения), поэтому время честно останавливается
    if (state.phase === 'play') state.elapsed += dt;

    if (state.shake > 0) {
      state.shake = Math.max(0, state.shake - dt);
      const power = state.shake / SHAKE_TIME;
      const amp = Math.max(1, view.w * 0.012) * power;
      state.shakeX = (Math.random() * 2 - 1) * amp;
      state.shakeY = (Math.random() * 2 - 1) * amp;
    } else if (state.shakeX || state.shakeY) {
      state.shakeX = 0;
      state.shakeY = 0;
    }

    if (state.hint > 0) {
      state.hint = Math.max(0, state.hint - dt);
      if (state.hint === 0) clearHintMarks();
    }

    // Окно поражения замораживает поле: гусеницы не уползают, пока игрок
    // выбирает «Продолжить за рекламу» — игра вернётся с того же места.
    if (state.phase === 'lose') return;

    let alive = 0;
    for (let i = 0; i < state.worms.length; i += 1) {
      const worm = state.worms[i];
      // «Ледяные змейки»: тикают таймеры дрожи от тапа и анимации раскола льда
      if (worm.shiverT > 0) worm.shiverT = Math.max(0, worm.shiverT - dt);
      if (worm.thawT > 0) worm.thawT = Math.max(0, worm.thawT - dt);
      // «Спящие змейки»: тикают покачивание от тапа, вспышка пробуждения и всплеск «Zzz»
      if (worm.swayT > 0) worm.swayT = Math.max(0, worm.swayT - dt);
      if (worm.wakeT > 0) worm.wakeT = Math.max(0, worm.wakeT - dt);
      if (worm.sleepBoostT > 0) worm.sleepBoostT = Math.max(0, worm.sleepBoostT - dt);
      // «Ключ и Замок»: тикают покачивание от тапа и вспышка открытия
      if (worm.lockShakeT > 0) worm.lockShakeT = Math.max(0, worm.lockShakeT - dt);
      if (worm.unlockT > 0) worm.unlockT = Math.max(0, worm.unlockT - dt);
      if (worm.state === 'wink') {
        worm.winkT = (worm.winkT || 0) + dt;
        if (worm.winkT >= WINK_TIME) {
          worm.state = 'moving';
          worm.winkT = 0;
          playSound('move');
        }
        alive += 1;
      } else if (worm.state === 'moving') {
        worm.headArc += wormSpeed() * dt;
        if (worm.headArc - worm.headStart >= worm.exitTravel) {
          worm.state = 'gone';
          unlockByKey(worm);        // ушёл ключ — его замок открывается
          releaseKeyOfLock(worm);   // ушёл замок — ключ больше не нужен
          thawAround(worm);   // змейка уползла — раскалываем лёд у соседок
          wakeSleepers(worm); // ...и будим спящих на один ход
          registerClear(worm);  // комбо: звук ухода поднимается с каждым шагом серии
        } else {
          alive += 1;
        }
      } else if (worm.state === 'charge') {
        // рывок вперёд по своим клеткам до клетки перед препятствием
        worm.chargeT = (worm.chargeT || 0) + dt;
        const travelled = Math.min(worm.chargeTarget, worm.chargeT * CHARGE_SPEED);
        worm.headArc = worm.headStart + travelled;
        if (travelled >= worm.chargeTarget) collide(worm, worm.skipHeart);
        alive += 1;
      } else if (worm.state === 'stun') {
        // оглушение: плавный откат задом наперёд на исходные клетки
        worm.stunTimer = Math.max(0, (worm.stunTimer || 0) - dt);
        const p = 1 - worm.stunTimer / STUN_TIME;
        const ease = p * p * (3 - 2 * p); // плавное начало и конец
        worm.headArc = worm.headStart + (worm.stunStartOffset || 0) * (1 - ease);
        worm.spin = (worm.spin || 0) + dt * STUN_SPIN;
        if (worm.stunTimer <= 0) {
          worm.state = 'idle';
          worm.headArc = worm.headStart;
          worm.spin = 0;
        }
        alive += 1;
      } else if (worm.state === 'capturing') {
        worm.captureT = (worm.captureT || 0) + dt;
        if (worm.captureT >= CAPTURE_TIME) {
          worm.state = 'gone';
        } else {
          alive += 1;
        }
      } else if (worm.state === 'nudge') {
        // напарница пары «дёрнулась» вперёд и плавно вернулась на исходные клетки
        worm.nudgeT = (worm.nudgeT || 0) + dt;
        const p = Math.min(1, worm.nudgeT / NUDGE_TIME);
        const from = worm.nudgeFrom || 0;
        worm.headArc = worm.headStart + from * (1 - p) + Math.sin(p * Math.PI) * (worm.nudgePeak || 0);
        if (p >= 1) {
          worm.state = 'idle';
          worm.headArc = worm.headStart;
          worm.nudgeFrom = 0;
          worm.nudgePeak = 0;
        }
        alive += 1;
      } else if (worm.state === 'idle') {
        alive += 1;
      }
    }

    if (state.phase === 'play') {
      if (state.worms.length > 0 && alive === 0) winLevel();
    }

    updateCounter();
  }

  function loop(timestamp) {
    if (state.destroyed) return;
    const dt = state.lastTs ? Math.min(0.06, (timestamp - state.lastTs) / 1000) : 0;
    state.lastTs = timestamp;
    if (!state.paused) update(dt);
    draw();
    state.rafId = window.requestAnimationFrame(loop);
  }

  /* ---------- Управление касанием ---------- */

  function handleTap(clientX, clientY) {
    if (state.paused || state.phase !== 'play') return;
    ensureAudio();
    const point = toCellPoint(clientX, clientY);
    if (!point) return;
    const worm = findWormAt(point);

    // режим бустера «Сачок» / «Разворот»: ждём клик именно по гусенице
    if (state.boosterMode) {
      if (!worm) return;
      if (state.boosterMode === 'net') {
        captureWorm(worm);                 // «Сачок» берёт даже ледяную змейку
      } else if (isLockedWorm(worm)) {
        // «Разворот» на запертую змейку не действует: покачивание, заряд не тратим
        shakeLocked(worm);
        emit('game:boosterused', { type: 'flip', ok: false, reason: 'locked' });
      } else if (worm.frozen) {
        // «Разворот» на ледяную змейку не действует: дрожь и стук, заряд не тратим
        shiverWorm(worm);
        emit('game:boosterused', { type: 'flip', ok: false, reason: 'frozen' });
      } else if (worm.sleepMoves > 0) {
        // «Разворот» на спящую змейку не действует: она только сонно покачивается
        swaySleeping(worm);
        emit('game:boosterused', { type: 'flip', ok: false, reason: 'asleep' });
      } else {
        flipWorm(worm);
      }
      draw();
      return;
    }

    if (!worm) return;

    // «Ледяные змейки»: заблокирована льдом — не стартует, сердце не отнимается
    if (worm.frozen) {
      shiverWorm(worm);
      return;
    }

    // «Спящие змейки»: пока sleepMoves > 0 змейка спит — не едет, сердце не списывается
    if (worm.sleepMoves > 0) {
      swaySleeping(worm);
      return;
    }

    // «Ключ и Замок»: пока замок закрыт, змейка только покачивается на месте
    if (isLockedWorm(worm)) {
      shakeLocked(worm);
      return;
    }

    // «Парные змейки»: нажатие на одну запускает сразу обе связанные змейки
    const mate = findPairMate(worm, false);
    if (mate) {
      if (mate.state !== 'idle') return;   // напарница ещё в анимации
      handlePairTap(worm, mate);
      return;
    }

    const occupancy = wormOccupancy(worm);
    if (canMove(worm, occupancy)) startMove(worm);
    else bumpWorm(worm);
  }

  /** Занятые клетки поля без тела самой змейки: её собственный путь не мешает. */
  function wormOccupancy(worm) {
    const occupancy = buildOccupancy();
    for (let s = 0; s < worm.segments.length; s += 1) {
      occupancy.delete(worm.segments[s].y * board.cols + worm.segments[s].x);
    }
    return occupancy;
  }

  /**
   * Парные змейки ходят вместе:
   *   обе свободны — подмигивают и уползают (засчитываются обе);
   *   у одной есть препятствие — она врезается, напарница дёргается и остаётся,
   *   списывается 1 сердце на двоих.
   */
  function handlePairTap(a, b) {
    a.pairReacted = false;   // новый тап — реакции напарниц сбрасываем
    b.pairReacted = false;

    const freeA = canMove(a, wormOccupancy(a));
    const freeB = canMove(b, wormOccupancy(b));

    if (freeA && freeB) {
      startMove(a);
      startMove(b);
      return;
    }

    const blocked = [];
    if (!freeA) blocked.push(a);
    if (!freeB) blocked.push(b);
    for (let i = 0; i < blocked.length; i += 1) {
      bumpWorm(blocked[i], i > 0);   // сердце — один раз за ошибку пары
    }
    if (blocked.length === 1) {
      nudgeWorm(freeA ? a : b, 0);   // напарница дёргается и остаётся на месте
    }
  }

  /* ---------- Перетаскивание поля: начали / двигаем / отпустили ---------- */

  /** Первые два пальца на экране (для «щипка»). */
  function pinchPair() {
    if (pointers.size < 2) return null;
    const list = [];
    pointers.forEach((point) => list.push(point));
    return [list[0], list[1]];
  }

  function pinchDistance(pair) {
    const dx = pair[0].x - pair[1].x;
    const dy = pair[0].y - pair[1].y;
    return Math.max(1, Math.sqrt(dx * dx + dy * dy));
  }

  /** Второй палец: перетаскивание отменяем (иначе змейка «уползёт» от щипка). */
  function startPinch() {
    const pair = pinchPair();
    if (!pair) return;
    if (drag.active) {
      drag.moved = true;      // тап по змейке не должен сработать
      endDrag(true);
    }
    pinch.active = true;
    pinch.startDist = pinchDistance(pair);
    pinch.startZoom = currentZoom();
    canvas.classList.remove('is-dragging');
  }

  /** Двигаем пальцы — масштаб считается от расстояния между ними. */
  function movePinch() {
    if (!pinch.active) return;
    const pair = pinchPair();
    if (!pair) return;
    const middle = {
      x: (pair[0].x + pair[1].x) / 2,
      y: (pair[0].y + pair[1].y) / 2,
    };
    const ratio = pinchDistance(pair) / pinch.startDist;
    applyZoom(pinch.startZoom * ratio, screenToCanvasPoint(middle.x, middle.y));
  }

  function endPinchPointer(pointerId) {
    if (pointerId !== undefined && pointerId !== null) pointers.delete(pointerId);
    if (!pinch.active) return;
    const pair = pinchPair();
    if (!pair) {
      pinch.active = false;
      return;
    }
    // пальцев всё ещё два — пересчитываем базу, чтобы масштаб не «прыгнул»
    pinch.startDist = pinchDistance(pair);
    pinch.startZoom = currentZoom();
  }

  /** Колесо мыши / тачпада: масштаб вокруг курсора. */
  function onWheel(event) {
    if (state.paused) return;
    let delta = Number(event.deltaY) || 0;
    if (event.deltaMode === 1) delta *= 16;        // строки → пиксели
    else if (event.deltaMode === 2) delta *= 400;  // страницы → пиксели
    if (!delta) return;
    if (typeof event.preventDefault === 'function') event.preventDefault();
    // один «щелчок» колеса (≈100) меняет масштаб примерно на 16%
    const factor = Math.min(1.25, Math.max(0.8, 1 - delta * 0.0016));
    applyZoom(currentZoom() * factor, screenToCanvasPoint(event.clientX, event.clientY));
  }

  function beginDrag(clientX, clientY, pointerId) {
    drag.active = true;
    drag.moved = false;
    drag.id = pointerId === undefined ? null : pointerId;
    drag.startX = clientX;
    drag.startY = clientY;
    drag.lastX = clientX;
    drag.lastY = clientY;
  }

  function moveDrag(clientX, clientY) {
    if (!drag.active) return;

    if (!drag.moved) {
      const dx = clientX - drag.startX;
      const dy = clientY - drag.startY;
      // маленький сдвиг — всё ещё «клик», поле не двигаем
      if (dx * dx + dy * dy < PAN_THRESHOLD * PAN_THRESHOLD) return;
      drag.moved = true;
      canvas.classList.add('is-dragging');
    }

    const delta = screenDelta(clientX - drag.lastX, clientY - drag.lastY);
    drag.lastX = clientX;
    drag.lastY = clientY;
    camera.x += delta.x;
    camera.y += delta.y;
    applyCamera();
    draw();
  }

  /**
   * Отпускание. Если сдвига не было — это клик по гусенице.
   * Если поле тащили — клик не срабатывает (иначе змейка «уползала» бы случайно).
   */
  function endDrag(cancelled) {
    if (!drag.active) return;
    const wasDrag = drag.moved;
    const startX = drag.startX;
    const startY = drag.startY;
    drag.active = false;
    drag.moved = false;
    drag.id = null;
    canvas.classList.remove('is-dragging');
    if (wasDrag || cancelled) return;
    handleTap(startX, startY);
  }

  function onPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (typeof event.preventDefault === 'function') event.preventDefault();
    ensureAudio();
    if (event.pointerId !== undefined) {
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    // два пальца — это «щипок»: поле не тащим и змеек не нажимаем
    if (pointers.size >= 2) {
      startPinch();
      return;
    }
    if (drag.active) return;                 // второй палец не мешает перетаскиванию
    beginDrag(event.clientX, event.clientY, event.pointerId);
    refreshHover();                          // нажали — курсор становится «хватом»
    if (event.pointerId !== undefined && typeof canvas.setPointerCapture === 'function') {
      try { canvas.setPointerCapture(event.pointerId); } catch (error) { /* не критично */ }
    }
  }

  function onPointerMove(event) {
    if (event.pointerId !== undefined && pointers.has(event.pointerId)) {
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    if (pinch.active) {
      if (typeof event.preventDefault === 'function') event.preventDefault();
      movePinch();
      return;
    }
    if (drag.active) {
      if (drag.id !== null && event.pointerId !== undefined && event.pointerId !== drag.id) return;
      if (drag.moved && typeof event.preventDefault === 'function') event.preventDefault();
      moveDrag(event.clientX, event.clientY);
    }
    // наведение мышью: «рука» над змейкой, «хват» на пустом поле
    if (event.pointerType !== 'touch') updatePointer(event.clientX, event.clientY, event.pointerType);
  }

  function onPointerUp(event) {
    if (pinch.active) {
      // палец после «щипка»: масштаб уже применён, тап по змейке не нужен
      endPinchPointer(event.pointerId);
      return;
    }
    if (event.pointerId !== undefined) pointers.delete(event.pointerId);
    if (!drag.active) {
      if (event.pointerType !== 'touch') updatePointer(event.clientX, event.clientY, event.pointerType);
      return;
    }
    if (drag.id !== null && event.pointerId !== undefined && event.pointerId !== drag.id) return;
    if (event.pointerId !== undefined && typeof canvas.releasePointerCapture === 'function') {
      try { canvas.releasePointerCapture(event.pointerId); } catch (error) { /* уже отпущен */ }
    }
    endDrag(false);
    // после отпускания — снова «рука» над змейкой или «хват» на поле
    updatePointer(event.clientX, event.clientY, event.pointerType);
  }

  function onPointerCancel(event) {
    if (event && event.pointerId !== undefined) {
      pointers.delete(event.pointerId);
      if (pinch.active && pointers.size < 2) pinch.active = false;
    }
    endDrag(true);
    pointer.inside = false;
    refreshHover();
  }

  /* Слушатели собираем в список, чтобы корректно снять их в destroy(). */
  const canvasListeners = [];
  function listenOn(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    canvasListeners.push({ target, type, handler, options });
  }

  let lastTouchTs = 0;

  if (window.PointerEvent) {
    listenOn(canvas, 'pointerdown', onPointerDown, { passive: false });
    listenOn(window, 'pointermove', onPointerMove, { passive: false });
    listenOn(window, 'pointerup', onPointerUp);
    listenOn(window, 'pointercancel', onPointerCancel);
    listenOn(canvas, 'pointerleave', onPointerLeave);
  } else {
    // запасной вариант для старых браузеров: touch- и mouse-события
    listenOn(canvas, 'touchstart', (event) => {
      const touch = event.changedTouches && event.changedTouches[0];
      if (!touch || drag.active) return;
      lastTouchTs = Date.now();
      ensureAudio();
      beginDrag(touch.clientX, touch.clientY, null);
    }, { passive: true });

    listenOn(canvas, 'touchmove', (event) => {
      const touch = event.changedTouches && event.changedTouches[0];
      if (!touch || !drag.active) return;
      if (drag.moved && event.cancelable) event.preventDefault();
      moveDrag(touch.clientX, touch.clientY);
    }, { passive: false });

    listenOn(canvas, 'touchend', () => endDrag(false), { passive: true });
    listenOn(canvas, 'touchcancel', () => endDrag(true), { passive: true });

    listenOn(canvas, 'mousedown', (event) => {
      if (event.button !== 0 || drag.active) return;
      if (Date.now() - lastTouchTs < 800) return;   // это «эхо» тапа на тач-экране
      ensureAudio();
      beginDrag(event.clientX, event.clientY, null);
    });
    listenOn(window, 'mousemove', (event) => {
      if (drag.active) moveDrag(event.clientX, event.clientY);
      updatePointer(event.clientX, event.clientY, 'mouse');
    });
    listenOn(window, 'mouseup', (event) => {
      endDrag(false);
      updatePointer(event.clientX, event.clientY, 'mouse');
    });
    listenOn(canvas, 'mouseleave', onPointerLeave);
  }

  // колесо мыши / тачпада: масштаб поля вокруг курсора (десктоп, VK Desktop)
  listenOn(canvas, 'wheel', onWheel, { passive: false });

  /* ---------- События от панели управления (js/main.js) ---------- */

  function onRestart() {
    restartLevel();
  }

  function onPauseEvent(event) {
    state.paused = !!(event.detail && event.detail.paused);
    if (state.paused) finishBoosterMode();
  }

  function onSoundEvent(event) {
    state.muted = !!(event.detail && event.detail.muted);
    if (!state.muted) ensureAudio();
  }

  function onZoomEvent(event) {
    applyZoom(event.detail && event.detail.zoom);
  }

  function onBoosterEvent(event) {
    const type = event.detail && event.detail.type;
    if (type === 'hint') showHint();
  }

  function onBoosterModeEvent(event) {
    setBoosterMode(event.detail && event.detail.mode);
  }

  function onFirstInput() {
    ensureAudio();
  }

  /** Кнопка «Продолжить» на экране победы (js/main.js) — грузим следующий уровень. */
  function onWinContinue() {
    if (state.phase !== 'win') return;
    nextLevel();
  }

  const listeners = [
    ['game:restart', onRestart],
    ['game:pause', onPauseEvent],
    ['game:sound', onSoundEvent],
    ['game:zoomchange', onZoomEvent],
    ['game:booster', onBoosterEvent],
    ['game:boostermode', onBoosterModeEvent],
    ['game:firstinput', onFirstInput],
    ['game:wincontinue', onWinContinue],
    ['game:adcontinue-result', onAdContinueResult],
  ];

  for (let i = 0; i < listeners.length; i += 1) {
    window.addEventListener(listeners[i][0], listeners[i][1]);
  }

  /* ---------- Публичный интерфейс ---------- */

  const api = {
    getLevel() {
      return state.level;
    },
    getHearts() {
      return state.hearts;
    },
    /** Режим игры: 'normal' | 'daily' | 'practice'. */
    getMode() {
      return state.mode;
    },
    setLevel(levelNumber) {
      loadLevel(levelNumber);
      draw();
    },
    /** «Уровень дня»: dateSeed вида YYYYMMDD (например, 20261213). */
    startDaily(dateSeed) {
      startDaily(dateSeed);
    },
    /** «Тренировка»: каждый раз новый случайный сложный уровень без награды. */
    startPractice() {
      startPractice();
    },
    restart() {
      restartLevel();
      draw();
    },
    resize() {
      if (measure()) {
        layoutBoard();
        state.bgDirty = true;
        state.gridDirty = true;
        draw();
      }
    },
    render() {
      draw();
    },
    setPaused(paused) {
      state.paused = !!paused;
    },
    setMuted(muted) {
      state.muted = !!muted;
    },
    setZoom(zoom) {
      applyZoom(zoom);
    },
    destroy() {
      state.destroyed = true;
      window.cancelAnimationFrame(state.rafId);
      for (let i = 0; i < listeners.length; i += 1) {
        window.removeEventListener(listeners[i][0], listeners[i][1]);
      }
      for (let i = 0; i < canvasListeners.length; i += 1) {
        const item = canvasListeners[i];
        item.target.removeEventListener(item.type, item.handler, item.options);
      }
      if (canvas.classList.contains('is-dragging')) canvas.classList.remove('is-dragging');
      hoverWorm = null;
      canvas.style.cursor = '';
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      if (audioCtx && typeof audioCtx.close === 'function') {
        try { audioCtx.close(); } catch (error) { /* уже закрыт */ }
      }
      audioCtx = null;
    },
  };

  /* ---------- Запуск ---------- */

  measure();
  loadLevel(state.level);
  draw();
  state.rafId = window.requestAnimationFrame(loop);

  return api;
}

// Игра доступна и именованным экспортом (для js/main.js), и через default.
export default { createGame };





