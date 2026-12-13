/**
 * js/levels.js — 100 уровней-клубков из змеек (двухэтапная генерация)
 * и бесконечный режим после 100-го уровня.
 *
 * Генерация идёт в два этапа.
 *
 * ЭТАП 1 — «Плотная нарезка поля».
 *   Сетка NxN растёт по формуле от номера уровня: ур.1 — 5x5, ур.10 — 9x9,
 *   ур.50 — 26x26, ур.99–100 — 46x46 (см. gridSizeFor). У боссов поле равно
 *   размеру сетки, а спавн идёт внутри силуэта. Режется на извилистые пути
 *   по 3–10 клеток. Начинаем с центра: самые «центральные» клетки разбираются
 *   первыми, поэтому в середине поля не бывает пустой дыры — там всегда
 *   переплетение змеек. Заполняется 88–95% площади. Мелкие островки из 1–2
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
 *
 * «ПАРНЫЕ ЗМЕЙКИ» (с 6-го уровня).
 *   Две змейки получают одинаковый pairId и связываются неоновой нитью за хвосты.
 *   В пару попадают только соседние по порядку разборки змейки (order и order + 1),
 *   у которых прямые выходы не перекрывают друг друга — значит, в момент своей
 *   очереди обе гарантированно смогут уползти одновременно (уровень проходим).
 *
 * «ЛЕДЯНЫЕ ЗМЕЙКИ» (с 5-го уровня).
 *   Часть змеек помечается frozen: true — они скованы льдом и не уползают, пока
 *   лёд не расколется. Лёд раскалывает соседка (касается по горизонтали или
 *   вертикали), которая уползает РАНЬШЕ (neighbor.order < worm.order). Такой сосед
 *   есть всегда, поэтому уровень остаётся проходимым на 100%. Парные змейки
 *   не морозим: у них общий ход и общая неудача.
 *
 * «СПЯЩИЕ ЗМЕЙКИ» (с 10-го уровня).
 *   Часть змеек помечается sleepMoves = K (счётчик «Zzz»): они не уползают, пока
 *   счётчик не дойдёт до 0. Будить спящую могут ТОЛЬКО змейки её цвета (color):
 *   уход змейки того же цвета (или её поимка сачком) уменьшает счётчик на 1,
 *   а змейки других цветов сон вообще не трогают.
 *   Поэтому счётчик не может быть больше числа одноцветных змеек, уходящих с
 *   поля РАНЬШЕ неё (earlierSameColorCount). Сон получают только змейки с
 *   earlierSameColorCount >= 2, а sleepMoves = min(earlierSameColorCount,
 *   sleepMovesCapFor(уровень)): 2 до 20-го, 3 с 20-го и 4 с 50-го уровня.
 *   Тогда к моменту, когда эту змейку нужно выпускать,
 *   в игре гарантированно хватит одноцветных змеек для её пробуждения.
 *   Спят только одиночные (без pairId) и не ледяные змейки.
 *   Чтобы одноцветные змейки вообще были, на уровнях 10–20 (змеек мало)
 *   палитра сужена до 6 цветов — см. paletteFor(). А чтобы у спящих оставался
 *   запас одноцветных змеек (штраф за ошибку игрока возвращает +1 к счётчику),
 *   самый частый цвет добивается до нужного числа — см. boostSleepColor().
 *
 * «КЛЮЧ И ЗАМОК» (с 15-го уровня).
 *   На уровнях 15–22 создаётся 1 пара, на 23–30 — 2, с 31-го — 2–3 пары,
 *   с 50-го — 4 пары (четыре цвета: золотая #ffd700, малиновая #ff4dff,
 *   мятная #66ffcc и оранжевая #ff8a3d). Одна змейка получает keyId (ключ),
 *   другая — lockId (замок) с тем же номером и цветом lockColor.
 *   Ключ и замок выбираются только среди обычных свободных змеек (без pairId,
 *   frozen и sleepMoves), а сон и лёд после этого их уже не берут — механики
 *   не наслаиваются на одну змейку.
 *   КРИТИЧЕСКИ ВАЖНО: ключ обязан уходить СТРОГО раньше замка
 *   (keyWorm.order < lockWorm.order), поэтому к моменту, когда запертую змейку
 *   нужно выпускать, её ключ уже уполз и замок открыт. Уровень проходим на 100%.
 *
 * «БОСС-УРОВНИ» (каждый 10-й: 10, 20, ... 100).
 *   Уровень получает флаг isBoss: true и маску силуэта allowedMask. Силуэты
 *   красиво чередуются: Сердце, Бабочка, Корона, Пятиконечная звезда, Алмаз,
 *   Четырёхлистный клевер, Щит, Песочные часы, Кошачья голова, Финальный кубок.
 *   Спавн змеек идёт только внутри маски, клетки вне силуэта заблокированы.
 *   При этом лучи выезда в обратной разборке проверяются только на столкновение
 *   с другими змейками — пустые клетки вне силуэта не мешают змейке уползти
 *   за экран, поэтому босс всегда разбирается. Готовый уровень отдаёт игрушке
 *   ещё и silhouette (1 — клетка силуэта), чтобы js/game.js подсветил форму.
 *
 * «БЕСКОНЕЧНЫЙ РЕЖИМ» (после 100-го уровня).
 *   Уровни 101, 102, ... генерируются по номеру уровня на максимальной сетке
 *   46x46 со всеми механиками. Каждый 10-й бесконечный уровень снова босс:
 *   силуэты идут по кругу и растягиваются на всё поле 46x46.
 */

/* ---------- Общее ---------- */

export const TOTAL_LEVELS = 100;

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
const PAIR_SEARCH_LIMIT = 10;     // сколько нарезок пробуем ради парных змеек

/* ---------- Прогрессия сложности: сетка, змейки, помехи ---------- */

const GRID_START = 5;             // уровень 1 — поле 5x5
const GRID_PER_LEVEL = 0.42;      // +1 клетка примерно каждые 2.4 уровня
const GRID_MAX = 46;              // уровни 99–100 — поле 46x46
const WORM_SCALE = 0.484;         // число змеек ≈ WORM_SCALE * площадь^WORM_POWER
const WORM_POWER = 0.869;         // чуть меньше единицы: большие поля — плотнее
const BIG_OBSTACLE_LEVEL = 50;    // с 50-го уровня помех заметно больше

/** 4 направления движения: вправо, вниз, влево, вверх. */
const DIRECTIONS = [
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 0, y: -1 },
];

/* ---------- Босс-уровни: маски силуэтов ---------- */

/** Превращает строки из «#» и «.» в числовую маску (1 — клетка силуэта). */
function maskFromRows(rows) {
  return rows.map((row) => row.split('').map((ch) => (ch === '#' ? 1 : 0)));
}

/** Строит маску по ширине каждого ряда: ряды центрированы, силуэт симметричен. */
function maskFromWidths(widths) {
  const size = widths.length;
  return widths.map((width) => {
    const w = Math.max(0, Math.min(size, Math.round(width)));
    const left = Math.floor((size - w) / 2);
    const row = new Array(size).fill(0);
    for (let x = left; x < left + w; x += 1) row[x] = 1;
    return row;
  });
}

/** Строит маску по геометрическому условию внутри клетки. */
function maskFromPredicate(size, predicate) {
  const mask = [];
  for (let y = 0; y < size; y += 1) {
    const row = [];
    for (let x = 0; x < size; x += 1) {
      row.push(predicate(x + 0.5, y + 0.5, size) ? 1 : 0);
    }
    mask.push(row);
  }
  return mask;
}

/** Пятиконечная звезда: пять лучей и симметричные впадины между ними. */
function starMask(size) {
  const center = size / 2;
  const outer = size / 2 - 0.25;
  const inner = outer * 0.72;
  return maskFromPredicate(size, (x, y) => {
    const dx = x - center;
    const dy = y - center;
    const distance = Math.hypot(dx, dy);
    let angle = Math.atan2(dy, dx) + Math.PI / 2;   // луч смотрит вверх
    angle = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const step = (Math.PI * 2) / 5;
    const segment = (angle % step) / step;           // 0 — луч, 0.5 — впадина
    const notch = Math.abs(segment - 0.5) * 2;
    return distance <= outer - (outer - inner) * notch;
  });
}

/** Четырёхлистный клевер: четыре крупных лепестка вокруг центра. */
function cloverMask(size) {
  const center = size / 2;
  const offset = size * 0.245;
  const radius = size * 0.26;
  const leaves = [
    [center - offset, center - offset],
    [center + offset, center - offset],
    [center - offset, center + offset],
    [center + offset, center + offset],
  ];
  return maskFromPredicate(size, (x, y) => {
    // центр клевера заполнен, чтобы лепестки не распадались на отдельные пятна
    if (Math.hypot(x - center, y - center) <= size * 0.16) return true;
    for (let i = 0; i < leaves.length; i += 1) {
      if (Math.hypot(x - leaves[i][0], y - leaves[i][1]) <= radius) return true;
    }
    return false;
  });
}

