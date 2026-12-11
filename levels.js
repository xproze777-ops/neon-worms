/**
 * js/levels.js — 20 уровней-клубков из змеек (двухэтапная генерация).
 *
 * Генерация идёт в два этапа.
 *
 * ЭТАП 1 — «Плотная нарезка поля».
 *   Сетка NxN (ур.1 — 5x5 ... ур.20 — 15x15) режется на длинные извилистые пути
 *   по 3–16 клеток. Начинаем с центра: самые «центральные» клетки разбираются
 *   первыми, поэтому в середине поля не бывает пустой дыры — там всегда
 *   переплетение змеек. Заполняется 88–93% площади. Мелкие островки из 1–2
 *   свободных клеток приклеиваются к концам соседних змеек.
 *   На этом этапе у каждого пути ещё НЕ известно, где голова, а где хвост.
 *
 * ЭТАП 2 — «Обратная разборка (метод луковицы)».
 *   У каждого пути два конца: start (path[0]) и end (path[последний]).
 *   Крутим цикл:
 *   1) ищем пути, у которых хотя бы один конец смотрит в ПУСТОЙ луч клеток до
 *      края поля (учитываются только ещё не разобранные пути);
 *   2) приоритет — концам, направленным ВНУТРЬ поля, с длинным чистым лучом;
 *   3) выбранный конец назначаем головой (при необходимости разворачиваем
 *      массив координат), змейку сохраняем и стираем её клетки с виртуальной
 *      сетки — освобождая проход следующим;
 *   4) повторяем, пока все пути не разобраны.
 *   Порядок разборки = порядок, в котором змейки уползают: первая разобранная
 *   может уползти сразу, остальные на старте смотрят головами в тупик.
 *
 * Если разборка зашла в тупик (так бывает только у непроходимой нарезки),
 * генерация повторяется с seed + 1.
 */

/* ---------- Общее ---------- */

export const TOTAL_LEVELS = 20;

/* ---------- Палитра змеек ---------- */

export const WORM_COLORS = [
  '#00e5ff',
  '#2ee59d',
  '#ff9f1c',
  '#ff4d8d',
  '#a855f7',
  '#facc15',
  '#38bdf8',
  '#fb7185',
  '#4ade80',
  '#f472b6',
  '#c084fc',
  '#fde047',
];

/* ---------- Настройки генератора ---------- */

const MIN_WORM_LENGTH = 3;        // короче змеек не бывает
const FILL_MIN = 0.88;            // нижняя граница плотности нарезки
const FILL_MAX = 0.93;            // верхняя граница плотности нарезки
const FILL_CAP = 0.95;            // выше этого поле не забиваем
const MAX_LAYOUT_ATTEMPTS = 24;   // попыток нарезки поля на один уровень
const MAX_PEEL_TRIES = 4;         // попыток разборки одной нарезки
const MAX_START_EXITS = 5;        // больше стольких «сразу уползающих» не берём
const GOOD_ENOUGH_SCORE = 90;     // такой уровень считаем достаточно хорошим

/** 4 направления движения: вправо, вниз, влево, вверх. */
const DIRECTIONS = [
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 0, y: -1 },
];

/* ---------- Настройки всех 20 уровней: имя, размер сетки, длина змеек ---------- */

/**
 * Размер сетки растёт от 5x5 до 15x15, а змейки — от коротких к длинным
 * извилистым (до 16 клеток). Количество змеек получается само: столько,
 * сколько влезает в плотную нарезку поля.
 */
