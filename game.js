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
 */

import { getLevel, TOTAL_LEVELS } from './levels.js';
import { saveProgress } from './vk.js';

const SOUND_KEY = 'gusw_sound';
const MAX_HEARTS = 3;
const WORM_SPEED = 10;         // клеток в секунду
const BUMP_TIME = 0.42;        // откат после столкновения, сек
const SHAKE_TIME = 0.45;       // тряска поля, сек
const WIN_AUTO_DELAY = 2;      // авто-переход на следующий уровень, сек
const HINT_TIME = 3;           // подсветка подсказки, сек
const CAPTURE_TIME = 0.55;     // анимация «Сачка» (вспышка и пузырьки), сек
const EXIT_MARGIN = 12;        // запас клеток за краем поля для «улёта»
const MAX_DPR = 3;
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
  const board = { x: 0, y: 0, cell: 24, cols: 9, rows: 9, w: 0, h: 0 };

  const state = {
    level: clampLevelNumber(config.level),
    hearts: MAX_HEARTS,
    phase: 'play',            // play | win | lose
    paused: false,
    muted: config.muted === undefined ? readMutePreference() : !!config.muted,
    zoom: 1,
    worms: [],
    mask: [],
    shapeName: '',
    shake: 0,
    shakeX: 0,
    shakeY: 0,
    hint: 0,
    boosterMode: null,        // null | 'net' | 'flip' — режим выбора цели
    winTimer: 0,
    rafId: 0,
    lastTs: 0,
    bg: null,
    bgDirty: true,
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

  card.appendChild(overlayTitle);
  card.appendChild(overlayText);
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
      '<span class="worms-left__cap">Осталось</span>' +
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
    counter.setAttribute('aria-label', `Осталось гусениц: ${left}`);
  }

  let overlayAction = 'next';

  overlayButton.addEventListener('click', () => {
    if (overlayAction === 'retry') restartLevel();
    else nextLevel();
  });

  function showOverlay(title, text, buttonLabel, action, danger) {
    overlayTitle.textContent = title;
    overlayText.textContent = text;
    overlayButton.textContent = buttonLabel;
    overlayAction = action;
    overlayButton.classList.toggle('gs-btn--danger', !!danger);
    overlay.classList.add('is-open');
  }

  function hideOverlay() {
    overlay.classList.remove('is-open');
  }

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

  function playSound(name) {
    if (state.muted) return;
    if (name === 'move') {
      tone(620, 0.1, 'triangle', 0.05, 0);
      tone(880, 0.12, 'triangle', 0.04, 0.05);
    } else if (name === 'bump') {
      tone(150, 0.22, 'sawtooth', 0.05, 0);
    } else if (name === 'win') {
      tone(523, 0.16, 'sine', 0.05, 0);
      tone(659, 0.16, 'sine', 0.05, 0.1);
      tone(784, 0.2, 'sine', 0.05, 0.2);
      tone(1046, 0.26, 'sine', 0.05, 0.3);
    } else if (name === 'lose') {
      tone(330, 0.2, 'sine', 0.05, 0);
      tone(247, 0.22, 'sine', 0.05, 0.14);
      tone(165, 0.3, 'sine', 0.05, 0.28);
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
    // при увеличении ползунком рисуем в повышенном разрешении, чтобы не мылилось
    const zoomScale = Math.max(1, Math.min(2, state.zoom || 1));
    const scale = dpr * zoomScale;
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

  function layoutBoard() {
    const cols = Math.max(1, board.cols);
    const rows = Math.max(1, board.rows);
    const pad = Math.max(8, Math.min(view.w, view.h) * 0.05);
    const topPad = Math.max(pad, counterReserve());
    const availW = Math.max(1, view.w - pad * 2);
    const availH = Math.max(1, view.h - topPad - pad);
    const cell = Math.min(availW / cols, availH / rows);
    board.cell = cell;
    board.w = cell * cols;
    board.h = cell * rows;
    board.x = (view.w - board.w) / 2;
    board.y = topPad + (view.h - topPad - pad - board.h) / 2;
    state.bgDirty = true;
  }

  /** Масштаб ползунка: меняем разрешение холста и перерисовываем поле. */
  function applyZoom(value) {
    const next = Number(value);
    const zoom = Number.isFinite(next) && next > 0 ? next : 1;
    if (Math.abs(zoom - state.zoom) < 0.01) return;
    state.zoom = zoom;
    if (measure()) {
      layoutBoard();
      state.bgDirty = true;
    }
    draw();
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

    const cell = board.cell;
    const radius = Math.max(2, cell * 0.16);
    const mask = state.mask;

    // нейтральная подложка под клетками клубка
    for (let y = 0; y < board.rows; y += 1) {
      for (let x = 0; x < board.cols; x += 1) {
        if (!mask[y] || mask[y][x] !== 1) continue;
        const px = board.x + x * cell;
        const py = board.y + y * cell;
        bctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
        roundRect(bctx, px + cell * 0.06, py + cell * 0.06, cell * 0.88, cell * 0.88, radius);
        bctx.fill();
        bctx.strokeStyle = 'rgba(120, 170, 220, 0.08)';
        bctx.lineWidth = 1;
        bctx.stroke();
      }
    }

    state.bgDirty = false;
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
      direction: dir,
      segments,
      count,
      path,
      headArc,
      headStart: headArc,
      exitTravel,
      state: 'idle',        // idle | moving | bump | gone
      bumpT: 0,
      bumpMax: 0,
      bumpOffset: 0,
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
    for (let i = 0; i < worm.count; i += 1) {
      const p = pointAtArc(worm, worm.headArc - i);
      pts.push({
        x: p.x + worm.direction.x * offset,
        y: p.y + worm.direction.y * offset,
      });
    }
    return pts;
  }

  function tracePath(points) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i].x, points[i].y);
  }

  function drawWorm(worm) {
    const cell = board.cell;
    const pts = wormPoints(worm).map((p) => ({
      x: board.x + (p.x + 0.5) * cell,
      y: board.y + (p.y + 0.5) * cell,
    }));
    if (pts.length === 0) return;

    const dir = worm.direction;
    const perp = { x: -dir.y, y: dir.x };
    const moving = worm.state === 'moving';
    const head = pts[0];
    // неон светится на всех уровнях, даже когда клетки мелкие (уровни 16+)
    const bodyGlow = Math.max(cell * (moving ? 0.7 : 0.4), 5);
    const headGlow = Math.max(cell * 0.55, 4);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // тёмный контур: даёт чёткий зазор между соседними змейками на плотной сетке
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(7, 11, 17, 0.95)';
    ctx.lineWidth = cell * 0.8;
    tracePath(pts);
    ctx.stroke();

    // тело
    ctx.globalAlpha = 0.98;
    ctx.strokeStyle = worm.color;
    ctx.lineWidth = cell * 0.66;
    ctx.shadowColor = worm.color;
    ctx.shadowBlur = bodyGlow;
    tracePath(pts);
    ctx.stroke();

    // блик по спине
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = cell * 0.16;
    tracePath(pts);
    ctx.stroke();

    // «сегменты» между колечками
    ctx.fillStyle = 'rgba(8, 12, 18, 0.24)';
    for (let i = 1; i < pts.length - 1; i += 1) {
      ctx.beginPath();
      ctx.arc(pts[i].x, pts[i].y, cell * 0.11, 0, Math.PI * 2);
      ctx.fill();
    }

    // голова с тёмной каймой — хорошо читается даже на сетке 16x16
    ctx.fillStyle = 'rgba(7, 11, 17, 0.95)';
    ctx.beginPath();
    ctx.arc(head.x, head.y, cell * 0.46, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowColor = worm.color;
    ctx.shadowBlur = headGlow;
    ctx.fillStyle = worm.color;
    ctx.beginPath();
    ctx.arc(head.x, head.y, cell * 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // глазки
    const eyeR = Math.max(1.7, cell * 0.13);
    const forward = cell * 0.15;
    const side = cell * 0.17;
    for (let s = -1; s <= 1; s += 2) {
      const ex = head.x + dir.x * forward + perp.x * side * s;
      const ey = head.y + dir.y * forward + perp.y * side * s;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ex, ey, eyeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#111722';
      ctx.beginPath();
      ctx.arc(ex + dir.x * eyeR * 0.35, ey + dir.y * eyeR * 0.35, eyeR * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }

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

    // обязательно снимаем тень после змейки — иначе canvas «тормозит»
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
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

  function draw() {
    if (!view.w || !view.h || !view.scale) return;
    ctx.setTransform(view.scale, 0, 0, view.scale, 0, 0);
    ctx.clearRect(0, 0, view.w, view.h);

    if (state.bgDirty) buildBackground();

    ctx.save();
    if (state.shake > 0) ctx.translate(state.shakeX, state.shakeY);

    if (state.bg) ctx.drawImage(state.bg, 0, 0, view.w, view.h);

    for (let i = 0; i < state.worms.length; i += 1) {
      const worm = state.worms[i];
      if (worm.state === 'gone') continue;
      if (worm.state === 'capturing') drawCapture(worm);
      else drawWorm(worm);
    }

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

  function startMove(worm) {
    worm.state = 'moving';
    worm.hint = false;
    playSound('move');
  }

  function shake() {
    state.shake = SHAKE_TIME;
  }

  function bumpWorm(worm) {
    const occupancy = buildOccupancy();
    const dir = worm.direction;
    const head = worm.segments[0];

    let free = 0;
    let x = head.x + dir.x;
    let y = head.y + dir.y;
    while (inBounds(x, y, board.cols, board.rows) && !occupancy.has(y * board.cols + x) && free < 2) {
      free += 1;
      x += dir.x;
      y += dir.y;
    }

    worm.state = 'bump';
    worm.bumpT = 0;
    worm.bumpMax = Math.min(0.8, Math.max(0.2, free + 0.15));
    worm.bumpOffset = 0;

    shake();
    playSound('bump');
    loseHeart();
  }

  function loseHeart() {
    if (state.phase !== 'play') return;
    state.hearts = Math.max(0, state.hearts - 1);
    emitHearts();
    if (state.hearts === 0) loseLevel();
  }

  /* ---------- Состояния уровня ---------- */

  function winLevel() {
    if (state.phase !== 'play') return;
    state.phase = 'win';
    state.winTimer = WIN_AUTO_DELAY;
    playSound('win');
    const finished = state.level >= TOTAL_LEVELS;
    showOverlay(
      finished ? 'Все клубки распутаны!' : 'Уровень пройден!',
      finished
        ? `Последний клубок «${state.shapeName}» распутан`
        : `Клубок: ${state.shapeName} · уровень ${state.level}`,
      'Следующий уровень',
      'next',
      false
    );
  }

  function loseLevel() {
    state.phase = 'lose';
    playSound('lose');
    showOverlay(
      'Сердца кончились',
      'Гусеницы ещё на поле — попробуй снова',
      'Начать заново',
      'retry',
      true
    );
  }

  function nextLevel() {
    if (state.phase !== 'win') return;
    const next = state.level >= TOTAL_LEVELS ? 1 : state.level + 1;
    hideOverlay();
    loadLevel(next);
    saveProgress(next);
    emit('game:levelchange', { level: next });
  }

  function restartLevel() {
    hideOverlay();
    loadLevel(state.level);
    emit('game:levelchange', { level: state.level });
  }

  function loadLevel(levelNumber) {
    const level = getLevel(levelNumber);
    const mask = Array.isArray(level.gridMask) ? level.gridMask : [];
    board.rows = Math.max(1, mask.length);
    board.cols = Math.max(1, mask[0] ? mask[0].length : 1);

    state.mask = mask;
    state.shapeName = level.shapeName || '';
    state.level = level.levelNumber || clampLevelNumber(levelNumber);
    state.hearts = MAX_HEARTS;
    state.phase = 'play';
    state.winTimer = 0;
    state.shake = 0;
    state.shakeX = 0;
    state.shakeY = 0;
    state.hint = 0;
    state.boosterMode = null;
    state.worms = (level.worms || []).map(buildRuntimeWorm);

    layoutBoard();
    hideOverlay();
    updateCounter();
    emitHearts();
  }

  /** Может ли гусеница прямо сейчас уползти без столкновений. */
  function canWormEscape(worm) {
    if (!worm || worm.state !== 'idle' || worm.segments.length === 0) return false;
    const occupancy = buildOccupancy();
    for (let s = 0; s < worm.segments.length; s += 1) {
      occupancy.delete(worm.segments[s].y * board.cols + worm.segments[s].x);
    }
    return canMove(worm, occupancy);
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
    for (let i = 0; i < state.worms.length; i += 1) {
      if (canWormEscape(state.worms[i])) {
        pick = state.worms[i];
        break;
      }
    }

    if (!pick) {
      emit('game:boosterused', { type: 'hint', ok: false, reason: 'blocked' });
      return false;
    }

    clearHintMarks();
    pick.hint = true;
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

  /** «Сачок»: гусеница лопается пузырьками и убирается с поля. */
  function captureWorm(worm) {
    if (!worm || worm.state !== 'idle') return false;
    worm.hint = false;
    worm.state = 'capturing';
    worm.captureT = 0;
    playSound('capture');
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
      segments: worm.segments,
      direction: dir,
    });

    const index = state.worms.indexOf(worm);
    if (index >= 0) state.worms[index] = rebuilt;
    else state.worms.push(rebuilt);

    playSound('flip');
    finishBoosterMode();
    emit('game:boosterused', { type: 'flip', ok: true });
    return true;
  }

  /* ---------- Обновление состояния ---------- */

  function update(dt) {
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

    let alive = 0;
    for (let i = 0; i < state.worms.length; i += 1) {
      const worm = state.worms[i];
      if (worm.state === 'moving') {
        worm.headArc += WORM_SPEED * dt;
        if (worm.headArc - worm.headStart >= worm.exitTravel) {
          worm.state = 'gone';
        } else {
          alive += 1;
        }
      } else if (worm.state === 'bump') {
        worm.bumpT += dt;
        const p = Math.min(1, worm.bumpT / BUMP_TIME);
        worm.bumpOffset = worm.bumpMax * Math.sin(Math.PI * p);
        if (p >= 1) {
          worm.state = 'idle';
          worm.bumpT = 0;
          worm.bumpOffset = 0;
        }
        alive += 1;
      } else if (worm.state === 'capturing') {
        worm.captureT = (worm.captureT || 0) + dt;
        if (worm.captureT >= CAPTURE_TIME) {
          worm.state = 'gone';
        } else {
          alive += 1;
        }
      } else if (worm.state === 'idle') {
        alive += 1;
      }
    }

    if (state.phase === 'play') {
      if (state.worms.length > 0 && alive === 0) winLevel();
    } else if (state.phase === 'win' && state.winTimer > 0) {
      state.winTimer -= dt;
      if (state.winTimer <= 0) nextLevel();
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
      if (state.boosterMode === 'net') captureWorm(worm);
      else flipWorm(worm);
      draw();
      return;
    }

    if (!worm) return;

    const occupancy = buildOccupancy();
    occupancy.delete(worm.segments[0].y * board.cols + worm.segments[0].x);
    for (let s = 1; s < worm.segments.length; s += 1) {
      occupancy.delete(worm.segments[s].y * board.cols + worm.segments[s].x);
    }

    if (canMove(worm, occupancy)) startMove(worm);
    else bumpWorm(worm);
  }

  function onPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (typeof event.preventDefault === 'function') event.preventDefault();
    handleTap(event.clientX, event.clientY);
  }

  if (window.PointerEvent) {
    canvas.addEventListener('pointerdown', onPointerDown, { passive: false });
  } else {
    canvas.addEventListener(
      'touchstart',
      (event) => {
        const touch = event.changedTouches && event.changedTouches[0];
        if (touch) handleTap(touch.clientX, touch.clientY);
      },
      { passive: true }
    );
    canvas.addEventListener('mousedown', (event) => handleTap(event.clientX, event.clientY));
  }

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

  const listeners = [
    ['game:restart', onRestart],
    ['game:pause', onPauseEvent],
    ['game:sound', onSoundEvent],
    ['game:zoomchange', onZoomEvent],
    ['game:booster', onBoosterEvent],
    ['game:boostermode', onBoosterModeEvent],
    ['game:firstinput', onFirstInput],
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
    setLevel(levelNumber) {
      loadLevel(levelNumber);
      draw();
    },
    restart() {
      restartLevel();
      draw();
    },
    resize() {
      if (measure()) {
        layoutBoard();
        state.bgDirty = true;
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
      if (window.PointerEvent) {
        canvas.removeEventListener('pointerdown', onPointerDown);
      }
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

export default { createGame };





