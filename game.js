const boardCanvas = document.getElementById('boardCanvas');
const boardCtx = boardCanvas.getContext('2d');
const holdCanvas = document.getElementById('holdCanvas');
const holdCtx = holdCanvas.getContext('2d');
const nextCanvas = document.getElementById('nextCanvas');
const nextCtx = nextCanvas.getContext('2d');

const scoreEl = document.getElementById('score');
const bestScoreEl = document.getElementById('bestScore');
const linesEl = document.getElementById('lines');
const levelEl = document.getElementById('level');
const comboBanner = document.getElementById('comboBanner');
const pauseBtn = document.getElementById('pauseBtn');
const restartBtn = document.getElementById('restartBtn');
const stageOverlay = document.getElementById('stageOverlay');
const overlayTitle = document.getElementById('overlayTitle');
const overlaySub = document.getElementById('overlaySub');
const overlayAction = document.getElementById('overlayAction');
const themeToggle = document.getElementById('themeToggle');
const soundToggle = document.getElementById('soundToggle');

const COLS = 10;
const ROWS = 20;
const CELL = 30;
const BOARD_W = COLS * CELL;
const BOARD_H = ROWS * CELL;
const LINE_SCORES = [0, 100, 300, 500, 800];
const CLEAR_LABELS = ['', 'SINGLE', 'DOUBLE', 'TRIPLE', 'TETRIS'];

// I, O, T, S, Z, J, L
const SHAPES = [
  [
    [0, 0, 0, 0],
    [1, 1, 1, 1],
    [0, 0, 0, 0],
    [0, 0, 0, 0]
  ],
  [
    [1, 1],
    [1, 1]
  ],
  [
    [0, 1, 0],
    [1, 1, 1],
    [0, 0, 0]
  ],
  [
    [0, 1, 1],
    [1, 1, 0],
    [0, 0, 0]
  ],
  [
    [1, 1, 0],
    [0, 1, 1],
    [0, 0, 0]
  ],
  [
    [1, 0, 0],
    [1, 1, 1],
    [0, 0, 0]
  ],
  [
    [0, 0, 1],
    [1, 1, 1],
    [0, 0, 0]
  ]
];

// 克制高辨识度工业色板（深/浅底均清晰区分，以暖橙为核心锚点）
const PIECE_COLORS_DARK = [
  '#7dd3fc', // I
  '#fbbf24', // O
  '#c4b5fd', // T
  '#86efac', // S
  '#f87171', // Z
  '#93c5fd', // J
  '#f07d3a'  // L (主暖橙)
];

const PIECE_COLORS_LIGHT = [
  '#0284c7', // I
  '#ca8a04', // O
  '#7c3aed', // T
  '#16a34a', // S
  '#dc2626', // Z
  '#2563eb', // J
  '#c84b11'  // L (沉稳橙)
];

const DAS_MS = 155;
const ARR_MS = 48;
const SOFT_MS = 45;
const LOCK_DELAY_MS = 450;

let board = [];
let bag = [];
let nextQueue = [];
let holdIdx = -1;
let holdLocked = false;
let piece = null;
let score = 0;
let lines = 0;
let combo = -1;
let state = 'ready'; // ready | playing | paused | over
let dropAccum = 0;
let lockAccum = 0;
let flashRows = [];
let flashTimer = 0;
let lastFrame = 0;
let soundEnabled = true;
let audioCtx = null;

// 按键按住状态（DAS/ARR）
const keysDown = { left: false, right: false, down: false };
let hDir = 0;
let dasTimer = 0;
let arrTimer = 0;
let softTimer = 0;

/* ===========================
   深浅色主题同步
   =========================== */
const root = document.documentElement;
function syncThemeLabel() {
  const isLight = root.dataset.theme === 'light';
  themeToggle.textContent = isLight ? '深色模式' : '浅色模式';
}
syncThemeLabel();