const LEVEL_CONFIG = [
  { name: 'Разминка', size: 5, minLen: 3, maxLen: 5 },
  { name: 'Узелок', size: 6, minLen: 3, maxLen: 6 },
  { name: 'Косичка', size: 7, minLen: 4, maxLen: 7 },
  { name: 'Петля', size: 8, minLen: 4, maxLen: 8 },
  { name: 'Плетёнка', size: 9, minLen: 5, maxLen: 9 },
  { name: 'Восьмёрка', size: 10, minLen: 5, maxLen: 10 },
  { name: 'Лабиринт', size: 10, minLen: 6, maxLen: 11 },
  { name: 'Тройной узел', size: 11, minLen: 6, maxLen: 11 },
  { name: 'Спираль', size: 11, minLen: 6, maxLen: 12 },
  { name: 'Переплетение', size: 12, minLen: 7, maxLen: 12 },
  { name: 'Морской узел', size: 12, minLen: 7, maxLen: 13 },
  { name: 'Плотный клубок', size: 13, minLen: 7, maxLen: 13 },
  { name: 'Гордиев узел', size: 13, minLen: 8, maxLen: 14 },
  { name: 'Змеиное гнездо', size: 14, minLen: 8, maxLen: 14 },
  { name: 'Тесный узел', size: 14, minLen: 8, maxLen: 15 },
  { name: 'Двойная петля', size: 15, minLen: 9, maxLen: 15 },
  { name: 'Хитрый клубок', size: 15, minLen: 9, maxLen: 16 },
  { name: 'Плотный узел', size: 15, minLen: 9, maxLen: 16 },
  { name: 'Змеиная сеть', size: 15, minLen: 10, maxLen: 16 },
  { name: 'Финальный клубок', size: 15, minLen: 10, maxLen: 16 },
];

/** Количество уровней. */
export const SHAPE_COUNT = LEVEL_CONFIG.length;

/** Таблица конфигураций уровней (совместимость со старым API). */
export const LEVELS = LEVEL_CONFIG;

/** Прикидка числа змеек на уровне (для таблицы уровней, игра её не использует). */
function estimateWorms(config) {
  const cells = config.size * config.size * 0.9;
  const average = (config.minLen + config.maxLen) / 2;
  return Math.max(3, Math.round(cells / average));
}

/** Краткая таблица уровней: номер, имя, количество змеек и размер сетки. */
export const LEVEL_SHAPES = LEVEL_CONFIG.map((config, index) => ({
  level: index + 1,
  name: config.name,
  worms: estimateWorms(config),
  size: config.size,
}));

/** Название уровня по номеру (1 — «Разминка», ... 20 — «Финальный клубок»). */
export function getShapeName(levelNumber) {
  const level = Math.min(clampLevel(levelNumber), TOTAL_LEVELS);
  return LEVEL_CONFIG[level - 1].name;
}