/** Точка внутри треугольника (для ушей кошачьей головы). */
function pointInTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

/** Кошачья голова: круглый череп и два треугольника-уха. */
function catMask(size) {
  const cx = size / 2;
  const cy = size * 0.56;
  const radius = size * 0.46;
  return maskFromPredicate(size, (x, y) => {
    if (Math.hypot(x - cx, y - cy) <= radius) return true;
    const leftEar = pointInTriangle(
      x, y,
      size * 0.16, size * 0.42,
      size * 0.22, size * 0.03,
      size * 0.42, size * 0.30
    );
    const rightEar = pointInTriangle(
      x, y,
      size * 0.84, size * 0.42,
      size * 0.78, size * 0.03,
      size * 0.58, size * 0.30
    );
    return leftEar || rightEar;
  });
}

/** Финальный кубок: чаша с ручками, ножка и широкое основание. */
function cupMask(size) {
  const cx = size / 2;
  const rimTop = 0;
  const rimBottom = size * 0.16;
  const bowlBottom = size * 0.52;
  return maskFromPredicate(size, (x, y) => {
    const dx = Math.abs(x - cx);
    if (y >= rimTop && y <= rimBottom && dx <= size * 0.46) return true;   // ободок
    if (y > rimBottom && y <= bowlBottom) {
      const t = (y - rimBottom) / (bowlBottom - rimBottom);
      const half = size * 0.46 - t * (size * 0.46 - size * 0.32);         // чаша
      if (dx <= half) return true;
    }
    // ручки по бокам чаши
    if (y > size * 0.16 && y <= size * 0.44) {
      if (x <= size * 0.08 || x >= size * 0.92) return true;
    }
    if (y > bowlBottom && y <= size * 0.68 && dx <= size * 0.10) return true; // ножка
    if (y > size * 0.68 && y <= size * 0.94 && dx <= size * 0.42) return true; // основание
    return false;
  });
}

/**
 * Маски допустимых клеток силуэтов: «#» — клетка силуэта, «.» — заблокирована.
 * Змейки спавнятся ТОЛЬКО внутри силуэта, а уползают свободно через пустые
 * клетки за его пределами: в обратной разборке луч проверяется только на
 * столкновение с другими змейками, пустые клетки вне силуэта не мешают.
 */
const BASE_BOSS_MASKS = {
  // БОСС №1 «Сердце» — 15x15, симметричное сердце с двумя долями и остриём.
  1: [
    '..####...####..',
    '.######.######.',
    '###############',
    '###############',
    '###############',
    '###############',
    '.#############.',
    '.#############.',
    '..###########..',
    '...#########...',
    '....#######....',
    '.....#####.....',
    '......###......',
    '.......#.......',
    '...............',
  ],
  // БОСС №2 «Бабочка» — 19x19: два широких симметричных крыла и тело по центру.
  2: [
    '...................',
    '.........#.........',
    '........###........',
    '..#####.###.#####..',
    '.######.###.######.',
    '###################',
    '###################',
    '.#################.',
    '..###############..',
    '....###.###.###....',
    '..#####.###.#####..',
    '.#################.',
    '###################',
    '#######.###.#######',
    '.#####..###..#####.',
    '..###....#....###..',
    '........###........',
    '.........#.........',
    '...................',
  ],
  // БОСС №3 «Корона» — 23x23: пять зубцов сверху и массивное основание.
  3: [
    '.......................',
    '.......................',
    '.......................',
    '.......................',
    '..#...#....#....#...#..',
    '.###.###..###..###.###.',
    '.###.###..###..###.###.',
    '.###.###..###..###.###.',
    '.#####################.',
    '.#####################.',
    '.#####################.',
    '.#####################.',
    '#######################',
    '#######################',
    '#######################',
    '#######################',
    '.#####################.',
    '..###################..',
    '...#################...',
    '...#################...',
    '....###############....',
    '.....#############.....',
    '.......................',
  ],
};

/**
 * Десять силуэтов боссов. Они чередуются на каждом 10-м уровне:
 * 10 — Сердце, 20 — Бабочка, ... 100 — Финальный кубок.
 */
const BOSS_DEFS = [
  { name: 'Сердце', mask: maskFromRows(BASE_BOSS_MASKS[1]) },
  { name: 'Бабочка', mask: maskFromRows(BASE_BOSS_MASKS[2]) },
  { name: 'Корона', mask: maskFromRows(BASE_BOSS_MASKS[3]) },
  { name: 'Пятиконечная звезда', mask: starMask(23) },
  {
    name: 'Алмаз',
    mask: maskFromWidths([
      6, 10, 14, 18, 20, 22, 24, 24, 24, 24, 24, 24,
      24, 24, 24, 22, 22, 20, 18, 16, 14, 12, 10, 8,
    ]),
  },
  { name: 'Четырёхлистный клевер', mask: cloverMask(24) },
  {
    name: 'Щит',
    mask: maskFromWidths([
      20, 24, 24, 24, 24, 24, 24, 24, 24, 24, 22, 22,
      20, 20, 18, 16, 14, 12, 10, 8, 6, 4, 2, 1,
    ]),
  },
  {
    name: 'Песочные часы',
    mask: maskFromWidths([
      24, 24, 22, 20, 18, 16, 14, 12, 10, 8, 6, 4,
      4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 24,
    ]),
  },
  { name: 'Кошачья голова', mask: catMask(24) },
  { name: 'Финальный кубок', mask: cupMask(24) },
];

/** Готовые числовые маски в порядке силуэтов. */
const BOSS_MASKS = BOSS_DEFS.map((def) => def.mask);

/** Номер силуэта для уровня: 10 → 1, 20 → 2, ... 100 → 10, 110 → 1 (по кругу). */
function bossIndexFor(levelNumber) {
  if (!Number.isFinite(levelNumber) || levelNumber < 10 || levelNumber % 10 !== 0) return 0;
  const cycle = Math.floor(levelNumber / 10);
  return ((cycle - 1) % BOSS_DEFS.length) + 1;
}

/** Увеличивает/уменьшает маску до нужного размера (для бесконечных боссов). */
function scaleMaskTo(mask, size) {
  const source = mask.length;
  if (source === size) return mask;
  const scaled = [];
  for (let y = 0; y < size; y += 1) {
    const row = [];
    const sy = Math.min(source - 1, Math.floor((y * source) / size));
    for (let x = 0; x < size; x += 1) {
      const sx = Math.min(source - 1, Math.floor((x * source) / size));
      row.push(mask[sy][sx]);
    }
    scaled.push(row);
  }
  return scaled;
}

/**
 * Маска силуэта босса: 1 — клетка силуэта, 0 — заблокирована для спавна.
 * Силуэт всегда растягивается до сетки уровня: 9x9 у первого босса,
 * 46x46 у финального кубка. Размер size не задан — берётся родной размер маски.
 */
function buildBossMask(levelNumber, size) {
  const index = bossIndexFor(levelNumber);
  if (!index) return null;
  const mask = BOSS_MASKS[index - 1];
  const target = Math.max(3, Math.floor(Number(size) || mask.length));
  return scaleMaskTo(mask, target);
}

/** Сколько клеток в маске занято силуэтом (площадь поля босса). */
function countMaskCells(mask) {
  if (!mask) return 0;
  let total = 0;
  for (let y = 0; y < mask.length; y += 1) {
    const row = mask[y];
    for (let x = 0; x < row.length; x += 1) {
      if (row[x] === 1) total += 1;
    }
  }
  return total;
}

/* ---------- Формулы прогрессии ---------- */

/**
 * Размер сетки уровня: 5x5 на старте, +1 клетка примерно каждые 2.4 уровня.
 * 10 → 9x9, 20 → 13x13, 30 → 17x17, 50 → 26x26, 75 → 36x36, 99–100 → 46x46.
 */
function gridSizeFor(levelNumber) {
  const n = clampLevel(levelNumber);
  const size = GRID_START + Math.floor(n * GRID_PER_LEVEL);
  return Math.max(GRID_START, Math.min(GRID_MAX, size));
}

/**
 * Сколько змеек должно быть на поле заданной площади (в клетках).
 * Растёт чуть медленнее площади, поэтому змейки на больших полях длиннее:
 * 81 клетка → ~20 змеек, 676 → ~140, 1296 → ~245, 2116 → ~350.
 */