themeToggle.addEventListener('click', () => {
  const isLight = root.dataset.theme !== 'light';
  if (isLight) {
    root.dataset.theme = 'light';
  } else {
    delete root.dataset.theme;
  }
  syncThemeLabel();
  try {
    localStorage.setItem('theme', isLight ? 'light' : 'dark');
  } catch {
    // 忽略存储限制
  }
  renderAll();
});

/* ===========================
   轻盈 Web Audio 合成音效
   =========================== */
function playTone(freq, duration = 0.05, type = 'triangle', gain = 0.045) {
  if (!soundEnabled) return;
  try {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    g.gain.setValueAtTime(gain, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + duration);
    osc.connect(g);
    g.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch {
    // 忽略音频限制
  }
}

soundToggle.addEventListener('click', () => {
  soundEnabled = !soundEnabled;
  soundToggle.setAttribute('aria-pressed', String(soundEnabled));
  soundToggle.textContent = soundEnabled ? '音效：开' : '音效：关';
});

/* ===========================
   HiDPI 画布配置
   =========================== */
function setupCanvas(canvas, ctx, w, h) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function setupAllCanvases() {
  setupCanvas(boardCanvas, boardCtx, BOARD_W, BOARD_H);
  setupCanvas(holdCanvas, holdCtx, 112, 72);
  setupCanvas(nextCanvas, nextCtx, 112, 212);
}
setupAllCanvases();
window.addEventListener('resize', () => {
  setupAllCanvases();
  renderAll();
});

/* ===========================
   最高分持久化
   =========================== */
function getBestScore() {
  try {
    return Number(localStorage.getItem('tetris_best_score') || '0') || 0;
  } catch {
    return 0;
  }
}

function saveBestScore(val) {
  try {
    localStorage.setItem('tetris_best_score', String(val));
  } catch {
    // 忽略存储限制
  }
}

/* ===========================
   7-Bag 随机算法与矩阵旋转
   =========================== */
function refillBag() {
  const nextBag = [0, 1, 2, 3, 4, 5, 6];
  for (let i = nextBag.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [nextBag[i], nextBag[j]] = [nextBag[j], nextBag[i]];
  }
  bag.push(...nextBag);
}

function pullPieceIdx() {
  if (bag.length === 0) refillBag();
  return bag.shift();
}

function cloneShape(m) {
  return m.map(row => row.slice());
}

function rotateMatrix(m, dir = 1) {
  const n = m.length;
  const out = Array.from({ length: n }, () => Array(n).fill(0));
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (dir === 1) out[c][n - 1 - r] = m[r][c];
      else out[n - 1 - c][r] = m[r][c];
    }
  }
  return out;
}

function getLevel() {
  return Math.floor(lines / 10) + 1;
}

function getDropInterval() {
  return Math.max(920 - (getLevel() - 1) * 82, 95);
}

function canPlace(shape, px, py) {
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const bx = px + c;
      const by = py + r;
      if (bx < 0 || bx >= COLS || by >= ROWS) return false;
      if (by >= 0 && board[by][bx] !== -1) return false;
    }
  }
  return true;
}

function getGhostY() {
  let gy = piece.y;
  while (canPlace(piece.shape, piece.x, gy + 1)) gy++;
  return gy;
}

function syncHUD() {
  scoreEl.textContent = String(score);
  linesEl.textContent = String(lines);
  levelEl.textContent = String(getLevel());
  if (score > getBestScore()) {
    saveBestScore(score);
  }
  bestScoreEl.textContent = String(getBestScore());
}

function showOverlay(title, sub, btnLabel) {
  overlayTitle.textContent = title;
  overlaySub.textContent = sub;
  overlayAction.textContent = btnLabel;
  stageOverlay.hidden = false;
}

function hideOverlay() {
  stageOverlay.hidden = true;
}

function spawnFromIdx(idx) {
  const shape = cloneShape(SHAPES[idx]);
  piece = {
    idx,
    shape,
    x: Math.floor((COLS - shape[0].length) / 2),
    y: idx === 0 ? -1 : 0
  };
  dropAccum = 0;
  lockAccum = 0;
  if (!canPlace(piece.shape, piece.x, piece.y)) {
    // 尝试再抬高一格兜底
    if (canPlace(piece.shape, piece.x, piece.y - 1)) {
      piece.y -= 1;
    } else {
      gameOver();
    }
  }
}