/** Приводит номер уровня к корректному целому >= 1. */
function clampLevel(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

/* ---------- Вспомогательные функции ---------- */

/** Seed генератора: детерминированно зависит от уровня и номера попытки. */
function makeSeed(level, attempt) {
  let h = Math.imul(level + 1, 0x9e3779b1);
  h = Math.imul(h ^ (attempt + 17), 0x85ebca6b);
  h = Math.imul(h ^ (attempt + 131), 0xc2b2ae35);
  h ^= h >>> 15;
  return h >>> 0;
}

/** Двумерная сетка, заполненная значением fill. */
function createGrid(rows, cols, fill) {
  const grid = [];
  for (let y = 0; y < rows; y += 1) {
    const line = [];
    for (let x = 0; x < cols; x += 1) {
      line.push(fill);
    }
    grid.push(line);
  }
  return grid;
}

/**
 * Детерминированный генератор псевдослучайных чисел (mulberry32).
 * Один и тот же seed всегда даёт одну и ту же последовательность.
 */
function createRandom(seed) {
  let state = seed >>> 0;
  return function random() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Клетка находится внутри сетки. */
function inBounds(x, y, cols, rows) {
  return x >= 0 && y >= 0 && x < cols && y < rows;
}

/** Ограничивает число отрезком 0..1. */
function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

/** Сколько свободных соседей у клетки — нужно, чтобы не оставлять дырок. */
function countFreeNeighbours(free, x, y, cols, rows) {
  let count = 0;
  for (let d = 0; d < DIRECTIONS.length; d += 1) {
    const nx = x + DIRECTIONS[d].x;
    const ny = y + DIRECTIONS[d].y;
    if (!inBounds(nx, ny, cols, rows)) continue;
    if (free[ny][nx]) count += 1;
  }
  return count;
}

/* ---------- ЭТАП 1: плотная нарезка поля ---------- */

/**
 * Выращивает один извилистый путь от клетки seed, не длиннее limit.
 * Клетки пути сразу занимаются на сетке (free = false). Если путь получился
 * короче MIN_WORM_LENGTH, он откатывается назад и поле остаётся свободным.
 * @returns {null|Array<{ x: number, y: number }>}
 */
function growPath(free, rows, cols, seed, limit, random) {
  const path = [{ x: seed.x, y: seed.y }];
  free[seed.y][seed.x] = false;
  let current = seed;

  while (path.length < limit) {
    const options = [];
    for (let d = 0; d < DIRECTIONS.length; d += 1) {
      const nx = current.x + DIRECTIONS[d].x;
      const ny = current.y + DIRECTIONS[d].y;
      if (!inBounds(nx, ny, cols, rows)) continue;
      if (!free[ny][nx]) continue;
      options.push({ x: nx, y: ny, freedom: countFreeNeighbours(free, nx, ny, cols, rows) });
    }
    if (options.length === 0) break;

    let pick = options[0];
    if (random() < 0.22) {
      pick = options[Math.floor(random() * options.length)];
    } else {
      // сначала самые «тесные» клетки: так не остаётся изолированных дырок
      let bestScore = Infinity;
      for (let i = 0; i < options.length; i += 1) {
        const score = options[i].freedom + random() * 0.85;
        if (score < bestScore) {
          bestScore = score;
          pick = options[i];
        }
      }
    }

    path.push({ x: pick.x, y: pick.y });
    free[pick.y][pick.x] = false;
    current = pick;
  }

  if (path.length >= MIN_WORM_LENGTH) return path;

  // огрызок — возвращаем клетки полю
  for (let i = 0; i < path.length; i += 1) free[path[i].y][path[i].x] = true;
  return null;
}

/** Ищет змейку, к концу которой можно приклеить свободную клетку. */
function findAttachTarget(paths, spot, random) {
  let best = null;
  for (let i = 0; i < paths.length; i += 1) {
    const path = paths[i];
    if (path.length === 0) continue;

    const first = path[0];
    if (Math.abs(first.x - spot.x) + Math.abs(first.y - spot.y) === 1) {
      const score = random();
      if (!best || score > best.score) best = { index: i, atStart: true, score };
    }

    const last = path[path.length - 1];
    if (Math.abs(last.x - spot.x) + Math.abs(last.y - spot.y) === 1) {
      const score = random();
      if (!best || score > best.score) best = { index: i, atStart: false, score };
    }
  }
  return best;
}

/**
 * Приклеивает мелкие островки (1–2 свободные клетки) к концам соседних змеек,
 * чтобы внутри поля не оставалось мелких дырок. Большие свободные области
 * не трогаем — они остаются «проходами» к краю поля.
 */
function attachLeftovers(paths, free, rows, cols, random) {
  const visited = createGrid(rows, cols, false);
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      if (!free[y][x] || visited[y][x]) continue;

      const region = [];
      const stack = [{ x, y }];
      visited[y][x] = true;
      while (stack.length > 0 && region.length <= 2) {
        const cell = stack.pop();
        region.push(cell);
        for (let d = 0; d < DIRECTIONS.length; d += 1) {
          const nx = cell.x + DIRECTIONS[d].x;
          const ny = cell.y + DIRECTIONS[d].y;
          if (!inBounds(nx, ny, cols, rows)) continue;
          if (!free[ny][nx] || visited[ny][nx]) continue;
          visited[ny][nx] = true;
          stack.push({ x: nx, y: ny });
        }
      }
      if (region.length > 2) continue;   // большая свободная область — оставляем как есть

      for (let k = 0; k < region.length; k += 1) {
        const spot = region[k];
        if (!free[spot.y][spot.x]) continue;
        const target = findAttachTarget(paths, spot, random);
        if (!target) continue;
        const path = paths[target.index];
        if (target.atStart) path.unshift({ x: spot.x, y: spot.y });
        else path.push({ x: spot.x, y: spot.y });
        free[spot.y][spot.x] = false;
      }
    }
  }
}