function targetWormsFor(cells) {
  const area = Math.max(MIN_WORM_LENGTH * 3, Number(cells) || 0);
  return Math.max(3, Math.round(WORM_SCALE * Math.pow(area, WORM_POWER)));
}


/* ---------- Настройки 100 уровней кампании: имя, сетка, длина змеек ---------- */

/**
 * Размер сетки, длина и количество змеек задаются общей прогрессией
 * (gridSizeFor / targetWormsFor) уже после сборки таблицы — см. блок
 * «Общая прогрессия кампании» ниже. Здесь важны имя, длины змеек и настройки
 * плотности; size/targetWorms перезаписываются формулами.
 * Каждый 10-й уровень — БОСС: isBoss: true и свой силуэт (см. BOSS_DEFS).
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
  // 10 — БОСС №1 «Сердце» (15x15): спавн только внутри силуэта.
  // Механики босса №1: ледяные и парные змейки.
  {
    name: 'Сердце', size: 15, minLen: 3, maxLen: 5, targetWorms: 40,
    fillMin: 0.93, fillMax: 0.96, fillCap: 0.97,
    attempts: 16, peelTries: 2, goodEnough: 0, isBoss: true,
  },
  { name: 'Морской узел', size: 12, minLen: 7, maxLen: 13 },
  { name: 'Плотный клубок', size: 13, minLen: 7, maxLen: 13 },
  { name: 'Гордиев узел', size: 13, minLen: 8, maxLen: 14 },
  { name: 'Змеиное гнездо', size: 14, minLen: 8, maxLen: 14 },
  { name: 'Тесный узел', size: 14, minLen: 8, maxLen: 15 },
  { name: 'Двойная петля', size: 15, minLen: 9, maxLen: 15 },
  { name: 'Хитрый клубок', size: 15, minLen: 9, maxLen: 16 },
  { name: 'Плотный узел', size: 15, minLen: 9, maxLen: 16 },
  { name: 'Змеиная сеть', size: 15, minLen: 10, maxLen: 16 },
  // 20 — БОСС №2 «Бабочка» (19x19): два широких крыла и тело по центру.
  // Механики босса №2: ледяные, парные, спящие змейки и 1 пара «Ключ + Замок».
  {
    name: 'Бабочка', size: 19, minLen: 3, maxLen: 6, targetWorms: 62,
    fillMin: 0.93, fillMax: 0.96, fillCap: 0.97,
    attempts: 16, peelTries: 2, goodEnough: 0, isBoss: true,
  },
  // 21–30: поле растёт, змеек становится всё больше.
  // targetWorms и размер сетки всё равно пересчитываются общей формулой.
  { name: 'Змеиный поток', size: 16, minLen: 3, maxLen: 8, targetWorms: 47, attempts: 16, peelTries: 2, goodEnough: 0 },
  { name: 'Гигантский клубок', size: 17, minLen: 3, maxLen: 8, targetWorms: 52, attempts: 16, peelTries: 2, goodEnough: 0 },
  { name: 'Сплетение', size: 17, minLen: 3, maxLen: 8, targetWorms: 56, attempts: 16, peelTries: 2, goodEnough: 0 },
  { name: 'Тугой поток', size: 18, minLen: 3, maxLen: 9, targetWorms: 61, attempts: 16, peelTries: 2, goodEnough: 0 },
  { name: 'Водоворот', size: 18, minLen: 3, maxLen: 9, targetWorms: 65, attempts: 16, peelTries: 2, goodEnough: 0 },
  { name: 'Змеиный океан', size: 19, minLen: 3, maxLen: 9, targetWorms: 70, attempts: 16, peelTries: 2, goodEnough: 0 },
  { name: 'Гигантский узел', size: 20, minLen: 3, maxLen: 9, targetWorms: 74, attempts: 16, peelTries: 2, goodEnough: 0 },
  { name: 'Плотный хаос', size: 20, minLen: 3, maxLen: 9, targetWorms: 78, attempts: 16, peelTries: 2, goodEnough: 0 },
  { name: 'Змеиный шторм', size: 21, minLen: 3, maxLen: 10, targetWorms: 81, attempts: 16, peelTries: 2, goodEnough: 0 },
  // 30 — БОСС №3 «Корона» (23x23): максимальная плотность и все механики сразу
  // (ледяные, парные, спящие змейки и 2 пары «Ключ + Замок»).
  {
    name: 'Корона', size: 23, minLen: 3, maxLen: 6, targetWorms: 88,
    fillMin: 0.93, fillMax: 0.96, fillCap: 0.97,
    attempts: 16, peelTries: 2, goodEnough: 0, isBoss: true,
  },
];

/* ---------- 31–100: плавный выход на пиковую сложность ---------- */

const RAMP_NAMES = [
  'Змеиный прилив',
  'Тугой лабиринт',
  'Гиперклубок',
  'Змеиный водоворот',
  'Плотный шторм',
  'Бесконечный узел',
  'Змеиная паутина',
  'Клубок бездны',
  'Змеиный предел',
  'Великое сплетение',
];

/**
 * Количество змеек на уровне считается по площади поля:
 * 31 → ~60, 50 → ~135, 75 → ~245, 99–100 → ~350.
 * В бесконечном режиме держится на пике.
 */
function rampTargetWorms(levelNumber) {
  const size = gridSizeFor(levelNumber);
  return targetWormsFor(size * size * 0.92);
}

/** Имя обычного уровня повышенной сложности. */
function rampNameFor(levelNumber) {
  const index = Math.floor((levelNumber - 31) / 7) % RAMP_NAMES.length;
  return RAMP_NAMES[index];
}

/** Обычный уровень 31–100: сетка по общей формуле прогрессии (23 → 46 клеток). */
function rampConfigFor(levelNumber) {
  return {
    name: rampNameFor(levelNumber),
    size: gridSizeFor(levelNumber),
    minLen: 3,
    maxLen: 10,
    targetWorms: rampTargetWorms(levelNumber),
    fillMin: 0.91,
    fillMax: 0.95,
    fillCap: 0.97,
    attempts: 6,
    peelTries: 1,
    goodEnough: 0,
  };
}

/** Босс-уровень: силуэт чередуется по кругу, сетка совпадает с маской. */
function bossConfigFor(levelNumber) {
  const def = BOSS_DEFS[bossIndexFor(levelNumber) - 1] || BOSS_DEFS[0];
  const endless = levelNumber > TOTAL_LEVELS;
  return {
    name: def.name,
    size: endless ? GRID_MAX : def.mask.length,
    minLen: 3,
    maxLen: 10,
    targetWorms: rampTargetWorms(levelNumber),
    fillMin: 0.93,
    fillMax: 0.96,
    fillCap: 0.97,
    attempts: 8,
    peelTries: 1,
    goodEnough: 0,
    isBoss: true,
  };
}

/** Уровень бесконечного режима (101+): новые клубки на основе номера уровня. */
function endlessConfigFor(levelNumber) {
  if (levelNumber % 10 === 0) return bossConfigFor(levelNumber);
  return {
    name: `Бесконечность ${levelNumber}`,
    size: GRID_MAX,
    minLen: 3,
    maxLen: 10,
    targetWorms: rampTargetWorms(levelNumber),
    fillMin: 0.91,
    fillMax: 0.95,
    fillCap: 0.97,
    attempts: 6,
    peelTries: 1,
    goodEnough: 0,
  };
}

// 31–100: добавляем уровни в общий список. Каждый 10-й — босс с силуэтом.
for (let levelNumber = 31; levelNumber <= TOTAL_LEVELS; levelNumber += 1) {
  LEVEL_CONFIG.push(
    levelNumber % 10 === 0
      ? bossConfigFor(levelNumber)
      : rampConfigFor(levelNumber)
  );
}

/* ---------- Общая прогрессия кампании ---------- */

// Сетка, число змеек и длина змеек берутся из общих формул от номера уровня,
// поэтому таблица кампании не расходится с генератором: 5x5 на старте,
// 46x46 на финале, змеек от 7 до ~350.
for (let i = 0; i < LEVEL_CONFIG.length; i += 1) {
  const config = LEVEL_CONFIG[i];
  const levelNumber = i + 1;
  const size = gridSizeFor(levelNumber);
  config.size = size;
  // змейки на больших полях длиннее, но не длиннее 10 клеток
  config.maxLen = Math.max(config.maxLen, Math.min(10, size));
  // у боссов считаем только клетки силуэта: спавн идёт лишь внутри маски
  const mask = config.isBoss ? buildBossMask(levelNumber, size) : null;
  const playable = mask ? countMaskCells(mask) : size * size;
  config.targetWorms = targetWormsFor(playable * 0.92);
}

/** Количество уровней кампании. */
export const SHAPE_COUNT = LEVEL_CONFIG.length;