function spawnNext() {
  while (nextQueue.length < 4) {
    nextQueue.push(pullPieceIdx());
  }
  const idx = nextQueue.shift();
  nextQueue.push(pullPieceIdx());
  holdLocked = false;
  spawnFromIdx(idx);
  drawNext();
  drawHold();
}

function resetGame() {
  board = Array.from({ length: ROWS }, () => Array(COLS).fill(-1));
  bag = [];
  nextQueue = [];
  holdIdx = -1;
  holdLocked = false;
  piece = null;
  score = 0;
  lines = 0;
  combo = -1;
  flashRows = [];
  flashTimer = 0;
  state = 'ready';
  comboBanner.textContent = '';
  pauseBtn.disabled = true;
  pauseBtn.textContent = '暂停';

  while (nextQueue.length < 3) {
    nextQueue.push(pullPieceIdx());
  }
  syncHUD();
  showOverlay('准备开始', '按 Enter 开始 · 方向键移动与旋转 · 空格硬降', '开始游戏');
  renderAll();
}

function startGame() {
  if (state === 'playing') return;
  if (state === 'over' || state === 'ready') {
    if (state === 'over') resetGame();
    state = 'playing';
    spawnNext();
  } else if (state === 'paused') {
    state = 'playing';
  }
  pauseBtn.disabled = false;
  pauseBtn.textContent = '暂停';
  hideOverlay();
  lastFrame = performance.now();
  playTone(500, 0.05);
}

function togglePause() {
  if (state === 'playing') {
    state = 'paused';
    pauseBtn.textContent = '继续';
    showOverlay('已暂停', '按 P 继续游戏', '继续游戏');
  } else if (state === 'paused') {
    state = 'playing';
    pauseBtn.textContent = '暂停';
    hideOverlay();
    lastFrame = performance.now();
  }
}

function gameOver() {
  state = 'over';
  pauseBtn.disabled = true;
  pauseBtn.textContent = '暂停';
  syncHUD();
  playTone(170, 0.2, 'sawtooth', 0.045);
  showOverlay('游戏结束', `本局得分 ${score} · 消行 ${lines} · 按 R 或 Enter 重开`, '再来一局');
}

/* ===========================
   操作动作（移动 / 旋转 / 暂存 / 软硬降）
   =========================== */
function moveHorizontal(dx) {
  if (state !== 'playing' || !piece) return false;
  if (canPlace(piece.shape, piece.x + dx, piece.y)) {
    piece.x += dx;
    lockAccum = Math.max(0, lockAccum - 160);
    playTone(260, 0.025, 'sine', 0.02);
    return true;
  }
  return false;
}

function rotatePiece(dir = 1) {
  if (state !== 'playing' || !piece) return;
  const rotated = rotateMatrix(piece.shape, dir);
  const kicks = piece.idx === 0
    ? [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1]]
    : [[0, 0], [-1, 0], [1, 0], [0, -1], [-1, -1], [1, -1], [-2, 0], [2, 0]];

  for (const [kx, ky] of kicks) {
    if (canPlace(rotated, piece.x + kx, piece.y + ky)) {
      piece.shape = rotated;
      piece.x += kx;
      piece.y += ky;
      lockAccum = Math.max(0, lockAccum - 180);
      playTone(420, 0.035, 'triangle', 0.03);
      return;
    }
  }
}

function holdPiece() {
  if (state !== 'playing' || !piece || holdLocked) return;
  const currentIdx = piece.idx;
  if (holdIdx === -1) {
    holdIdx = currentIdx;
    spawnNext();
  } else {
    const swapIdx = holdIdx;
    holdIdx = currentIdx;
    spawnFromIdx(swapIdx);
  }
  holdLocked = true;
  playTone(360, 0.045, 'triangle', 0.035);
  drawHold();
}