/**
 * ЭТАП 1 целиком: режет всё поле на длинные извилистые пути.
 * Семена перебираются от центра к краям, поэтому середина поля заполняется
 * первой и пустой не остаётся.
 * @returns {{ rows: number, cols: number, paths: Array, free: boolean[][], cells: number }}
 */
function sliceField(config, random) {
  const rows = config.size;
  const cols = config.size;
  const total = rows * cols;
  const free = createGrid(rows, cols, true);

  const fill = FILL_MIN + random() * (FILL_MAX - FILL_MIN);
  const cap = Math.floor(total * FILL_CAP);
  const targetCells = Math.max(MIN_WORM_LENGTH * 3, Math.min(cap, Math.floor(total * fill)));

  // порядок семян: сначала центр поля, потом всё дальше к краям (со случайностью)
  const centerX = (cols - 1) / 2;
  const centerY = (rows - 1) / 2;
  const seeds = [];
  let central = null;
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const distance = Math.abs(x - centerX) + Math.abs(y - centerY);
      const seed = { x, y, distance, key: distance + random() * 2.6 };
      seeds.push(seed);
      if (!central || distance < central.distance) central = seed;
    }
  }
  seeds.sort((a, b) => a.key - b.key);

  // самая центральная клетка идёт первой: первый путь всегда начинается в центре
  if (central) {
    const index = seeds.indexOf(central);
    if (index > 0) {
      seeds.splice(index, 1);
      seeds.unshift(central);
    }
  }

  const paths = [];
  let filled = 0;
  for (let s = 0; s < seeds.length && filled < targetCells; s += 1) {
    const seed = seeds[s];
    if (!free[seed.y][seed.x]) continue;

    const budget = Math.min(targetCells, cap) - filled;
    if (budget < MIN_WORM_LENGTH) break;

    const wanted = config.minLen + Math.floor(random() * (config.maxLen - config.minLen + 1));
    const limit = Math.max(MIN_WORM_LENGTH, Math.min(config.maxLen, wanted, budget));
    const path = growPath(free, rows, cols, seed, limit, random);
    if (!path) continue;

    paths.push(path);
    filled += path.length;
  }

  attachLeftovers(paths, free, rows, cols, random);

  let cells = 0;
  for (let i = 0; i < paths.length; i += 1) cells += paths[i].length;
  return { rows, cols, paths, free, cells };
}

/* ---------- ЭТАП 2: обратная разборка (метод луковицы) ---------- */

/**
 * Сканирует коридор от головы в направлении dir.
 * Мешают только ЧУЖИЕ змейки, которые ещё лежат на поле (своё тело не мешает —
 * ровно так же считает и игра в canWormEscape).
 * @returns {null|{ length: number, opened: number }}
 *   null — путь перекрыт; length — сколько клеток до края;
 *   opened — сколько из них освободилось после ухода уже разобранных змеек.
 */
function scanRay(owner, peeledFlag, head, dir, selfIndex, cols, rows) {
  let x = head.x + dir.x;
  let y = head.y + dir.y;
  let length = 0;
  let opened = 0;
  while (inBounds(x, y, cols, rows)) {
    const other = owner[y][x];
    if (other >= 0 && other !== selfIndex) {
      if (!peeledFlag[other]) return null;   // чужая змейка ещё на поле — прохода нет
      opened += 1;
    }
    length += 1;
    x += dir.x;
    y += dir.y;
  }
  return { length, opened };
}

/**
 * ЭТАП 2: разбирает нарезку по одной змейке — снимает «кожуру луковицы».
 * На каждом шаге ищет конец пути, который смотрит в чистый коридор до края поля.
 * Приоритет — коридору, который открылся только что: на старте такая голова
 * смотрит в тупик, и сразу уползти смогут лишь первые одна-две змейки.
 * @returns {null|{ worms: Array<{ segments: Array<{ x: number, y: number }>,
 *                                direction: { x: number, y: number } }>,
 *                  startExits: number }}
 */