/** Таблица конфигураций уровней (совместимость со старым API). */
export const LEVELS = LEVEL_CONFIG;

/** Прикидка числа змеек на уровне (для таблицы уровней, игра её не использует). */
function estimateWorms(config) {
  if (config.targetWorms) return config.targetWorms;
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

/** Название уровня по номеру (1 — «Разминка», 100 — «Финальный кубок»). */
export function getShapeName(levelNumber) {
  const level = clampLevel(levelNumber);
  if (level <= TOTAL_LEVELS) return LEVEL_CONFIG[level - 1].name;
  return configForLevel(level).name;
}

/** Приводит номер уровня к корректному целому >= 1. */
function clampLevel(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

/**
 * Конфигурация для любого номера уровня:
 * 1–100 — таблица кампании, 101+ — бесконечная генерация по номеру.
 */
function configForLevel(levelNumber) {
  if (levelNumber <= TOTAL_LEVELS) return LEVEL_CONFIG[levelNumber - 1];
  return endlessConfigFor(levelNumber);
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
 * @param {object} config конфигурация уровня
 * @param {function} random генератор случайных чисел
 * @param {number[][]|null} allowedMask маска силуэта босса (1 — можно, 0 — нельзя)
 * @returns {null|{ rows: number, cols: number, paths: Array, free: boolean[][], cells: number }}
 */
function sliceField(config, random, allowedMask) {
  const rows = config.size;
  const cols = config.size;
  // Босс-уровень: спавн только внутри силуэта, клетки вне маски заблокированы.
  // Лучи выезда при этом считаются только по змейкам (см. scanRay), поэтому
  // пустые клетки вне силуэта не мешают змейке уползти за экран.
  const free = createGrid(rows, cols, !allowedMask);
  let playable = rows * cols;
  if (allowedMask) {
    playable = 0;
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        if (allowedMask[y][x] !== 1) continue;
        free[y][x] = true;
        playable += 1;
      }
    }
  }
  if (playable === 0) return null;

  const fillMin = typeof config.fillMin === 'number' ? config.fillMin : FILL_MIN;
  const fillMax = typeof config.fillMax === 'number' ? config.fillMax : FILL_MAX;
  const fillCap = typeof config.fillCap === 'number' ? config.fillCap : FILL_CAP;
  const fill = fillMin + random() * (fillMax - fillMin);
  const cap = Math.floor(playable * fillCap);
  const targetCells = Math.max(MIN_WORM_LENGTH * 3, Math.min(cap, Math.floor(playable * fill)));
  // большие уровни: число змеек задаётся напрямую, средняя длина считается из него
  const targetWorms = Math.max(0, Math.floor(config.targetWorms || 0));
  const averageLen = targetWorms > 0 ? targetCells / targetWorms : 0;

  // порядок семян: сначала центр поля, потом всё дальше к краям (со случайностью)
  const centerX = (cols - 1) / 2;
  const centerY = (rows - 1) / 2;
  const seeds = [];
  let central = null;
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      // на босс-уровне семена не попадают в заблокированные клетки
      if (allowedMask && allowedMask[y][x] !== 1) continue;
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

    let wanted;
    if (averageLen > 0) {
      // длина гуляет вокруг средней — так количество змеек держится у цели
      wanted = Math.round(averageLen * (0.78 + random() * 0.44));
    } else {
      wanted = config.minLen + Math.floor(random() * (config.maxLen - config.minLen + 1));
    }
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
function packKnot(config, random, allowedMask) {
  const field = sliceField(config, random, allowedMask);
  if (!field || field.paths.length < 2) return null;

  const peeled = peelField(field, random);
  if (!peeled) return null;
  // Босс-уровень: край силуэта открыт, «сразу уползающих» может быть много,
  // поэтому ограничение по их числу для боссов не действует.
  const exitLimit = config && config.isBoss
    ? field.paths.length
    : (config && config.targetWorms
      ? Math.max(MAX_START_EXITS, Math.ceil(field.paths.length * 0.6))
      : MAX_START_EXITS);
  if (peeled.startExits < 1 || peeled.startExits > exitLimit) return null;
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

  return {
    rows,
    cols,
    worms: peeled.worms,
    gridMask,
    cells,
    startExits: peeled.startExits,
    silhouette: allowedMask || null,
  };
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
 * Палитра уровня.
 *
 * «Спящие змейки» будят только змеек СВОЕГО цвета, поэтому у каждой спящей
 * должно быть минимум 2 одноцветных змейки, уходящих раньше. На уровнях 10–20
 * змеек всего ~14–16: при 12 цветах каждый цвет встречается один раз и спать
 * становится некому. Поэтому для небольших уровней палитра сужается до 6
 * цветов (каждый цвет повторяется 2–3 раза). На больших уровнях (21+,
 * 50–350 змеек) берём всю палитру — цветов и так хватает на всех.
 */
function paletteFor(wormCount) {
  const size = wormCount >= 24 ? WORM_COLORS.length : 6;
  return WORM_COLORS.slice(0, size);
}

/**
 * Красит змеек так, чтобы соседние по полю не сливались: каждой выбирается
 * цвет, которого нет у касающихся её змеек. На плотной сетке это важно.
 */
function assignColors(worms, cols, rows) {
  const palette = paletteFor(worms.length);
  const paletteSize = palette.length;

  const owner = createGrid(rows, cols, -1);
  for (let i = 0; i < worms.length; i += 1) {
    const segments = worms[i].segments;
    for (let s = 0; s < segments.length; s += 1) {
      owner[segments[s].y][segments[s].x] = i;
    }
  }

  const colors = new Array(worms.length);
  for (let i = 0; i < worms.length; i += 1) {
    colors[i] = palette[(i * 5) % paletteSize];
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
      for (let k = 0; k < paletteSize; k += 1) {
        const candidate = palette[(i * 5 + k) % paletteSize];
        if (!banned.has(candidate)) {
          colors[i] = candidate;
          break;
        }
      }
    }
  }

  return colors;
}

/* ---------- «Парные змейки»: связывание двух змеек неоновой нитью ---------- */

/**
 * Сколько пар положено уровню. До 6-го уровня пар нет:
 * 6–10 — 1 пара, 11–20 — 2 пары, 21–25 — 3 пары, 26–30 — 4 пары,
 * 31–49 — 3–5 пар (число чередуется по номеру уровня),
 * с 50-го — 8–10 пар (на больших полях змеек хватает).
 */
function pairGoalFor(levelNumber, mechanics) {
  // «Уровень дня»/«Пробный уровень» задают число пар напрямую (mechanics.pairs)
  if (mechanics && typeof mechanics.pairs === 'number') {
    return Math.max(0, Math.floor(mechanics.pairs));
  }
  if (levelNumber < 6) return 0;
  if (levelNumber <= 10) return 1;
  if (levelNumber <= 20) return 2;
  if (levelNumber <= 25) return 3;
  if (levelNumber <= 30) return 4;
  if (levelNumber >= BIG_OBSTACLE_LEVEL) {
    const size = gridSizeFor(levelNumber);
    if (size >= 41) return 10;
    if (size >= 36) return 9;
    return 8;
  }
  return 3 + (levelNumber % 3);   // 31–49: 3–5 пар
}

/**
 * Пересекает ли прямой выход змейки worm тело змейки blocker.
 * Луч считается от головы до края поля; своё тело выходу не мешает.
 */
function bodyBlocksExit(blocker, worm, cols, rows) {
  const head = worm.segments[0];
  if (!head || !worm.direction) return true;

  const cells = new Set();
  for (let s = 0; s < blocker.segments.length; s += 1) {
    cells.add(blocker.segments[s].y * cols + blocker.segments[s].x);
  }

  let x = head.x + worm.direction.x;
  let y = head.y + worm.direction.y;
  let guard = cols + rows + 2;
  while (inBounds(x, y, cols, rows) && guard > 0) {
    guard -= 1;
    if (cells.has(y * cols + x)) return true;
    x += worm.direction.x;
    y += worm.direction.y;
  }
  return false;
}

/**
 * Пара безопасна, если выезд одной не перекрывает выезд другой.
 * Тогда в момент своей очереди обе змейки уползут одновременно.
 */
function isPairSafe(a, b, cols, rows) {
  return !bodyBlocksExit(a, b, cols, rows) && !bodyBlocksExit(b, a, cols, rows);
}

/**
 * Размечает пары по полю. В пару попадают только соседние по порядку разборки
 * змейки (order и order + 1) и только если они не держат выход друг другу.
 * Пары разносим по всей очереди, чтобы они не лепились в начало.
 */
function assignPairs(worms, levelNumber, cols, rows, mechanics) {
  for (let i = 0; i < worms.length; i += 1) worms[i].pairId = null;

  const goal = pairGoalFor(levelNumber, mechanics);
  if (goal <= 0 || worms.length < 2) return;

  const candidates = [];
  const used = new Array(worms.length).fill(false);
  for (let i = 0; i + 1 < worms.length; i += 1) {
    if (used[i] || used[i + 1]) continue;
    const a = worms[i];
    const b = worms[i + 1];
    if (!isPairSafe(a, b, cols, rows)) continue;
    used[i] = true;
    used[i + 1] = true;
    candidates.push([i, i + 1]);
  }
  if (candidates.length === 0) return;

  const take = Math.min(goal, candidates.length);
  const picked = new Set();
  const chosen = [];
  if (take >= candidates.length) {
    for (let i = 0; i < candidates.length; i += 1) chosen.push(i);
  } else {
    // разносим пары по всей очереди и никогда не берём одно место дважды
    for (let k = 0; k < take; k += 1) {
      let slot = Math.min(candidates.length - 1, Math.floor(((k + 0.5) * candidates.length) / take));
      while (picked.has(slot)) slot = (slot + 1) % candidates.length;
      picked.add(slot);
      chosen.push(slot);
    }
  }

  for (let k = 0; k < chosen.length; k += 1) {
    const pair = candidates[chosen[k]];
    worms[pair[0]].pairId = k + 1;
    worms[pair[1]].pairId = k + 1;
  }
}

/** Сколько пар размечено на уровне. */
function countPairs(level) {
  const seen = new Set();
  for (let i = 0; i < level.worms.length; i += 1) {
    const pairId = level.worms[i].pairId;
    if (pairId === null || pairId === undefined) continue;
    seen.add(pairId);
  }
  return seen.size;
}

/* ---------- «Ледяные змейки»: часть змеек скована льдом ---------- */

/**
 * Сколько ледяных змеек положено уровню:
 * 5–9 — 2–3 штуки, 10–19 — 4–6, 20–30 — 7–10, 31–49 — 9–12,
 * 50–59 — 14–19, 60+ — 18–25. До 5-го уровня льда нет.
 * Число внутри диапазона выбирается детерминированно (от номера уровня).
 */
function frozenGoalFor(levelNumber, mechanics) {
  if (mechanics && typeof mechanics.frozen === 'number') {
    return Math.max(0, Math.floor(mechanics.frozen));
  }
  if (levelNumber < 5) return 0;
  if (levelNumber <= 9) return 2 + (levelNumber % 2);      // 2–3
  if (levelNumber <= 19) return 4 + (levelNumber % 3);      // 4–6
  if (levelNumber <= 30) return 7 + (levelNumber % 4);      // 7–10
  if (levelNumber >= BIG_OBSTACLE_LEVEL) {
    const size = gridSizeFor(levelNumber);
    if (size >= 36) return 18 + (levelNumber % 8);          // 18–25
    return 14 + (levelNumber % 6);                          // 14–19
  }
  return 9 + (levelNumber % 4);                             // 31–49: 9–12
}

/**
 * Карта касаний: touch[i] — номера змеек, чьи сегменты стоят рядом с сегментами
 * змейки i по горизонтали или вертикали (по диагонали не считаем).
 */
function buildTouchMap(worms, cols, rows) {
  const owner = createGrid(rows, cols, -1);
  for (let i = 0; i < worms.length; i += 1) {
    const segments = worms[i].segments || [];
    for (let s = 0; s < segments.length; s += 1) {
      owner[segments[s].y][segments[s].x] = i;
    }
  }

  const touch = [];
  for (let i = 0; i < worms.length; i += 1) touch.push(new Set());

  for (let i = 0; i < worms.length; i += 1) {
    const segments = worms[i].segments || [];
    for (let s = 0; s < segments.length; s += 1) {
      for (let d = 0; d < DIRECTIONS.length; d += 1) {
        const nx = segments[s].x + DIRECTIONS[d].x;
        const ny = segments[s].y + DIRECTIONS[d].y;
        if (!inBounds(nx, ny, cols, rows)) continue;
        const other = owner[ny][nx];
        if (other >= 0 && other !== i) touch[i].add(other);
      }
    }
  }
  return touch;
}

/** Разметка заморозки: гарантированно снимаемая и не мешающая парам. */
function assignFrost(worms, levelNumber, cols, rows, mechanics) {
  for (let i = 0; i < worms.length; i += 1) worms[i].frozen = false;

  const goal = frozenGoalFor(levelNumber, mechanics);
  if (goal <= 0 || worms.length < 2) return;

  const touch = buildTouchMap(worms, cols, rows);
  const candidates = [];
  for (let i = 0; i < worms.length; i += 1) {
    const worm = worms[i];
    // парных не морозим: у них общий ход и общая неудача
    if (worm.pairId !== null && worm.pairId !== undefined) continue;
    // спящих не морозим: сон и лёд не совмещаем
    if (worm.sleepMoves > 0) continue;
    // змеек с ключом/замком не морозим: механики не наслаиваются
    if (worm.keyId !== null && worm.keyId !== undefined) continue;
    if (worm.lockId !== null && worm.lockId !== undefined) continue;
    const order = typeof worm.order === 'number' ? worm.order : i;
    let earlier = false;
    touch[i].forEach((other) => {
      const otherWorm = worms[other];
      const otherOrder = otherWorm && typeof otherWorm.order === 'number' ? otherWorm.order : other;
      if (otherOrder < order) earlier = true;
    });
    // морозим только тех, кого есть кому расколоть: соседка уползает раньше
    if (earlier) candidates.push(i);
  }
  if (candidates.length === 0) return;

  // хотя бы одна змейка должна остаться «живой», иначе не с чего начинать
  const take = Math.min(goal, candidates.length, Math.max(1, worms.length - 1));
  const picked = new Set();
  for (let k = 0; k < take; k += 1) {
    // разносим ледяные змейки по всей очереди, а не лепим их в начало
    let slot = Math.min(candidates.length - 1, Math.floor(((k + 0.5) * candidates.length) / take));
    slot = (slot + levelNumber) % candidates.length;
    let guard = 0;
    while (picked.has(slot) && guard < candidates.length) {
      slot = (slot + 1) % candidates.length;
      guard += 1;
    }
    picked.add(slot);
    worms[candidates[slot]].frozen = true;
  }
}

/* ---------- «Спящие змейки»: счётчик ходов «Zzz» ---------- */

/**
 * Запас одноцветных змеек для спящих.
 *
 * Счётчик сна сгорает от ухода змеек того же цвета, а ошибка игрока возвращает
 * +1 (не выше изначального). Штраф имеет смысл только если у спящей есть
 * «лишняя» одноцветная змейка. Поэтому добиваем самый частый цвет до нужного
 * числа: перекрашиваем только тех, кто не касается ни змеек этого цвета, ни
 * других перекрашенных, — соседи по полю по-прежнему разных цветов.
 */
function boostSleepColor(worms, levelNumber, cols, rows, mechanics) {
  if (levelNumber < 10 || worms.length < 4) return;
  const movesCap = mechanics && typeof mechanics.sleepMovesCap === 'number'
    ? Math.max(1, Math.floor(mechanics.sleepMovesCap))
    : sleepMovesCapFor(levelNumber);
  const need = movesCap + 2;      // столько змеек одного цвета даёт запас на штраф
  const palette = paletteFor(worms.length);

  const counts = new Map();
  for (let i = 0; i < worms.length; i += 1) {
    counts.set(worms[i].color, (counts.get(worms[i].color) || 0) + 1);
  }

  let target = null;
  let targetCount = 0;
  for (let i = 0; i < palette.length; i += 1) {
    const count = counts.get(palette[i]) || 0;
    if (count > targetCount) {
      targetCount = count;
      target = palette[i];
    }
  }
  if (!target || targetCount >= need) return;   // запас уже есть

  const touch = buildTouchMap(worms, cols, rows);
  const recolored = new Set();

  // сначала перекрашиваем змейки редких цветов, чтобы палитра осталась ровной
  const order = [];
  for (let i = 0; i < worms.length; i += 1) order.push(i);
  order.sort((a, b) => (counts.get(worms[a].color) || 0) - (counts.get(worms[b].color) || 0));

  for (let k = 0; k < order.length && targetCount < need; k += 1) {
    const index = order[k];
    const worm = worms[index];
    if (worm.color === target) continue;
    let blocked = false;
    touch[index].forEach((other) => {
      if (blocked) return;
      if (worms[other].color === target) blocked = true;
      if (recolored.has(other)) blocked = true;
    });
    if (blocked) continue;              // рядом уже есть такой цвет — не сливаем
    const own = counts.get(worm.color) || 0;
    if (own <= 1) continue;             // единственную в своём цвете не трогаем
    counts.set(worm.color, own - 1);
    counts.set(target, targetCount + 1);
    worm.color = target;
    recolored.add(index);
    targetCount += 1;
  }
}

/**
 * Сколько спящих змеек положено уровню:
 * 10–19 — 2–3 штуки, 20–29 — 4–6 штук, 30–49 — 5–8 штук,
 * с 50-го — 15 штук (змеек на поле много, «Zzz» успевают сгореть).
 * До 10-го уровня спящих нет.
 * На боссе №1 (10) сон отключён: по задумке там только лёд и пары.
 * Число внутри диапазона выбирается детерминированно (от номера уровня).
 */
function sleepGoalFor(levelNumber, mechanics) {
  if (mechanics && typeof mechanics.sleep === 'number') {
    return Math.max(0, Math.floor(mechanics.sleep));
  }
  if (levelNumber < 10) return 0;
  if (levelNumber === 10) return 0;
  if (levelNumber <= 19) return 2 + (levelNumber % 2);   // 2–3
  if (levelNumber <= 29) return 4 + (levelNumber % 3);   // 4–6
  if (levelNumber >= BIG_OBSTACLE_LEVEL) return 15;      // 50+: 15 спящих
  return 5 + (levelNumber % 4);                          // 30–49: 5–8
}

/**
 * Максимальная длительность сна в одноцветных змейках:
 * до 20-го уровня — 2, с 20-го — 3, с 50-го — 4.
 */
function sleepMovesCapFor(levelNumber) {
  if (levelNumber >= BIG_OBSTACLE_LEVEL) return 4;
  return levelNumber >= 20 ? 3 : 2;
}

/**
 * Размечает спящих змеек.
 *
 * КРИТИЧЕСКИ ВАЖНО для 100% проходимости: будить спящую могут только змейки
 * ЕЁ цвета, поэтому счётчик ограничен числом одноцветных змеек, которые уходят
 * с поля раньше неё (earlierSameColorCount — считаем по порядку разборки order).
 * Сон получают только одиночные (без pairId), не ледяные змейки, у которых
 * earlierSameColorCount >= 2, а сам счётчик равен
 * min(earlierSameColorCount, sleepMovesCapFor(уровень)): 2 до 20-го уровня,
 * 3 с 20-го и 4 с 50-го.
 * Значит, к моменту, когда эту змейку нужно выпускать, в игре гарантированно
 * пройдут мимо поля столько одноцветных змеек, что счётчик дойдёт до 0.
 */
function assignSleep(worms, levelNumber, mechanics) {
  for (let i = 0; i < worms.length; i += 1) {
    worms[i].sleepMoves = 0;
    worms[i].initialSleepMoves = 0;
    worms[i].wakeT = 0;
  }

  const goal = sleepGoalFor(levelNumber, mechanics);
  if (goal <= 0 || worms.length < 3) return;

  // с 20-го уровня сон может длиться до 3 одноцветных змеек, с 50-го — до 4
  const movesCap = mechanics && typeof mechanics.sleepMovesCap === 'number'
    ? Math.max(1, Math.floor(mechanics.sleepMovesCap))
    : sleepMovesCapFor(levelNumber);

  // worms[order] разбирается в порядке order, поэтому идём по возрастанию order
  // и копим, сколько змеек каждого цвета уже уползло раньше текущей
  const earlierByColor = new Map();
  const candidates = [];
  for (let i = 0; i < worms.length; i += 1) {
    const worm = worms[i];
    const order = typeof worm.order === 'number' ? worm.order : i;
    const key = worm.color;
    const earlierSameColorCount = earlierByColor.get(key) || 0;
    earlierByColor.set(key, earlierSameColorCount + 1);
    if (worm.frozen) continue;                                       // лёд и сон вместе не даём
    if (worm.pairId !== null && worm.pairId !== undefined) continue;  // парные не спят
    // змейки с ключом/замком не спят: механики не наслаиваются
    if (worm.keyId !== null && worm.keyId !== undefined) continue;
    if (worm.lockId !== null && worm.lockId !== undefined) continue;
    // меньше двух одноцветных «предшественниц» — змейка не сможет проснуться
    if (earlierSameColorCount < 2) continue;
    const moves = Math.min(earlierSameColorCount, movesCap);
    candidates.push({ index: i, moves, order });
  }
  if (candidates.length === 0) return;

  // хотя бы одна змейка должна остаться «живой», иначе не с чего начинать
  const take = Math.min(goal, candidates.length, Math.max(1, worms.length - 1));
  const picked = new Set();
  for (let k = 0; k < take; k += 1) {
    // разносим спящих по всей очереди, а не лепим их в начало
    let slot = Math.min(candidates.length - 1, Math.floor(((k + 0.5) * candidates.length) / take));
    slot = (slot + levelNumber) % candidates.length;
    let guard = 0;
    while (picked.has(slot) && guard < candidates.length) {
      slot = (slot + 1) % candidates.length;
      guard += 1;
    }
    picked.add(slot);
    const worm = worms[candidates[slot].index];
    worm.sleepMoves = candidates[slot].moves;
    // изначальная длительность сна: ошибка игрока не сможет «усыпить» сильнее
    worm.initialSleepMoves = candidates[slot].moves;
  }
}

/* ---------- «Ключ и Замок»: пара связанных змеек ---------- */

/**
 * Цвета пар «Ключ + Замок»: золотая, малиновая, мятная и оранжевая.
 * Цвет общий для ключа и замка, поэтому на поле связку видно сразу.
 * На больших уровнях пар до четырёх — у каждой свой цвет.
 */
export const KEY_LOCK_COLORS = ['#ffd700', '#ff4dff', '#66ffcc', '#ff8a3d'];

/**
 * Сколько пар «Ключ + Замок» положено уровню:
 * 15–22 — 1, 23–30 — 2, 31–49 — 2–3, с 50-го — 4 (четыре разных цвета).
 */
function keyLockGoalFor(levelNumber, mechanics) {
  if (mechanics && typeof mechanics.keys === 'number') {
    return Math.max(0, Math.floor(mechanics.keys));
  }
  if (levelNumber < 15) return 0;
  if (levelNumber <= 22) return 1;
  if (levelNumber <= 30) return 2;
  if (levelNumber >= BIG_OBSTACLE_LEVEL) return 4;
  return 2 + (levelNumber % 2);   // 31–49: 2–3 пары
}

/** Приводит номер ключа/замка к положительному целому или null. */
function toLockId(value) {
  if (value === null || value === undefined) return null;
  const id = Math.floor(Number(value));
  return Number.isFinite(id) && id > 0 ? id : null;
}

/**
 * «Обычная свободная» змейка: без пары, льда и сна. Только таким змейкам
 * достаются роли ключа и замка, чтобы механики не наслаивались друг на друга.
 */
function isPlainWorm(worm) {
  if (!worm) return false;
  if (worm.pairId !== null && worm.pairId !== undefined) return false;
  if (worm.frozen) return false;
  if (Math.max(0, Math.floor(Number(worm.sleepMoves) || 0)) > 0) return false;
  return true;
}

/**
 * Размечает пары «Ключ + Замок» (с 15-го уровня).
 *
 * КРИТИЧЕСКИ ВАЖНО для 100% проходимости: замок получает змейка с БОЛЕЕ ПОЗДНИМ
 * порядком выхода (order), а ключ — змейка, уходящая СТРОГО РАНЬШЕ
 * (keyWorm.order < lockWorm.order). К моменту, когда запертую змейку нужно
 * выпускать, её ключ уже уполз, замок открыт — уровень не блокируется.
 *
 * Берём только обычных свободных змеек (без pairId, frozen и sleepMoves);
 * assignSleep() и assignFrost() этих змеек уже пропускают.
 */
function assignKeyLocks(worms, levelNumber, mechanics) {
  const goal = keyLockGoalFor(levelNumber, mechanics);
  if (goal <= 0 || worms.length < 2) return;

  // индексы в порядке разборки: ключ обязан идти раньше своего замка
  const queue = [];
  for (let i = 0; i < worms.length; i += 1) queue.push(i);
  queue.sort((a, b) => {
    const orderA = typeof worms[a].order === 'number' ? worms[a].order : a;
    const orderB = typeof worms[b].order === 'number' ? worms[b].order : b;
    return orderA - orderB;
  });

  const plain = [];
  for (let k = 0; k < queue.length; k += 1) {
    const worm = worms[queue[k]];
    if (!isPlainWorm(worm)) continue;
    if (toLockId(worm.keyId) !== null) continue;
    if (toLockId(worm.lockId) !== null) continue;
    plain.push(queue[k]);
  }

  const half = Math.floor(plain.length / 2);
  const take = Math.min(goal, half);
  if (take <= 0) return;

  for (let k = 0; k < take; k += 1) {
    // ключ — из первой половины очереди, замок — из второй:
    // порядок выхода ключа гарантированно строго раньше замка
    const keySlot = Math.min(half - 1, Math.floor(((k + 0.5) * half) / take));
    const lockSlot = Math.min(
      plain.length - 1,
      half + Math.floor(((k + 0.5) * (plain.length - half)) / take)
    );
    if (keySlot >= lockSlot) continue;

    const keyWorm = worms[plain[keySlot]];
    const lockWorm = worms[plain[lockSlot]];
    if (!keyWorm || !lockWorm || keyWorm === lockWorm) continue;

    const id = k + 1;
    const color = KEY_LOCK_COLORS[k % KEY_LOCK_COLORS.length];
    keyWorm.keyId = id;
    keyWorm.lockColor = color;
    lockWorm.lockId = id;
    lockWorm.lockColor = color;
  }
}

/** Сколько пар «Ключ + Замок» размечено на уровне. */
function countKeyLocks(level) {
  const seen = new Set();
  for (let i = 0; i < level.worms.length; i += 1) {
    const lockId = toLockId(level.worms[i].lockId);
    if (lockId !== null) seen.add(lockId);
  }
  return seen.size;
}

/** Превращает результат укладки в объект уровня, с которым работает игра. */
function toLevel(levelNumber, shapeName, packed, config) {
  const colors = assignColors(packed.worms, packed.cols, packed.rows);
  const worms = packed.worms.map((worm, index) => ({
    id: index + 1,
    color: colors[index],
    segments: worm.segments.map((seg) => ({ x: seg.x, y: seg.y })),
    direction: { x: worm.direction.x, y: worm.direction.y },
    // 0 — уползает первой (порядок разборки); segments[0] — голова
    order: index,
    // номер пары «Парные змейки» (null — обычная одиночная змейка)
    pairId: null,
    // «Ледяные змейки»: true — змейка скована льдом и не уползает до раскола
    frozen: false,
    // «Спящие змейки»: сколько ходов ещё спать (0 — змейка проснулась)
    sleepMoves: 0,
    // изначальная длительность сна: предел, до которого ошибка игрока возвращает «Zzz»
    initialSleepMoves: 0,
    wakeT: 0,
    // «Ключ и Замок»: keyId — змейка несёт ключ, lockId — змейка заперта,
    // lockColor — общий неоновый цвет связки (null — змейка без роли)
    keyId: null,
    lockId: null,
    lockColor: null,
  }));

  // «Спящие змейки»: заранее добиваем частый цвет, чтобы у спящих был запас
  // одноцветных змеек и штраф за ошибку не ломал проходимость
  const mechanics = config && config.mechanics ? config.mechanics : null;
  boostSleepColor(worms, levelNumber, packed.cols, packed.rows, mechanics);
  assignPairs(worms, levelNumber, packed.cols, packed.rows, mechanics);
  // «Ключ и Замок»: размечаем ДО сна и льда. Берём только обычных свободных
  // змеек, а сон и лёд после этого их пропускают — механики не наслаиваются,
  // и на каждом уровне 15+ пары «ключ + замок» гарантированно есть.
  assignKeyLocks(worms, levelNumber, mechanics);
  // спящих назначаем ДО льда: лёд уже не возьмёт спящую (сон и лёд не совмещаем),
  // и на уровне гарантированно набирается нужное число спящих змеек
  assignSleep(worms, levelNumber, mechanics);
  assignFrost(worms, levelNumber, packed.cols, packed.rows, mechanics);

  return {
    levelNumber,
    shapeName,
    gridMask: packed.gridMask,
    worms,
    // «БОСС»-уровень: флаг для интерфейса и маска силуэта для подсветки поля
    isBoss: !!(config && config.isBoss),
    silhouette: packed.silhouette || null,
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

  return toLevel(index, config.name, { rows, cols, worms, gridMask, cells }, config);
}

/**
 * Возвращает готовый уровень по номеру: плотный клубок из змеек.
 * Пробует несколько детерминированных нарезок (seed + 1 на попытку), каждую
 * разбирает «методом луковицы», проверяет через isSolvable() и оставляет
 * самый плотный и самый запертый вариант.
 * @param {number} levelNumber номер уровня (1..100 и дальше — бесконечный режим)
 * @returns {{ levelNumber: number, shapeName: string, gridMask: number[][],
 *            worms: Array<{ id: number, color: string,
 *                           segments: Array<{ x: number, y: number }>,
 *                           direction: { x: number, y: number }, order: number,
 *                           pairId: number|null, frozen: boolean,
 *                           sleepMoves: number, initialSleepMoves: number,
 *                           keyId: number|null, lockId: number|null,
 *                           lockColor: string|null }> }}
 */
export function generateLevel(levelNumber) {
  const index = clampLevel(levelNumber);
  const cached = levelCache.get(index);
  if (cached) return cached;

  const config = configForLevel(index);
  // у больших уровней свои лимиты: генерация идёт быстро и не упирается в чужие пороги
  const attempts = config.attempts || MAX_LAYOUT_ATTEMPTS;
  const peelTries = config.peelTries || MAX_PEEL_TRIES;
  const goodEnough = typeof config.goodEnough === 'number' ? config.goodEnough : GOOD_ENOUGH_SCORE;
  const pairsWanted = pairGoalFor(index, config.mechanics);
  const locksWanted = keyLockGoalFor(index, config.mechanics);
  // Босс-уровни (10, 20, 30, ...) спавнят змеек только внутри маски силуэта,
  // растянутой до сетки этого уровня
  let bossMask = config.isBoss ? buildBossMask(index, config.size) : null;
  // страховка: если маска не совпала по размеру с сеткой — уровень играется как обычный
  if (bossMask && (bossMask.length !== config.size
    || bossMask.some((row) => row.length !== config.size))) {
    bossMask = null;
  }
  let best = null;
  let pairFallback = null;   // нарезка без нужного числа пар — запасной вариант
  let lockFallback = null;   // нарезка без нужного числа замков — запасной вариант
  let pairTries = 0;         // сколько нарезок уже отбросили из-за нехватки пар

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    for (let peelTry = 0; peelTry < peelTries; peelTry += 1) {
      const random = createRandom(makeSeed(index, attempt * peelTries + peelTry));
      const packed = packKnot(config, random, bossMask);
      if (!packed) continue;

      const level = toLevel(index, config.name, packed, config);
      // страховка: уровень обязан быть проходимым
      if (!isSolvable(level)) continue;

      // с 6-го уровня нужны пары связанных змеек с чистыми выходами
      if (pairsWanted > 0) {
        const pairs = countPairs(level);
        if (pairs < pairsWanted) {
          if (!pairFallback || pairs > pairFallback.pairs) pairFallback = { level, pairs };
          pairTries += 1;
          if (pairTries >= PAIR_SEARCH_LIMIT) break;
          continue;
        }
      }

      // с 15-го уровня нужны пары «Ключ + Замок» в нужном количестве
      if (locksWanted > 0) {
        const locks = countKeyLocks(level);
        if (locks < locksWanted) {
          if (!lockFallback || locks > lockFallback.locks) lockFallback = { level, locks };
          continue;
        }
      }

      const stats = analyzeLevel(level, packed.cells);
      if (stats.exits < 1) continue;   // некуда ходить — такой уровень не берём

      const score = scoreLevel(stats);
      if (!best || score > best.score) best = { level, score };
      break;                           // нарезка разобралась — этот seed больше не нужен
    }

    if (best && best.score >= goodEnough) break;
    if (pairTries >= PAIR_SEARCH_LIMIT) break;
  }

  const level = best
    ? best.level
    : (pairFallback
      ? pairFallback.level
      : (lockFallback ? lockFallback.level : buildFallbackLevel(index, config)));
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

/* ---------- «Уровень дня» и «Пробный сложный уровень» ---------- */

/**
 * Seed из календарной даты: 13 декабря 2026 → 20261213.
 * Один и тот же весь день, сам меняется в полночь.
 */
export function dateSeedFor(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return Number(`${year}${month}${day}`);
}

/** Уровень дня на одну дату генерируется один раз за сессию. */
const dailyCache = new Map();

/** Считает змейки, подходящие под условие (для проверки механик). */
function countWorms(worms, predicate) {
  let total = 0;
  for (let i = 0; i < worms.length; i += 1) {
    if (predicate(worms[i])) total += 1;
  }
  return total;
}

/**
 * Настройка испытания: большое поле (19x19 или 20x20), 65–75 длинных змеек
 * и все механики сразу — 3 пары, 6–8 ледяных, 4–5 спящих, 2 «Ключ + Замок».
 * Значения внутри диапазонов выбираются от seed, поэтому уровень дня всегда
 * один и тот же, а пробные уровни каждый раз новые.
 */
function dailyConfigFor(seed) {
  const random = createRandom(seed >>> 0);
  const size = random() < 0.5 ? 19 : 20;
  return {
    name: 'Уровень дня',
    size,
    minLen: 3,
    maxLen: 9,
    targetWorms: 65 + Math.floor(random() * 11),     // 65–75
    fillMin: 0.93,
    fillMax: 0.96,
    fillCap: 0.97,
    attempts: 12,
    peelTries: 2,
    goodEnough: 0,
    mechanics: {
      pairs: 3,
      frozen: 6 + Math.floor(random() * 3),          // 6–8
      sleep: 4 + Math.floor(random() * 2),           // 4–5
      sleepMovesCap: 3,
      keys: 2,
    },
  };
}

/** Собирает один сложный уровень по seed и проверяет, что в нём есть все механики. */
function buildSpecialLevel(seed, isPractice) {
  const config = dailyConfigFor(seed);
  config.name = isPractice ? 'Пробный уровень' : 'Уровень дня';
  // псевдо-номер: включает полную палитру и сон до 3 ходов (как на 20+ уровнях)
  const levelNumber = 25;
  const mechanics = config.mechanics;

  let best = null;
  let bestFit = -1;
  let fallback = null;

  for (let attempt = 0; attempt < config.attempts; attempt += 1) {
    for (let peelTry = 0; peelTry < config.peelTries; peelTry += 1) {
      const attemptSeed = (seed + attempt * 7919 + peelTry * 104729) >>> 0;
      const random = createRandom(attemptSeed);
      const packed = packKnot(config, random, null);
      if (!packed) continue;

      const level = toLevel(levelNumber, config.name, packed, config);
      if (!isSolvable(level)) continue;

      const stats = analyzeLevel(level, packed.cells);
      if (stats.exits < 1) continue;          // некуда ходить — не берём
      if (!fallback) fallback = level;

      const pairs = countPairs(level);
      const locks = countKeyLocks(level);
      const frozen = countWorms(level.worms, (worm) => worm.frozen);
      const sleeping = countWorms(level.worms, (worm) => Math.max(0, Math.floor(Number(worm.sleepMoves) || 0)) > 0);

      let fit = 0;
      if (pairs >= mechanics.pairs) fit += 1;
      if (locks >= mechanics.keys) fit += 1;
      if (frozen >= 6) fit += 1;
      if (sleeping >= 4) fit += 1;

      if (fit > bestFit) {
        best = level;
        bestFit = fit;
      }
      if (fit >= 4) break;                    // все механики на месте
    }
    if (bestFit >= 4) break;
    // если несколько попыток подряд не набрали механик — хватит жечь время
    if (attempt >= 6 && best) break;
  }

  const level = best || fallback || buildFallbackLevel(levelNumber, config);

  return Object.assign({}, level, {
    shapeName: config.name,
    dailySeed: seed,
    isDaily: !isPractice,
    isPractice: !!isPractice,
  });
}

/**
 * «Уровень дня» (isPractice = false): один и тот же уровень на всю календарную
 * дату dateSeed (по умолчанию — сегодня).
 * «Пробный сложный уровень» (isPractice = true): каждый запуск — новый seed.
 * @param {number} [dateSeed] seed вида YYYYMMDD
 * @param {boolean} [isPractice] пробный режим
 * @returns {object} готовый уровень для игры
 */
export function getDailyLevel(dateSeed, isPractice = false) {
  if (isPractice) {
    const seed = (Math.random() * 0x7fffffff) >>> 0;
    return buildSpecialLevel(seed, true);
  }

  const raw = Math.floor(Number(dateSeed));
  const seed = Number.isFinite(raw) && raw > 0 ? raw : dateSeedFor(new Date());
  const cached = dailyCache.get(seed);
  if (cached) return cached;

  const level = buildSpecialLevel(seed, false);
  dailyCache.set(seed, level);
  return level;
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

  // «Парные змейки»: соседние по очереди змейки не должны держать выход друг другу
  const pairs = new Map();
  for (let i = 0; i < level.worms.length; i += 1) {
    const worm = level.worms[i];
    if (worm.pairId === null || worm.pairId === undefined) continue;
    if (!pairs.has(worm.pairId)) pairs.set(worm.pairId, []);
    pairs.get(worm.pairId).push(worm);
  }
  for (const group of pairs.values()) {
    if (group.length !== 2) return false;
    const orderA = typeof group[0].order === 'number' ? group[0].order : 0;
    const orderB = typeof group[1].order === 'number' ? group[1].order : 0;
    if (Math.abs(orderA - orderB) !== 1) return false;   // только соседние по разборке
    if (!isPairSafe(group[0], group[1], cols, rows)) return false;
  }

  // «Ледяные змейки»: лёд обязан быть раскалываемым.
  // У каждой замороженной должна быть соседка, уползающая раньше (order меньше),
  // и парных змеек не морозим.
  const touch = buildTouchMap(level.worms, cols, rows);
  for (let i = 0; i < level.worms.length; i += 1) {
    const worm = level.worms[i];
    if (!worm.frozen) continue;
    if (worm.pairId !== null && worm.pairId !== undefined) return false;
    const order = typeof worm.order === 'number' ? worm.order : i;
    let earlier = false;
    touch[i].forEach((other) => {
      const otherWorm = level.worms[other];
      const otherOrder = otherWorm && typeof otherWorm.order === 'number' ? otherWorm.order : other;
      if (otherOrder < order) earlier = true;
    });
    if (!earlier) return false;
  }

  // «Спящие змейки»: к моменту своей очереди змейка обязана успеть проснуться.
  // Будить её могут только змейки ЕЁ цвета, поэтому считаем, сколько одноцветных
  // змеек уходит раньше (order меньше): их должно быть не меньше sleepMoves.
  const sleepQueue = level.worms.slice().sort((a, b) => {
    const orderA = typeof a.order === 'number' ? a.order : 0;
    const orderB = typeof b.order === 'number' ? b.order : 0;
    return orderA - orderB;
  });
  const earlierByColor = new Map();
  for (let i = 0; i < sleepQueue.length; i += 1) {
    const worm = sleepQueue[i];
    const earlierSameColorCount = earlierByColor.get(worm.color) || 0;
    earlierByColor.set(worm.color, earlierSameColorCount + 1);
    const moves = Math.max(0, Math.floor(Number(worm.sleepMoves) || 0));
    if (moves <= 0) continue;
    if (worm.frozen) return false;                                       // сон и лёд не совмещаем
    if (worm.pairId !== null && worm.pairId !== undefined) return false;  // парные не спят
    if (earlierSameColorCount < moves) return false;   // не хватит одноцветных для пробуждения
  }

  // «Ключ и Замок»: у каждого замка есть ключ той же расцветки, и этот ключ
  // уходит СТРОГО раньше замка (иначе уровень можно заблокировать).
  // Ключ и замок — только обычные свободные змейки (механики не наслаиваются).
  const keyByLock = new Map();
  const lockByKey = new Map();
  for (let i = 0; i < level.worms.length; i += 1) {
    const worm = level.worms[i];
    const keyId = toLockId(worm.keyId);
    const lockId = toLockId(worm.lockId);
    if (keyId !== null) {
      if (keyId === lockId) return false;             // и ключ, и замок на одной змейке
      if (!isPlainWorm(worm)) return false;
      if (lockByKey.has(keyId)) return false;         // два ключа с одним номером
      lockByKey.set(keyId, worm);
    }
    if (lockId !== null) {
      if (!isPlainWorm(worm)) return false;
      if (keyByLock.has(lockId)) return false;        // два замка с одним номером
      keyByLock.set(lockId, worm);
    }
  }
  if (keyByLock.size !== lockByKey.size) return false;
  for (const entry of keyByLock) {
    const keyWorm = lockByKey.get(entry[0]);
    const lockWorm = entry[1];
    if (!keyWorm) return false;
    const keyOrder = typeof keyWorm.order === 'number' ? keyWorm.order : 0;
    const lockOrder = typeof lockWorm.order === 'number' ? lockWorm.order : 0;
    if (keyOrder >= lockOrder) return false;          // ключ обязан уходить раньше
    if (keyWorm.lockColor !== lockWorm.lockColor) return false;
  }

  return true;
}

export default {
  TOTAL_LEVELS,
  generateLevel,
  getLevel,
  getDailyLevel,
  dateSeedFor,
  isSolvable,
  getShapeName,
  WORM_COLORS,
  KEY_LOCK_COLORS,
  SHAPE_COUNT,
  LEVEL_SHAPES,
  LEVELS,
};