function softDrop() {
  if (state !== 'playing' || !piece) return;
  if (canPlace(piece.shape, piece.x, piece.y + 1)) {
    piece.y += 1;
    score += 1;
    dropAccum = 0;
    syncHUD();
  }
}

function hardDrop() {
  if (state !== 'playing' || !piece) return;
  let dist = 0;
  while (canPlace(piece.shape, piece.x, piece.y + 1)) {
    piece.y += 1;
    dist++;
  }
  score += dist * 2;
  playTone(190, 0.055, 'triangle', 0.055);
  syncHUD();
  lockPiece();
}

function lockPiece() {
  if (!piece) return;
  const { shape, x, y, idx } = piece;
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (shape[r][c] && y + r >= 0 && y + r < ROWS) {
        board[y + r][x + c] = idx;
      }
    }
  }

  // 检测满行
  const full = [];
  for (let r = 0; r < ROWS; r++) {
    if (board[r].every(v => v !== -1)) full.push(r);
  }

  if (full.length > 0) {
    flashRows = full;
    flashTimer = 140;
    piece = null;
    playTone(540 + full.length * 90, 0.11, 'triangle', 0.06);
  } else {
    combo = -1;
    comboBanner.textContent = '';
    spawnNext();
  }
}

function finalizeClear() {
  const cleared = flashRows.length;
  for (const r of flashRows) {
    board.splice(r, 1);
    board.unshift(Array(COLS).fill(-1));
  }
  flashRows = [];

  lines += cleared;
  combo += 1;
  const base = LINE_SCORES[cleared] * getLevel();
  const comboBonus = combo > 0 ? combo * 50 * getLevel() : 0;
  score += base + comboBonus;

  const label = CLEAR_LABELS[cleared] || `${cleared} LINES`;
  comboBanner.textContent = combo > 0 ? `${label} · ${combo + 1} COMBO (+${base + comboBonus})` : `${label} (+${base})`;

  syncHUD();
  spawnNext();
}

/* ===========================
   渲染逻辑
   =========================== */
function getThemeColors() {
  const isLight = root.dataset.theme === 'light';
  return {
    isLight,
    boardBg: isLight ? '#f1f1f3' : '#0f0f11',
    panelBg: isLight ? '#fafafa' : '#18181b',
    grid: isLight ? 'rgba(17, 17, 19, 0.06)' : 'rgba(255, 255, 255, 0.045)',
    ghostStroke: isLight ? 'rgba(17, 17, 19, 0.28)' : 'rgba(255, 255, 255, 0.28)',
    flash: isLight ? '#c84b11' : '#f07d3a',
    pieces: isLight ? PIECE_COLORS_LIGHT : PIECE_COLORS_DARK
  };
}

function drawBlock(ctx, x, y, size, color, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x + 1.5, y + 1.5, size - 3, size - 3, 3);
  ctx.fill();

  // 顶部极细高光，提升几何块体层次
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.fillRect(x + 3, y + 2.5, size - 6, 2.5);
  ctx.restore();
}

function drawMiniPiece(ctx, idx, cx, cy, size, dimmed = false) {
  if (idx < 0) return;
  const shape = SHAPES[idx];
  const theme = getThemeColors();
  // 计算实际包围盒使预览严格居中
  let minR = 99, maxR = -1, minC = 99, maxC = -1;
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (shape[r][c]) {
        minR = Math.min(minR, r);
        maxR = Math.max(maxR, r);
        minC = Math.min(minC, c);
        maxC = Math.max(maxC, c);
      }
    }
  }
  const pw = (maxC - minC + 1) * size;
  const ph = (maxR - minR + 1) * size;
  const ox = cx - pw / 2 - minC * size;
  const oy = cy - ph / 2 - minR * size;

  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (shape[r][c]) {
        drawBlock(ctx, ox + c * size, oy + r * size, size, theme.pieces[idx], dimmed ? 0.38 : 1);
      }
    }
  }
}