function peelField(field, random) {
  const { rows, cols, paths } = field;
  const total = paths.length;
  if (total === 0) return null;

  const owner = createGrid(rows, cols, -1);
  for (let i = 0; i < total; i += 1) {
    const path = paths[i];
    for (let s = 0; s < path.length; s += 1) owner[path[s].y][path[s].x] = i;
  }

  const peeledFlag = new Array(total).fill(false);
  const worms = [];
  let startExits = 0;

  for (let step = 0; step < total; step += 1) {
    const options = [];
    for (let i = 0; i < total; i += 1) {
      if (peeledFlag[i]) continue;
      const path = paths[i];
      const ends = [{ cell: path[0], atStart: true }, { cell: path[path.length - 1], atStart: false }];
      for (let e = 0; e < ends.length; e += 1) {
        for (let d = 0; d < DIRECTIONS.length; d += 1) {
          const dir = DIRECTIONS[d];
          const ray = scanRay(owner, peeledFlag, ends[e].cell, dir, i, cols, rows);
          if (!ray) continue;
          options.push({
            index: i,
            atStart: ends[e].atStart,
            dir,
            length: ray.length,
            opened: ray.opened,
          });
        }
      }
    }
    if (options.length === 0) return null;   // тупик — нарезка не разбирается

    let best = null;
    for (let k = 0; k < options.length; k += 1) {
      const option = options[k];
      // коридор, открывшийся после ухода соседей, всегда важнее «свободного» на старте
      const score = option.opened > 0
        ? 100 + option.opened * 0.5 + random()
        : option.length * 0.4 + random() * 2;
      if (!best || score > best.score) best = { option, score };
    }

    const pick = best.option;
    if (pick.opened === 0) startExits += 1;

    const path = paths[pick.index];
    const segments = pick.atStart
      ? path.slice()
      : path.slice().reverse();

    worms.push({
      segments: segments.map((cell) => ({ x: cell.x, y: cell.y })),
      direction: { x: pick.dir.x, y: pick.dir.y },
    });
    peeledFlag[pick.index] = true;
  }

  return { worms, startExits };
}

/**
 * ЭТАП 1 + ЭТАП 2 вместе: режет поле и разбирает его по одной змейке.
 * @returns {null|{ rows: number, cols: number, worms: Array, gridMask: number[][],
 *                  cells: number, startExits: number }}
 */
function packKnot(config, random) {
  const field = sliceField(config, random);
  if (!field || field.paths.length < 2) return null;

  const peeled = peelField(field, random);
  if (!peeled) return null;
  if (peeled.startExits < 1 || peeled.startExits > MAX_START_EXITS) return null;
  if (peeled.worms.length !== field.paths.length) return null;

  const rows = field.rows;
  const cols = field.cols;
  const gridMask = createGrid(rows, cols, 0);
  let cells = 0;
  for (let i = 0; i < peeled.worms.length; i += 1) {
    const segments = peeled.worms[i].segments;
    for (let s = 0; s < segments.length; s += 1) {
      gridMask[segments[s].y][segments[s].x] = 1;
      cells += 1;
    }
  }

  return { rows, cols, worms: peeled.worms, gridMask, cells, startExits: peeled.startExits };
}

/** Статистика готового уровня: плотность клубка и число свободных выходов. */
function analyzeLevel(level, cells) {
  const rows = level.gridMask.length;
  const cols = rows > 0 ? level.gridMask[0].length : 0;
  const owner = createGrid(rows, cols, -1);

  for (let i = 0; i < level.worms.length; i += 1) {
    const segments = level.worms[i].segments;
    for (let s = 0; s < segments.length; s += 1) {
      owner[segments[s].y][segments[s].x] = i;
    }
  }

  // «свободный выход» — змейка, у которой прямо сейчас чист путь до края поля.
  // Своё тело не мешает (так же считает и игра), мешают только чужие змейки.
  const peeledFlag = new Array(level.worms.length).fill(false);
  let exits = 0;
  for (let i = 0; i < level.worms.length; i += 1) {
    const worm = level.worms[i];
    const head = worm.segments[0];
    if (!head || !worm.direction) continue;
    if (scanRay(owner, peeledFlag, head, worm.direction, i, cols, rows)) exits += 1;
  }

  const total = rows * cols;
  return {
    coverage: total > 0 ? cells / total : 0,
    exits,
    avgLength: level.worms.length > 0 ? cells / level.worms.length : 0,
  };
}

/**
 * Оценка качества уровня: плотность клубка, число свободных выходов на старте
 * и средняя длина змейки. Идеал — 1–3 змейки, которые могут уползти сразу.
 */
function scoreLevel(stats) {
  const densityScore = clamp01((stats.coverage - FILL_MIN) / (FILL_CAP - FILL_MIN));

  let exitScore;
  if (stats.exits >= 1 && stats.exits <= 3) exitScore = 1;
  else if (stats.exits < 1) exitScore = 0;
  else exitScore = clamp01(1 - (stats.exits - 3) * 0.15);

  const lengthScore = clamp01(stats.avgLength / 8);
  return densityScore * 45 + exitScore * 35 + lengthScore * 20;
}

/* ---------- Публичное API ---------- */

/** Готовые уровни кешируются: генерация уровня считается один раз за сессию. */
const levelCache = new Map();

/**
 * Красит змеек так, чтобы соседние по полю не сливались: каждой выбирается
 * цвет, которого нет у касающихся её змеек. На плотной сетке это важно.
 */
function assignColors(worms, cols, rows) {
  const owner = createGrid(rows, cols, -1);
  for (let i = 0; i < worms.length; i += 1) {
    const segments = worms[i].segments;
    for (let s = 0; s < segments.length; s += 1) {
      owner[segments[s].y][segments[s].x] = i;
    }
  }

  const colors = new Array(worms.length);
  for (let i = 0; i < worms.length; i += 1) {
    colors[i] = WORM_COLORS[(i * 5) % WORM_COLORS.length];
  }

  // два прохода: сначала красим, потом разводим совпавшие цвета соседей
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = 0; i < worms.length; i += 1) {
      const banned = new Set();
      const segments = worms[i].segments;
      for (let s = 0; s < segments.length; s += 1) {
        for (let d = 0; d < DIRECTIONS.length; d += 1) {
          const nx = segments[s].x + DIRECTIONS[d].x;
          const ny = segments[s].y + DIRECTIONS[d].y;
          if (!inBounds(nx, ny, cols, rows)) continue;
          const other = owner[ny][nx];
          if (other >= 0 && other !== i) banned.add(colors[other]);
        }
      }
      for (let k = 0; k < WORM_COLORS.length; k += 1) {
        const candidate = WORM_COLORS[(i * 5 + k) % WORM_COLORS.length];
        if (!banned.has(candidate)) {
          colors[i] = candidate;
          break;
        }
      }
    }
  }

  return colors;
}

/** Превращает результат укладки в объект уровня, с которым работает игра. */
function toLevel(levelNumber, shapeName, packed) {
  const colors = assignColors(packed.worms, packed.cols, packed.rows);
  const worms = packed.worms.map((worm, index) => ({
    id: index + 1,
    color: colors[index],
    segments: worm.segments.map((seg) => ({ x: seg.x, y: seg.y })),
    direction: { x: worm.direction.x, y: worm.direction.y },
    // 0 — уползает первой (порядок разборки); segments[0] — голова
    order: index,
  }));

  return {
    levelNumber,
    shapeName,
    gridMask: packed.gridMask,
    worms,
  };
}

/**
 * Страховка: самый простой уровень, если плотная укладка совсем не удалась.
 * Полоски-змейки стоят в верхних клетках головами наружу (голова у самого края),
 * поэтому такой уровень проходится всегда. Используется крайне редко.
 */
function buildFallbackLevel(index, config) {
  const rows = config.size;
  const cols = config.size;
  const worms = [];
  const limit = Math.max(3, Math.min(6, Math.floor((cols + 1) / 2)));

  for (let x = 0; x < cols && worms.length < limit; x += 2) {
    const length = Math.min(3, rows);
    const segments = [];
    for (let s = 0; s < length; s += 1) segments.push({ x, y: s });
    worms.push({ segments, direction: { x: 0, y: -1 } });
  }

  const gridMask = createGrid(rows, cols, 0);
  let cells = 0;
  for (let i = 0; i < worms.length; i += 1) {
    const segments = worms[i].segments;
    for (let s = 0; s < segments.length; s += 1) {
      gridMask[segments[s].y][segments[s].x] = 1;
      cells += 1;
    }
  }

  return toLevel(index, config.name, { rows, cols, worms, gridMask, cells });
}