function drawHold() {
  const theme = getThemeColors();
  holdCtx.fillStyle = theme.panelBg;
  holdCtx.fillRect(0, 0, 112, 72);
  drawMiniPiece(holdCtx, holdIdx, 56, 36, 20, holdLocked);
}

function drawNext() {
  const theme = getThemeColors();
  nextCtx.fillStyle = theme.panelBg;
  nextCtx.fillRect(0, 0, 112, 212);
  for (let i = 0; i < 3; i++) {
    const idx = nextQueue[i];
    if (idx !== undefined) {
      drawMiniPiece(nextCtx, idx, 56, 36 + i * 70, 20, false);
    }
  }
}

function drawBoard() {
  const theme = getThemeColors();
  boardCtx.fillStyle = theme.boardBg;
  boardCtx.fillRect(0, 0, BOARD_W, BOARD_H);

  // 极细网格线
  boardCtx.strokeStyle = theme.grid;
  boardCtx.lineWidth = 1;
  boardCtx.beginPath();
  for (let c = 1; c < COLS; c++) {
    boardCtx.moveTo(c * CELL + 0.5, 0);
    boardCtx.lineTo(c * CELL + 0.5, BOARD_H);
  }
  for (let r = 1; r < ROWS; r++) {
    boardCtx.moveTo(0, r * CELL + 0.5);
    boardCtx.lineTo(BOARD_W, r * CELL + 0.5);
  }
  boardCtx.stroke();

  // 已固定方块
  for (let r = 0; r < ROWS; r++) {
    const isFlashing = flashRows.includes(r);
    for (let c = 0; c < COLS; c++) {
      const v = board[r][c];
      if (v !== -1) {
        drawBlock(boardCtx, c * CELL, r * CELL, CELL, isFlashing ? theme.flash : theme.pieces[v], 1);
      }
    }
  }

  // 幽灵投影与当前方块
  if (piece && (state === 'playing' || state === 'paused')) {
    const gy = getGhostY();
    if (gy > piece.y) {
      boardCtx.save();
      boardCtx.strokeStyle = theme.ghostStroke;
      boardCtx.lineWidth = 1.5;
      for (let r = 0; r < piece.shape.length; r++) {
        for (let c = 0; c < piece.shape[r].length; c++) {
          if (piece.shape[r][c] && gy + r >= 0) {
            boardCtx.strokeRect(
              (piece.x + c) * CELL + 2.5,
              (gy + r) * CELL + 2.5,
              CELL - 5,
              CELL - 5
            );
          }
        }
      }
      boardCtx.restore();
    }

    for (let r = 0; r < piece.shape.length; r++) {
      for (let c = 0; c < piece.shape[r].length; c++) {
        if (piece.shape[r][c] && piece.y + r >= 0) {
          drawBlock(boardCtx, (piece.x + c) * CELL, (piece.y + r) * CELL, CELL, theme.pieces[piece.idx], 1);
        }
      }
    }
  }
}

function renderAll() {
  drawBoard();
  drawHold();
  drawNext();
}

/* ===========================
   主帧循环（60fps）
   =========================== */
function tick(now) {
  const dt = Math.min(now - lastFrame, 50);
  lastFrame = now;

  if (state === 'playing') {
    if (flashTimer > 0) {
      flashTimer -= dt;
      if (flashTimer <= 0) {
        finalizeClear();
      }
    } else if (piece) {
      // DAS/ARR 水平连续移动
      if (hDir !== 0) {
        dasTimer += dt;
        if (dasTimer >= DAS_MS) {
          arrTimer += dt;
          while (arrTimer >= ARR_MS) {
            moveHorizontal(hDir);
            arrTimer -= ARR_MS;
          }
        }
      }

      // 软降连续下移
      if (keysDown.down) {
        softTimer += dt;
        while (softTimer >= SOFT_MS) {
          softDrop();
          softTimer -= SOFT_MS;
        }
      }

      // 自动下落与落地锁定延迟（Lock Delay）
      const grounded = !canPlace(piece.shape, piece.x, piece.y + 1);
      if (grounded) {
        lockAccum += dt;
        if (lockAccum >= LOCK_DELAY_MS) {
          lockPiece();
        }
      } else {
        lockAccum = 0;
        dropAccum += dt;
        const interval = getDropInterval();
        if (dropAccum >= interval) {
          dropAccum -= interval;
          piece.y += 1;
        }
      }
    }
  }

  drawBoard();
  requestAnimationFrame(tick);
}

/* ===========================
   键盘与触控交互
   =========================== */
window.addEventListener('keydown', event => {
  const key = event.key.toLowerCase();
  if (['arrowleft', 'arrowright', 'arrowdown', 'arrowup', ' '].includes(key)) {
    event.preventDefault();
  }
  if (event.repeat) return;

  if (key === 'enter') {
    if (state === 'ready' || state === 'over') startGame();
    else if (state === 'paused') togglePause();
    return;
  }

  if (key === 'p') {
    togglePause();
    return;
  }

  if (key === 'r') {
    resetGame();
    startGame();
    return;
  }

  if (state !== 'playing') return;

  if (key === 'arrowleft' || key === 'a') {
    keysDown.left = true;
    hDir = -1;
    dasTimer = 0;
    arrTimer = 0;
    moveHorizontal(-1);
  } else if (key === 'arrowright' || key === 'd') {
    keysDown.right = true;
    hDir = 1;
    dasTimer = 0;
    arrTimer = 0;
    moveHorizontal(1);
  } else if (key === 'arrowdown' || key === 's') {
    keysDown.down = true;
    softTimer = 0;
    softDrop();
  } else if (key === 'arrowup' || key === 'w' || key === 'x') {
    rotatePiece(1);
  } else if (key === 'z') {
    rotatePiece(-1);
  } else if (key === ' ') {
    hardDrop();
  } else if (key === 'c' || key === 'shift') {
    holdPiece();
  }
});

window.addEventListener('keyup', event => {
  const key = event.key.toLowerCase();
  if (key === 'arrowleft' || key === 'a') {
    keysDown.left = false;
    hDir = keysDown.right ? 1 : 0;
    dasTimer = 0;
  } else if (key === 'arrowright' || key === 'd') {
    keysDown.right = false;
    hDir = keysDown.left ? -1 : 0;
    dasTimer = 0;
  } else if (key === 'arrowdown' || key === 's') {
    keysDown.down = false;
  }
});

// 移动端触控按钮
document.querySelectorAll('.touch-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    if (state === 'ready') startGame();
    if (state !== 'playing') return;
    const act = btn.dataset.action;
    if (act === 'left') moveHorizontal(-1);
    else if (act === 'right') moveHorizontal(1);
    else if (act === 'rotate') rotatePiece(1);
    else if (act === 'hold') holdPiece();
    else if (act === 'soft') softDrop();
    else if (act === 'hard') hardDrop();
  });
});

overlayAction.addEventListener('click', () => {
  if (state === 'paused') togglePause();
  else startGame();
});
pauseBtn.addEventListener('click', togglePause);
restartBtn.addEventListener('click', () => {
  resetGame();
  startGame();
});

// 按钮 3D 方向倾斜微动效（与主页统一）
if (window.matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) {
  let activeBtn = null;
  const clear = el => {
    if (!el) return;
    el.classList.remove('is-tilting');
    el.style.removeProperty('--rx');
    el.style.removeProperty('--ry');
  };
  document.addEventListener('pointermove', e => {
    const btn = e.target instanceof Element ? e.target.closest('.ctrl-btn:not(:disabled)') : null;
    if (activeBtn && activeBtn !== btn) clear(activeBtn);
    activeBtn = btn;
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const px = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const py = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    btn.classList.add('is-tilting');
    btn.style.setProperty('--rx', `${((0.5 - py) * 10).toFixed(2)}deg`);
    btn.style.setProperty('--ry', `${((px - 0.5) * 10).toFixed(2)}deg`);
  });
  document.addEventListener('pointerleave', () => { clear(activeBtn); activeBtn = null; });
}

resetGame();
lastFrame = performance.now();
requestAnimationFrame(tick);