/**
 * Возвращает готовый уровень по номеру: плотный клубок из змеек.
 * Пробует несколько детерминированных нарезок (seed + 1 на попытку), каждую
 * разбирает «методом луковицы», проверяет через isSolvable() и оставляет
 * самый плотный и самый запертый вариант.
 * @param {number} levelNumber номер уровня (1..20)
 * @returns {{ levelNumber: number, shapeName: string, gridMask: number[][],
 *            worms: Array<{ id: number, color: string,
 *                           segments: Array<{ x: number, y: number }>,
 *                           direction: { x: number, y: number }, order: number }> }}
 */
export function generateLevel(levelNumber) {
  const index = Math.min(clampLevel(levelNumber), TOTAL_LEVELS);
  const cached = levelCache.get(index);
  if (cached) return cached;

  const config = LEVEL_CONFIG[index - 1];
  let best = null;

  for (let attempt = 0; attempt < MAX_LAYOUT_ATTEMPTS; attempt += 1) {
    for (let peelTry = 0; peelTry < MAX_PEEL_TRIES; peelTry += 1) {
      const random = createRandom(makeSeed(index, attempt * MAX_PEEL_TRIES + peelTry));
      const packed = packKnot(config, random);
      if (!packed) continue;

      const level = toLevel(index, config.name, packed);
      // страховка: уровень обязан быть проходимым
      if (!isSolvable(level)) continue;

      const stats = analyzeLevel(level, packed.cells);
      if (stats.exits < 1) continue;   // некуда ходить — такой уровень не берём

      const score = scoreLevel(stats);
      if (!best || score > best.score) best = { level, score };
      break;                           // нарезка разобралась — этот seed больше не нужен
    }

    if (best && best.score >= GOOD_ENOUGH_SCORE) break;
  }

  const level = best ? best.level : buildFallbackLevel(index, config);
  levelCache.set(index, level);
  return level;
}

/**
 * Возвращает готовый уровень: { levelNumber, shapeName, gridMask, worms }.
 * Псевдоним generateLevel для игрового кода.
 */
export function getLevel(levelNumber) {
  return generateLevel(levelNumber);
}

/**
 * Проверка проходимости: убираем змеек в порядке order и смотрим,
 * что у каждой в момент удаления свободен путь до края поля.
 * Мешают только чужие змейки (своё тело — нет), как и в самой игре.
 */
export function isSolvable(level) {
  if (!level || !Array.isArray(level.worms) || !Array.isArray(level.gridMask)) return false;

  const rows = level.gridMask.length;
  const cols = rows > 0 ? level.gridMask[0].length : 0;
  const owner = createGrid(rows, cols, -1);

  for (let i = 0; i < level.worms.length; i += 1) {
    const segments = level.worms[i].segments || [];
    for (let s = 0; s < segments.length; s += 1) {
      const seg = segments[s];
      if (!inBounds(seg.x, seg.y, cols, rows)) return false;
      if (owner[seg.y][seg.x] >= 0) return false;   // две змейки в одной клетке
      owner[seg.y][seg.x] = i;
    }
  }

  const queue = level.worms.slice().sort((a, b) => {
    const orderA = typeof a.order === 'number' ? a.order : 0;
    const orderB = typeof b.order === 'number' ? b.order : 0;
    return orderA - orderB;
  });

  const removed = new Array(level.worms.length).fill(false);
  for (let i = 0; i < queue.length; i += 1) {
    const worm = queue[i];
    const segments = worm.segments || [];
    if (segments.length === 0 || !worm.direction) return false;
    const index = level.worms.indexOf(worm);
    if (!scanRay(owner, removed, segments[0], worm.direction, index, cols, rows)) return false;
    removed[index] = true;
  }

  return true;
}

export default {
  TOTAL_LEVELS,
  generateLevel,
  getLevel,
  isSolvable,
  getShapeName,
  WORM_COLORS,
  SHAPE_COUNT,
  LEVEL_SHAPES,
  LEVELS,
};


