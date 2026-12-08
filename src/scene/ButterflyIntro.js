// ButterflyIntro.js
// 开场动画：礼物盒 → 粒子赛博蝴蝶（BIO-SCAN HUD）→ 飞行 → 爆炸成 5 只小蝴蝶
// → 化作金蓝粒子螺旋汇聚 → 淡出，衔接圣诞树的螺旋生长开场。
// 参考的是抖音作者宁缺毋滥的赛博蝴蝶 HUD 样式；视频里蝴蝶只原地扇动、
// 拆解重组，没有飞出画面也没有炸成更多蝴蝶——“飞几下”和“炸成 5 只小蝴蝶”
// 是用户自己的新要求，按用户说的做。
import * as THREE from 'three';

export const PHASES = {
  GIFT: 'gift',
  OPENING: 'opening',
  SCAN: 'scan',
  FLIGHT: 'flight',
  BURST: 'burst',
  CONVERGE: 'converge',
  FADE: 'fade',
  DONE: 'done',
};

// 过渡动画（开盒/爆炸/汇聚/淡出）保留短时长；SCAN 和 FLIGHT 是无限等待阶段，
// 只等用户点下一步按钮才推进，不再自动倒计时。
export const PHASE_DURATIONS = {
  [PHASES.OPENING]: 0.9,
  [PHASES.SCAN]: Infinity,
  [PHASES.FLIGHT]: Infinity,
  [PHASES.BURST]: 1.6,
  [PHASES.CONVERGE]: 1.8,
  [PHASES.FADE]: 1.0,
};

export const REDUCED_DURATIONS = {
  ...PHASE_DURATIONS,
  [PHASES.SCAN]: Infinity,
  [PHASES.FLIGHT]: Infinity,
  [PHASES.BURST]: 0.8,
  [PHASES.CONVERGE]: 0.9,
  [PHASES.FADE]: 0.7,
};

// SCAN 百分比只是一个展示进度：约 5 秒匀速涨到 100% 后停在 100%，不等它跳阶段
export const SCAN_RAMP_SECONDS = 5;

// HUD 追踪点：P1 翅尖区 L / P2 翅脉区 L / P3 红斑区 R / P4 红斑区 L /
// P5 身体中心 / P6 翅脉区 R / P7 翅尖。anchor 为蝴蝶局部坐标（身体沿 +Y，翅展沿 ±X）。
export const TRACK_POINTS = [
  { id: 'P1', label: '翅尖区 L', anchor: [-1.52, 0.92, 0] },
  { id: 'P2', label: '翅脉区 L', anchor: [-1.05, 0.55, 0] },
  { id: 'P3', label: '红斑区 R', anchor: [0.85, 0.55, 0] },
  { id: 'P4', label: '红斑区 L', anchor: [-0.85, 0.55, 0] },
  { id: 'P5', label: '身体中心', anchor: [0, 0.55, 0] },
  { id: 'P6', label: '翅脉区 R', anchor: [1.05, 0.55, 0] },
  { id: 'P7', label: '翅尖', anchor: [1.52, 0.92, 0] },
];

export const MODE_BAR = [
  { id: '01', en: 'FORM', zh: '形态' },
  { id: '02', en: 'DECONSTRUCT', zh: '拆解' },
  { id: '03', en: 'TRACK POINT', zh: '追踪点' },
  { id: '04', en: 'PARTICLES', zh: '粒子' },
  { id: '05', en: 'GRID', zh: '网格' },
  { id: '06', en: 'DATA LAYER', zh: '数据标记' },
];

// 各阶段高亮的模式栏
export const PHASE_MODE = {
  [PHASES.GIFT]: '01',
  [PHASES.OPENING]: '01',
  [PHASES.SCAN]: '02',
  [PHASES.FLIGHT]: '01',
  [PHASES.BURST]: '04',
  [PHASES.CONVERGE]: '05',
  [PHASES.FADE]: '06',
};

export function formatCoord(v) {
  const n = Number(v) || 0;
  return `${n < 0 ? '−' : '+'}${Math.abs(n).toFixed(2)}`;
}

export function formatVec3(x, y, z) {
  return `X${formatCoord(x)} Y${formatCoord(y)} Z${formatCoord(z)}`;
}

export function scanPercentAt(phaseTime, duration) {
  if (duration <= 0) return 100;
  const t = Math.max(0, Math.min(1, phaseTime / duration));
  // 前慢后快，收尾冲到 100
  return Math.min(100, Math.floor((t * t * (3 - 2 * t)) * 100));
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rng) {
  // 近似正态分布（3 个均匀分布之和）
  return (rng() + rng() + rng() - 1.5) * 0.9;
}

const GREEN = [0.18, 0.83, 0.48];
const BLUE = [0.18, 0.49, 0.88];
const PURPLE = [0.61, 0.36, 0.96];
const RED_SPOT = [1.0, 0.36, 0.48];

function gradientColor(t, out) {
  // 绿 → 蓝 → 紫
  const a = t < 0.5 ? GREEN : BLUE;
  const b = t < 0.5 ? BLUE : PURPLE;
  const f = t < 0.5 ? t * 2 : (t - 0.5) * 2;
  out[0] = a[0] + (b[0] - a[0]) * f;
  out[1] = a[1] + (b[1] - a[1]) * f;
  out[2] = a[2] + (b[2] - a[2]) * f;
  return out;
}

// 翅膀轮廓：前翅（上）+ 后翅（下）的超椭圆并集，左右镜像。
// 前翅上缘外凸、翅尖尖而略带钩；后翅圆润，下缘带一个小尾突。
// 返回归一化值 s（<=1 在翅内），以及最近翅脉距离。
const VEINS = [
  // [起点, 终点]，左右镜像共用（x 取绝对值），5–6 条从基部放射的清晰脉线
  [[0.08, 0.1], [1.62, 1.02]],
  [[0.08, 0.1], [1.58, 0.6]],
  [[0.08, 0.1], [1.42, 0.18]],
  [[0.08, 0.0], [1.2, -0.5]],
  [[0.08, 0.0], [1.02, -0.98]],
  [[0.08, 0.0], [0.58, -1.18]],
];

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

function superellipse(ax, y, cx, cy, a, b, n) {
  return Math.pow(Math.abs((ax - cx) / a), n) + Math.pow(Math.abs((y - cy) / b), n);
}

function wingShape(x, y) {
  const ax = Math.abs(x);
  // 前翅主体：中心 (0.85, 0.55)，上缘外凸
  const fore = superellipse(ax, y, 0.85, 0.55, 0.82, 0.6, 2.6);
  // 翅尖钩：前翅顶端外侧一个小椭圆，让翅尖尖而略带钩
  const tip = superellipse(ax, y, 1.38, 0.92, 0.34, 0.26, 2.2);
  // 后翅：中心 (0.62, -0.55)，圆润
  const hind = superellipse(ax, y, 0.62, -0.55, 0.6, 0.55, 2.6);
  // 后翅小尾突：下缘中部一个小凸起
  const tail = superellipse(ax, y, 0.5, -1.12, 0.16, 0.16, 2.0);
  const s = Math.min(fore, tip, hind, tail);
  if (s > 1) return null;
  let vein = Infinity;
  for (const [[ax0, ay0], [bx0, by0]] of VEINS) {
    vein = Math.min(vein, distToSegment(ax, y, ax0, ay0, bx0, by0));
  }
  return { s, vein };
}

// 翅形包围盒（晶格采样范围），与视频 195×116 网格对应
export const WING_BOUNDS = { x0: -1.7, x1: 1.7, y0: -1.3, y1: 1.2 };
export const LATTICE_COLS = 195;
export const LATTICE_ROWS = 116;

const _c = [0, 0, 0];

// 生成一只粒子蝴蝶（身体沿 +Y，翅展沿 ±X，展幅约 3.4）。
// 晶格采样：按规则网格逐格采样，格点落在翅形内才保留，每个格子取中心点和
// 半格偏移点两个候选，轮廓/翅脉处全留、翅室处稀疏留白，还原视频那种整齐的
// 数字像素格质感。count 为翅膀粒子目标数；身体/触角/红斑另计。
// 网格按 count 自适应：主蝴蝶 count=20000 时正好是视频的 195×116 格。
export function generateButterflyPoints({ count = 20000, scale = 1, hueShift = 0, seed = 2026 } = {}) {
  const rng = mulberry32(seed);
  const positions = [];
  const colors = [];
  const sizes = [];
  // 网格尺寸：总格数 ≈ count * 1.9 / 2（每格 2 个候选，翅内占比约一半）
  const cols = Math.max(24, Math.round(Math.sqrt(Math.max(200, count) * 1.9)));
  const rows = Math.max(18, Math.round(cols / 1.68));
  const dx = (WING_BOUNDS.x1 - WING_BOUNDS.x0) / cols;
  const dy = (WING_BOUNDS.y1 - WING_BOUNDS.y0) / rows;
  let placed = 0;
  const wingTarget = Math.max(200, Math.round(count));
  for (let gy = 0; gy < rows && placed < wingTarget * 1.05; gy++) {
    for (let gx = 0; gx < cols && placed < wingTarget * 1.05; gx++) {
      // 每格两个候选：格心 + 半格偏移，带微小抖动，格子感整齐但不死板
      const candidates = [
        [WING_BOUNDS.x0 + (gx + 0.5) * dx, WING_BOUNDS.y0 + (gy + 0.5) * dy],
        [WING_BOUNDS.x0 + gx * dx, WING_BOUNDS.y0 + gy * dy],
      ];
      for (const [cx, cy] of candidates) {
        if (placed >= wingTarget * 1.05) break;
        const jx = cx + (rng() - 0.5) * dx * 0.3;
        const jy = cy + (rng() - 0.5) * dy * 0.3;
        const shape = wingShape(jx, jy);
        if (!shape) continue;
        // 轮廓和翅脉处密、翅室处疏：轮廓带（s 靠近 1）和翅脉线上全留
        const edge = Math.max(0, Math.min(1, (shape.s - 0.45) / 0.55));
        const dense = edge > 0.72 || shape.vein < 0.06;
        const keep = dense ? 1 : 0.68;
        if (rng() > keep) continue;
        const t = Math.max(0, Math.min(1, 0.5 + (Math.abs(jx) * 0.55 + jy * 0.3) / 2.0 + hueShift * 0.12));
        gradientColor(t, _c);
        // 红斑在前翅中部偏外（视频 P3/P4 红斑区）
        const nearRedSpot = Math.hypot(Math.abs(jx) - 0.92, jy - 0.5) < 0.17;
        const col = nearRedSpot ? RED_SPOT : _c;
        positions.push(jx * scale, jy * scale, gauss(rng) * 0.03 * scale);
        colors.push(col[0], col[1], col[2]);
        // 轮廓和翅脉的点稍大、翅室的点稍小
        sizes.push((nearRedSpot ? 0.08 : dense ? 0.062 : 0.048 + rng() * 0.012) * scale);
        placed += 1;
      }
    }
  }

  // 身体：竖直细柱 + 头部 + 两条触角
  const bodyCount = Math.max(120, Math.round(wingTarget * 0.04));
  for (let i = 0; i < bodyCount; i++) {
    const y = -1.05 + (i / bodyCount) * 2.2;
    positions.push(gauss(rng) * 0.05 * scale, y * scale, gauss(rng) * 0.04 * scale);
    const t = Math.max(0, Math.min(1, (y + 1.05) / 2.2));
    gradientColor(t, _c);
    colors.push(_c[0] * 0.55, _c[1] * 0.55, _c[2] * 0.6);
    sizes.push(0.055 * scale);
  }
  // 身体中心一颗小红/粉圆点
  for (let i = 0; i < 40; i++) {
    const a = rng() * Math.PI * 2;
    const r = rng() * 0.09;
    positions.push(Math.cos(a) * r * scale, (0.55 + Math.sin(a) * r * 0.7) * scale, 0.02 * scale);
    colors.push(RED_SPOT[0], RED_SPOT[1], RED_SPOT[2]);
    sizes.push(0.07 * scale);
  }
  for (const dir of [-1, 1]) {
    for (let i = 0; i < 40; i++) {
      const f = i / 40;
      const ax = dir * (0.06 + f * 0.5) * scale;
      const ay = (1.12 + f * 0.55 - f * f * 0.25) * scale;
      positions.push(ax + gauss(rng) * 0.02 * scale, ay, gauss(rng) * 0.02 * scale);
      colors.push(PURPLE[0], PURPLE[1], PURPLE[2]);
      sizes.push(0.045 * scale);
    }
  }

  return {
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
    sizes: new Float32Array(sizes),
    count: positions.length / 3,
    wingCount: placed,
    wingSpan: 3.4 * scale,
    gridCols: cols,
    gridRows: rows,
  };
}

// 扇动角：周期约 2.8 秒一次，角度 ±40°，平滑正弦
export function flapAngleAt(t) {
  return Math.sin((t * Math.PI * 2) / 2.8) * 0.7;
}

export function flapAngleVelocityAt(t) {
  return Math.cos((t * Math.PI * 2) / 2.8) * ((Math.PI * 2) / 2.8) * 0.7;
}

// 纯逻辑状态机（不碰 DOM/WebGL，可在 Node 里测试）。
export class IntroPhaseMachine {
  constructor({ durations = PHASE_DURATIONS, onPhaseChange = null } = {}) {
    this.durations = durations;
    this.onPhaseChange = onPhaseChange;
    this.phase = PHASES.GIFT;
    this.phaseTime = 0;
    this.scanTime = 0;
    this.finished = false;
  }

  _setPhase(phase) {
    this.phase = phase;
    this.phaseTime = 0;
    this.onPhaseChange?.(phase);
  }

  start() {
    if (this.phase === PHASES.GIFT) this._setPhase(PHASES.GIFT);
  }

  openGift() {
    if (this.phase === PHASES.GIFT) this._setPhase(PHASES.OPENING);
  }

  // 用户点下一步按钮才推进：扫描 → 飞行 → 爆炸；其他阶段点它没用
  advance() {
    if (this.finished) return;
    if (this.phase === PHASES.SCAN) this._setPhase(PHASES.FLIGHT);
    else if (this.phase === PHASES.FLIGHT) this._setPhase(PHASES.BURST);
  }

  skip() {
    if (this.finished || this.phase === PHASES.DONE || this.phase === PHASES.FADE) return;
    this._setPhase(PHASES.FADE);
  }

  update(dt) {
    if (this.finished || this.phase === PHASES.GIFT) return this._state();
    this.phaseTime += dt;
    // SCAN 百分比单独计时：涨到 100% 后停在 100%，阶段本身不等它
    if (this.phase === PHASES.SCAN) this.scanTime += dt;
    const duration = this.durations[this.phase] ?? 0;
    if (this.phase === PHASES.FADE) {
      if (this.phaseTime >= duration) {
        this.phase = PHASES.DONE;
        this.finished = true;
        this.onPhaseChange?.(PHASES.DONE);
      }
      return this._state();
    }
    // 无限等待的阶段（SCAN / FLIGHT，duration 为 Infinity）永远不自动推进
    if (!Number.isFinite(duration)) return this._state();
    if (this.phaseTime >= duration) {
      const next = {
        [PHASES.OPENING]: PHASES.SCAN,
        [PHASES.BURST]: PHASES.CONVERGE,
        [PHASES.CONVERGE]: PHASES.FADE,
      }[this.phase];
      if (next) this._setPhase(next);
    }
    return this._state();
  }

  scanPercent() {
    if (this.phase !== PHASES.SCAN) return this.phase === PHASES.GIFT || this.phase === PHASES.OPENING ? 0 : 100;
    return scanPercentAt(this.scanTime, SCAN_RAMP_SECONDS);
  }

  _state() {
    return {
      phase: this.phase,
      phaseTime: this.phaseTime,
      scanPercent: this.scanPercent(),
      finished: this.finished,
    };
  }
}

const BF_VS = /* glsl */ `
uniform float u_pixelScale;
uniform float u_time;
uniform float u_bend;
attribute vec3 aColor;
attribute float aSize;
attribute float aAlpha;
attribute float aPhase;
attribute float aLag;
varying vec3 v_color;
varying float v_alpha;
void main() {
  // 翅尖滞后弯曲：越靠翅尖弯得越多，像真翅膀扇动时的柔性
  vec3 p = position;
  p.z += aLag * aLag * u_bend;
  // 每颗粒子随机相位闪烁：亮度在 0.75–1.15 之间缓慢呼吸
  float tw = 0.95 + 0.2 * sin(u_time * 1.4 + aPhase);
  v_alpha = aAlpha * clamp(tw, 0.75, 1.15);
  // 绿→蓝→紫的渐变带随时间轻轻漂移
  vec3 c = aColor;
  c.b = clamp(c.b + 0.07 * sin(u_time * 0.35 + aPhase * 0.7), 0.0, 1.0);
  c.g = clamp(c.g + 0.04 * sin(u_time * 0.28 + aPhase * 1.3 + 1.7), 0.0, 1.0);
  v_color = c;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * u_pixelScale / max(-mv.z, 0.1), 0.0, 64.0);
}
`;

const BF_FS = /* glsl */ `
precision mediump float;
varying vec3 v_color;
varying float v_alpha;
void main() {
  // 硬边方形点：视频里的方形小点，几乎没有柔边
  vec2 p = abs(gl_PointCoord * 2.0 - 1.0);
  float edge = max(p.x, p.y);
  float a = v_alpha * (1.0 - smoothstep(0.96, 1.0, edge));
  if (a < 0.01) discard;
  gl_FragColor = vec4(v_color, a);
}
`;

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

const MINI_DIRECTIONS = [
  [0.9, 0.55, 0.3],
  [-0.85, 0.7, -0.2],
  [0.5, -0.75, 0.45],
  [-0.55, -0.6, -0.5],
  [0.05, 0.95, -0.35],
];

function makePointsMaterial(pixelScale) {
  return new THREE.ShaderMaterial({
    uniforms: {
      u_pixelScale: { value: pixelScale },
      u_time: { value: 0 },
      u_bend: { value: 0 },
    },
    vertexShader: BF_VS,
    fragmentShader: BF_FS,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

// 给几何体补齐 aPhase（闪烁相位）与 aLag（翅尖滞后系数）两个属性
function addPhaseLagAttributes(geometry, count, lagArray = null) {
  const phase = new Float32Array(count);
  for (let i = 0; i < count; i++) phase[i] = Math.random() * Math.PI * 2;
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geometry.setAttribute('aLag', new THREE.BufferAttribute(lagArray || new Float32Array(count), 1));
}

function makeButterflyMeshes(data, pixelScale) {
  // 左右翅分开，才能绕身体轴扇动
  const split = (side) => {
    const pos = [];
    const col = [];
    const size = [];
    const n = data.count;
    for (let i = 0; i < n; i++) {
      const x = data.positions[i * 3];
      const y = data.positions[i * 3 + 1];
      if ((side < 0 && x > 0.02) || (side > 0 && x < -0.02)) continue;
      // 身体/触角/红点归中部，不参与翅膀扇动
      if (Math.abs(x) <= 0.1 && y > -1.1 && y < 1.7) continue;
      pos.push(x, y, data.positions[i * 3 + 2]);
      col.push(data.colors[i * 3], data.colors[i * 3 + 1], data.colors[i * 3 + 2]);
      size.push(data.sizes[i]);
    }
    return { pos: new Float32Array(pos), col: new Float32Array(col), size: new Float32Array(size) };
  };
  const mk = (arrays) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(arrays.pos, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(arrays.col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(arrays.size, 1));
    const alpha = new Float32Array(arrays.pos.length / 3).fill(1);
    g.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    // 翅尖滞后系数：离身体越远越大（身体点为 0）
    const lag = new Float32Array(arrays.pos.length / 3);
    for (let i = 0; i < lag.length; i++) {
      lag[i] = Math.min(1, Math.abs(arrays.pos[i * 3]) / 1.6);
    }
    addPhaseLagAttributes(g, arrays.pos.length / 3, lag);
    const mat = makePointsMaterial(pixelScale);
    const pts = new THREE.Points(g, mat);
    pts.frustumCulled = false;
    return pts;
  };
  // 身体部分
  const bodyPos = [];
  const bodyCol = [];
  const bodySize = [];
  const n = data.count;
  for (let i = 0; i < n; i++) {
    const x = data.positions[i * 3];
    const y = data.positions[i * 3 + 1];
    if (Math.abs(x) <= 0.1 && y > -1.1 && y < 1.7) {
      bodyPos.push(x, y, data.positions[i * 3 + 2]);
      bodyCol.push(data.colors[i * 3], data.colors[i * 3 + 1], data.colors[i * 3 + 2]);
      bodySize.push(data.sizes[i]);
    }
  }
  return {
    left: mk(split(-1)),
    right: mk(split(1)),
    body: mk({
      pos: new Float32Array(bodyPos),
      col: new Float32Array(bodyCol),
      size: new Float32Array(bodySize),
    }),
  };
}

export class ButterflyIntro {
  constructor({ onFinish = () => {}, reducedMotion = false } = {}) {
    this.onFinish = onFinish;
    this.reducedMotion = reducedMotion;
    this.machine = new IntroPhaseMachine({
      durations: reducedMotion ? REDUCED_DURATIONS : PHASE_DURATIONS,
      onPhaseChange: (phase) => this._onPhaseChange(phase),
    });
    this.finished = false;
    this.finishCalled = false;
    this.elapsed = 0;
    this.lastTs = 0;
    this.rafId = 0;
    this.fps = 60;
    this._fpsFrames = 0;
    this._fpsStart = 0;

    this._buildDom();
    this._buildScene();
    this._bindEvents();
  }

  // ---------- DOM（HUD 全用 DOM，不用 WebGL 写字） ----------
  _buildDom() {
    const root = document.createElement('div');
    root.className = 'bf-intro';
    root.innerHTML = `
      <div class="bf-skip-wrap"><button class="bf-skip" type="button">跳过开场 →</button></div>
      <div class="bf-hint" id="bf-hint">
        <button class="bf-open-btn" type="button">🎁 点击打开礼物</button>
        <div class="bf-drag-hint">← → 拖动可以旋转礼盒</div>
      </div>
      <div class="bf-next-wrap hidden" id="bf-next-wrap">
        <button class="bf-next" id="bf-next" type="button"></button>
      </div>
      <div class="bf-hud hidden" id="bf-hud">
        <div class="bf-hud-tl">BIO-SCAN <span>// 形态追踪系统</span></div>
        <div class="bf-hud-tc">
          <div class="bf-hud-title">TRK-0417&nbsp;LEPIDOPTERA</div>
          <div class="bf-hud-scan">SCAN <b id="bf-scan-pct">0%</b></div>
          <div class="bf-hud-bar"><i id="bf-scan-bar"></i></div>
        </div>
        <div class="bf-hud-tr">
          <div id="bf-particle-stat">粒子 22,620 · 网格 195×116</div>
          <div>追踪点 7 · 帧率 <span id="bf-fps">60</span></div>
        </div>
        <div class="bf-track" id="bf-track"></div>
        <div class="bf-modes" id="bf-modes"></div>
      </div>
      <div class="bf-flash" id="bf-flash"></div>
    `;
    document.body.appendChild(root);
    this.root = root;
    this.hud = root.querySelector('#bf-hud');
    this.hint = root.querySelector('#bf-hint');
    this.flash = root.querySelector('#bf-flash');
    this.scanPctEl = root.querySelector('#bf-scan-pct');
    this.scanBarEl = root.querySelector('#bf-scan-bar');
    this.fpsEl = root.querySelector('#bf-fps');
    this.trackEl = root.querySelector('#bf-track');
    this.modesEl = root.querySelector('#bf-modes');

    this.trackEls = TRACK_POINTS.map((tp) => {
      const dot = document.createElement('div');
      dot.className = 'bf-track-dot';
      const chip = document.createElement('div');
      chip.className = 'bf-track-chip';
      chip.innerHTML = `<b>${tp.id}</b> ${tp.label}<span class="bf-track-coord"></span>`;
      this.trackEl.append(dot, chip);
      return { tp, dot, chip, coord: chip.querySelector('.bf-track-coord') };
    });
    this.modeEls = MODE_BAR.map((m) => {
      const el = document.createElement('div');
      el.className = 'bf-mode';
      el.innerHTML = `<b>${m.id}</b> ${m.en}<span>${m.zh}</span>`;
      this.modesEl.appendChild(el);
      return { m, el };
    });
    this.skipBtn = root.querySelector('.bf-skip');
    this.openBtn = root.querySelector('.bf-open-btn');
    this.nextWrap = root.querySelector('#bf-next-wrap');
    this.nextBtn = root.querySelector('#bf-next');
    this.particleStatEl = root.querySelector('#bf-particle-stat');
  }

  // ---------- 3D 场景（独立渲染器 + 透明画布，盖在主 canvas 之上） ----------
  _buildScene() {
    const canvas = document.createElement('canvas');
    canvas.className = 'bf-canvas';
    this.root.prepend(canvas);
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false });
    this.renderer.setClearColor(0x000000, 0);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
    this.camera.position.set(0, 0.4, 7.4);
    this.camera.lookAt(0, 0.2, 0);
    this._resize();

    // 灯光（给实体礼物盒用，粒子着色器不需要光）
    this.scene.add(new THREE.AmbientLight(0xfff2dd, 1.1));
    const key = new THREE.DirectionalLight(0xffe9b8, 1.8);
    key.position.set(5, 9, 6);
    this.scene.add(key);
    this.glowLight = new THREE.PointLight(0xffd27a, 0, 9, 1.6);
    this.glowLight.position.set(0, 1.2, 2.2);
    this.scene.add(this.glowLight);

    // 礼盒组合：中央大红盒 + 周围 3 个小礼盒 + 金色光晕地面，可拖拽旋转
    this.giftCluster = new THREE.Group();
    this.giftGroup = this._makeGiftBox();
    this.giftCluster.add(this.giftGroup);
    this.giftCluster.add(this._makeMiniGiftBox(0.95, 0x1e7a46, 0xf6d47b, -2.1, 0.35));
    this.giftCluster.add(this._makeMiniGiftBox(0.72, 0xf3ead2, 0xc0392b, 2.0, -0.35));
    this.giftCluster.add(this._makeMiniGiftBox(0.55, 0xc0392b, 0xf6d47b, 1.35, 0.95));
    this.giftCluster.add(this._makeGroundGlow());
    this.scene.add(this.giftCluster);
    // 旋转状态：自动慢转 + 拖拽惯性
    this._giftYaw = 0;
    this._giftYawVel = 0;
    this._giftPitch = 0;
    this._giftPitchTarget = 0;
    this._draggingGift = false;

    // 环境金色尘埃 + 飘雪：开场全程缓慢漂浮
    this.dust = this._makeAmbientDust();
    this.scene.add(this.dust.points);

    // 主蝴蝶：桌面约 20,000 颗，移动端减半
    const wingCount = window.innerWidth < 768 ? 11000 : 20000;
    const data = generateButterflyPoints({ count: wingCount, scale: 1, seed: 2026 });
    if (this.particleStatEl) {
      this.particleStatEl.textContent = `粒子 ${data.count.toLocaleString('en-US')} · 网格 ${data.gridCols}×${data.gridRows}`;
    }
    this.butterflyData = data;
    this.butterfly = new THREE.Group();
    const meshes = makeButterflyMeshes(data, this._pixelScale());
    this.wingL = meshes.left;
    this.wingR = meshes.right;
    this.bodyMesh = meshes.body;
    this.butterfly.add(this.wingL, this.wingR, this.bodyMesh);
    this.butterfly.visible = false;
    this.butterfly.position.set(0, 0.9, 0);
    this.scene.add(this.butterfly);

    // 爆炸粒子池：主蝴蝶 + 5 只小蝴蝶
    this.burstCap = data.count + 5 * 2200;
    this.burst = this._makeBurstSystem(this.burstCap);
    this.scene.add(this.burst.points);

    // 飞行拖尾
    this.trail = this._makeTrail();
    this.scene.add(this.trail.points);

    // 5 只小蝴蝶（先隐藏）
    this.minis = MINI_DIRECTIONS.map((dir, i) => {
      const d = generateButterflyPoints({ count: 1800, scale: 0.3, hueShift: (i - 2) * 0.12, seed: 3000 + i * 7 });
      const g = new THREE.Group();
      const m = makeButterflyMeshes(d, this._pixelScale());
      g.add(m.left, m.right, m.body);
      g.visible = false;
      g.userData = { dir, data: d, meshes: m, flapPhase: i * 1.3 };
      this.scene.add(g);
      return g;
    });
    this._burstVelocities = new Float32Array(this.burstCap * 3);
    this._burstLife = new Float32Array(this.burstCap);
    this._burstMaxLife = new Float32Array(this.burstCap);
    this._burstCount = 0;
    this._convergeFrom = null;
  }

  _pixelScale() {
    return (this.canvas?.clientHeight || window.innerHeight || 800) * 0.5 / Math.tan((45 * Math.PI) / 360);
  }

  _makeMiniGiftBox(size, color, ribbonColor, x, z) {
    // 小礼盒：盒身 + 盒盖 + 十字丝带 + 蝴蝶结，错落摆放
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.2 });
    const ribbonMat = new THREE.MeshStandardMaterial({ color: ribbonColor, roughness: 0.3, metalness: 0.55 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(size, size * 0.9, size), bodyMat);
    body.position.y = size * 0.45;
    g.add(body);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(size + 0.08, size * 0.18, size + 0.08), bodyMat);
    lid.position.y = size * 0.9 + size * 0.09;
    g.add(lid);
    const rw = size * 0.16;
    const band = new THREE.Mesh(new THREE.BoxGeometry(size + 0.02, 0.03, rw), ribbonMat);
    band.position.y = size * 0.9 + size * 0.18;
    const band2 = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.03, size + 0.02), ribbonMat);
    band2.position.y = size * 0.9 + size * 0.18;
    g.add(band, band2);
    const bowGeom = new THREE.SphereGeometry(1, 10, 8);
    for (const dir of [-1, 1]) {
      const loop = new THREE.Mesh(bowGeom, ribbonMat);
      loop.scale.set(size * 0.17, size * 0.07, size * 0.1);
      loop.position.set(dir * size * 0.13, size * 0.9 + size * 0.22, 0);
      loop.rotation.z = dir * 0.5;
      g.add(loop);
    }
    g.position.set(x, -0.6, z);
    g.rotation.y = (x + z) * 0.7;
    return g;
  }

  _makeGroundGlow() {
    // 盒子下面一圈淡淡的金色光晕地面
    const mat = new THREE.MeshBasicMaterial({
      map: this._glowTexture(),
      color: 0xffd27a,
      transparent: true,
      opacity: 0.4,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 7.5), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = -0.61;
    return m;
  }

  _makeAmbientDust() {
    // 约 140 颗金色尘埃 + 白色雪点，缓慢漂浮
    const N = 140;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const size = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 9;
      pos[i * 3 + 1] = -0.5 + Math.random() * 4.5;
      pos[i * 3 + 2] = -2 + Math.random() * 3.5;
      const gold = Math.random() < 0.6;
      col[i * 3] = gold ? 1.0 : 0.9;
      col[i * 3 + 1] = gold ? 0.8 : 0.9;
      col[i * 3 + 2] = gold ? 0.45 : 1.0;
      size[i] = 0.02 + Math.random() * 0.035;
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(N).fill(0.8), 1));
    addPhaseLagAttributes(g, N);
    const mat = makePointsMaterial(this._pixelScale());
    const points = new THREE.Points(g, mat);
    points.frustumCulled = false;
    return { points, geometry: g, count: N };
  }

  _makeGiftBox() {
    // 复用 GiftBoxes 的实体盒风格：红盒身 + 金色十字丝带 + 蝴蝶结
    const group = new THREE.Group();
    const s = 1.5;
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.45, metalness: 0.2 });
    const ribbonMat = new THREE.MeshStandardMaterial({ color: 0xf6d47b, roughness: 0.3, metalness: 0.55 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), bodyMat);
    body.position.y = s / 2;
    group.add(body);
    const rw = 0.24;
    const topY = s + 0.012;
    const bandX = new THREE.Mesh(new THREE.BoxGeometry(s + 0.02, 0.03, rw), ribbonMat);
    bandX.position.y = topY;
    const bandZ = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.03, s + 0.02), ribbonMat);
    bandZ.position.y = topY;
    group.add(bandX, bandZ);
    for (const [sx, sz, vertical] of [[1, 0, false], [-1, 0, false], [0, 1, true], [0, -1, true]]) {
      const strip = vertical
        ? new THREE.Mesh(new THREE.BoxGeometry(rw, s + 0.02, 0.03), ribbonMat)
        : new THREE.Mesh(new THREE.BoxGeometry(0.03, s + 0.02, rw), ribbonMat);
      strip.position.set(
        vertical ? 0 : sx * (s / 2 + 0.012),
        s / 2,
        vertical ? sz * (s / 2 + 0.012) : 0,
      );
      group.add(strip);
    }
    // 盒盖（开盒时掀开）
    this.lidGroup = new THREE.Group();
    const lid = new THREE.Mesh(new THREE.BoxGeometry(s + 0.1, 0.22, s + 0.1), bodyMat);
    lid.position.y = 0.11;
    const lidBandX = new THREE.Mesh(new THREE.BoxGeometry(s + 0.12, 0.24, rw), ribbonMat);
    lidBandX.position.y = 0.11;
    const lidBandZ = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.24, s + 0.12), ribbonMat);
    lidBandZ.position.y = 0.11;
    this.lidGroup.add(lid, lidBandX, lidBandZ);
    const bowMat = ribbonMat;
    const bowGeom = new THREE.SphereGeometry(1, 10, 8);
    for (const dir of [-1, 1]) {
      const loop = new THREE.Mesh(bowGeom, bowMat);
      loop.scale.set(0.26, 0.11, 0.16);
      loop.position.set(dir * 0.2, 0.3, 0);
      loop.rotation.z = dir * 0.5;
      this.lidGroup.add(loop);
    }
    const knot = new THREE.Mesh(bowGeom, bowMat);
    knot.scale.setScalar(0.09);
    knot.position.y = 0.3;
    this.lidGroup.add(knot);
    this.lidGroup.position.y = s + 0.1;
    group.add(this.lidGroup);
    // 金色辉光
    const glowMat = new THREE.SpriteMaterial({
      map: this._glowTexture(),
      color: 0xffd27a,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.giftGlow = new THREE.Sprite(glowMat);
    this.giftGlow.scale.setScalar(4.2);
    this.giftGlow.position.y = 0.9;
    group.add(this.giftGlow);
    group.position.y = -0.6;
    this._giftMats = [bodyMat, ribbonMat];
    return group;
  }

  _glowTexture() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,210,122,0.55)');
    g.addColorStop(1, 'rgba(255,210,122,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    return tex;
  }

  _makeBurstSystem(cap) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cap * 3), 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(cap * 3), 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(cap).fill(0.05), 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(cap), 1));
    addPhaseLagAttributes(g, cap);
    const mat = makePointsMaterial(this._pixelScale());
    const points = new THREE.Points(g, mat);
    points.frustumCulled = false;
    points.visible = false;
    return { points, geometry: g };
  }

  _makeTrail() {
    const N = 120;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(N).fill(0.05), 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(N), 1));
    addPhaseLagAttributes(g, N);
    const mat = makePointsMaterial(this._pixelScale());
    const points = new THREE.Points(g, mat);
    points.frustumCulled = false;
    points.visible = false;
    return { points, geometry: g, slots: [], max: N };
  }

  // ---------- 事件 ----------
  _bindEvents() {
    this._onResize = () => this._resize();
    window.addEventListener('resize', this._onResize);
    this._raycaster = new THREE.Raycaster();
    this._pointer = new THREE.Vector2();
    // 礼盒场景拖拽旋转：横向拖动转圈（带惯性），纵向小幅调俯仰；
    // 移动超过约 8px 算拖动，不触发开盒；没拖动且点中盒子才开盒
    this._dragStart = null;
    this._dragMoved = 0;
    this._onPointerDown = (e) => {
      if (this.machine.phase !== PHASES.GIFT) return;
      this._dragStart = { x: e.clientX, y: e.clientY };
      this._dragMoved = 0;
      this._draggingGift = true;
      this._giftYawVel = 0;
    };
    this._onPointerMove = (e) => {
      if (!this._dragStart || this.machine.phase !== PHASES.GIFT) return;
      const dx = e.clientX - this._dragStart.x;
      const dy = e.clientY - this._dragStart.y;
      this._dragMoved = Math.max(this._dragMoved, Math.hypot(dx, dy));
      const stepX = e.movementX ?? dx - (this._dragLastX || 0);
      const stepY = e.movementY ?? dy - (this._dragLastY || 0);
      this._dragLastX = dx;
      this._dragLastY = dy;
      if (this._dragMoved < 8) return;
      this._giftYaw += stepX * 0.008;
      this._giftYawVel = stepX * 0.008;
      this._giftPitchTarget = Math.max(-0.26, Math.min(0.26, this._giftPitchTarget + stepY * 0.002));
    };
    this._onPointerUp = (e) => {
      if (!this._dragStart) return;
      const wasDrag = this._dragMoved >= 8;
      this._dragStart = null;
      this._dragLastX = 0;
      this._dragLastY = 0;
      this._draggingGift = false;
      if (wasDrag || this.machine.phase !== PHASES.GIFT) return;
      const r = this.canvas.getBoundingClientRect();
      this._pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      this._raycaster.setFromCamera(this._pointer, this.camera);
      const hits = this._raycaster.intersectObject(this.giftCluster, true);
      if (hits.length) this.machine.openGift();
    };
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    this.canvas.addEventListener('pointermove', this._onPointerMove);
    this.canvas.addEventListener('pointerup', this._onPointerUp);
    this.canvas.addEventListener('pointercancel', this._onPointerUp);
    this._onOpenClick = () => this.machine.openGift();
    this.openBtn.addEventListener('click', this._onOpenClick);
    this._onSkipClick = () => this.machine.skip();
    this.skipBtn.addEventListener('click', this._onSkipClick);
    this._onNextClick = () => this.machine.advance();
    this.nextBtn.addEventListener('click', this._onNextClick);
  }

  _resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const ps = this._pixelScale();
    for (const m of [this.wingL, this.wingR, this.bodyMesh]) {
      if (m) m.material.uniforms.u_pixelScale.value = ps;
    }
    if (this.burst) this.burst.points.material.uniforms.u_pixelScale.value = ps;
    if (this.trail) this.trail.points.material.uniforms.u_pixelScale.value = ps;
    if (this.dust) this.dust.points.material.uniforms.u_pixelScale.value = ps;
    for (const mini of this.minis || []) {
      for (const part of Object.values(mini.userData.meshes)) {
        part.material.uniforms.u_pixelScale.value = ps;
      }
    }
  }

  start() {
    this.machine.start();
    this._fpsStart = performance.now();
    const tick = (now) => {
      if (this.finished) return;
      this.rafId = requestAnimationFrame(tick);
      const dt = this.lastTs ? Math.min((now - this.lastTs) / 1000, 0.08) : 0.016;
      this.lastTs = now;
      this.elapsed += dt;
      this._fpsFrames += 1;
      const fpsElapsed = now - this._fpsStart;
      if (fpsElapsed >= 500) {
        this.fps = Math.round((this._fpsFrames * 1000) / fpsElapsed);
        this._fpsFrames = 0;
        this._fpsStart = now;
      }
      this.machine.update(dt);
      this._update(dt);
      this.renderer.render(this.scene, this.camera);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  skip() {
    this.machine.skip();
  }

  _onPhaseChange(phase) {
    if (phase === PHASES.OPENING) {
      this.hint.classList.add('hidden');
      this.flash.style.opacity = '0.85';
      requestAnimationFrame(() => { this.flash.style.opacity = '0'; });
      this.glowLight.intensity = 60;
    }
    if (phase === PHASES.SCAN) {
      this.hud.classList.remove('hidden');
      this._syncModes();
      this._showNext('🦋 让蝴蝶飞起来');
    }
    if (phase === PHASES.FLIGHT) {
      this.hud.classList.add('hidden');
      this.trail.points.visible = true;
      this._showNext('✨ 让它在中央绽放');
    }
    if (phase === PHASES.BURST || phase === PHASES.CONVERGE || phase === PHASES.FADE) {
      this._hideNext();
    }
    if (phase === PHASES.BURST) {
      this._explodeMain();
      for (const mini of this.minis) {
        mini.visible = true;
        mini.position.copy(this.butterfly.position);
      }
      this.butterfly.visible = false;
      this.trail.points.visible = false;
    }
    if (phase === PHASES.CONVERGE) {
      this._dissolveMinis();
    }
    if (phase === PHASES.FADE) {
      this.root.classList.add('bf-fading');
      if (!this.finishCalled) {
        this.finishCalled = true;
        // 开场层淡出的同时让圣诞树生长动画开始，两层交叉淡入淡出，不黑屏硬切
        this.onFinish();
      }
    }
    if (phase === PHASES.DONE) {
      this.finished = true;
      cancelAnimationFrame(this.rafId);
      this.dispose();
    }
    if (phase !== PHASES.SCAN) {
      // 离开扫描阶段时隐藏 HUD（飞行/爆炸阶段不需要）
      if (phase !== PHASES.FADE) this.hud.classList.add('hidden');
    }
  }

  _showNext(text) {
    if (!this.nextWrap) return;
    this.nextBtn.textContent = text;
    this.nextWrap.classList.remove('hidden');
  }

  _hideNext() {
    this.nextWrap?.classList.add('hidden');
  }

  _syncModes() {
    const active = PHASE_MODE[this.machine.phase] || '01';
    for (const { m, el } of this.modeEls) {
      el.classList.toggle('active', m.id === active);
    }
  }

  _flapAngle(t) {
    // 翅膀扇动：周期约 2.8 秒，±40°，平滑正弦
    return flapAngleAt(t);
  }

  _update(dt) {
    const phase = this.machine.phase;
    const pt = this.machine.phaseTime;
    const t = this.elapsed;

    if (phase === PHASES.GIFT) {
      this.giftGroup.position.y = -0.6 + Math.sin(t * 1.6) * 0.09;
      // 不拖时缓慢自动旋转；松手后惯性继续转一会儿再停
      if (!this._draggingGift) {
        this._giftYaw += this._giftYawVel + dt * 0.12;
        this._giftYawVel *= Math.max(0, 1 - dt * 2.2);
        if (Math.abs(this._giftYawVel) < 0.0005) this._giftYawVel = 0;
      }
      this.giftCluster.rotation.y = this._giftYaw;
      this._giftPitch += (this._giftPitchTarget - this._giftPitch) * Math.min(1, dt * 6);
      this.giftCluster.rotation.x = this._giftPitch;
      this.giftGlow.material.opacity = 0.45 + Math.sin(t * 2.2) * 0.15;
      this.glowLight.intensity = 8 + Math.sin(t * 2.2) * 4;
      this._updateDust(dt, t);
      this._syncPointTime();
      return;
    }

    if (phase === PHASES.OPENING) {
      const f = smooth(0, 1, pt / PHASE_DURATIONS[PHASES.OPENING]);
      // 盒盖掀开：上翻 + 飘起 + 淡出
      this.lidGroup.rotation.x = -f * 1.9;
      this.lidGroup.position.y = 1.6 + f * 2.2;
      this.lidGroup.position.z = -f * 0.8;
      for (const m of this._giftMats) m.opacity = 1;
      this.giftGroup.position.y = -0.6;
      this.glowLight.intensity = 60 * (1 - f) + 8;
      // 金光粒子 burst：从盒口喷出
      if (!this._openingBurstDone) {
        this._openingBurstDone = true;
        this._spawnBurst(this._boxMouthPoints(320), 1.1);
      }
      // 蝴蝶从盒子里升起、由小变大
      const bf = smooth(0.25, 1, f);
      this.butterfly.visible = bf > 0;
      this.butterfly.position.set(0, 0.9 + bf * 0.6, 0);
      this.butterfly.scale.setScalar(0.25 + bf * 0.75);
      this._flap(this._flapAngle(t));
      this._updateBurst(dt);
      return;
    }

    if (phase === PHASES.SCAN) {
      this.giftCluster.visible = false;
      this.butterfly.visible = true;
      this.butterfly.scale.setScalar(1);
      this.butterfly.position.set(0, 0.9 + Math.sin(t * 1.4) * 0.06, 0);
      this.butterfly.rotation.set(0, Math.sin(t * 0.4) * 0.12, 0);
      this._flap(this._flapAngle(t));
      this.scanPctEl.textContent = `${this.machine.scanPercent()}%`;
      this.scanBarEl.style.width = `${this.machine.scanPercent()}%`;
      this.fpsEl.textContent = String(this.fps);
      this._syncModes();
      this._projectTrackPoints();
      this._updateBurst(dt);
      this._updateDust(dt, t);
      this._syncPointTime();
      return;
    }

    if (phase === PHASES.FLIGHT) {
      this.giftCluster.visible = false;
      this.butterfly.visible = true;
      this.butterfly.scale.setScalar(1);
      // 8 字飞行轨迹：一直循环飞，直到用户点下一步
      const w = t * 1.5;
      const x = 2.3 * Math.sin(w);
      const y = 0.9 + 1.15 * Math.sin(2 * w) * 0.6;
      const z = 0.55 * Math.sin(w * 0.5);
      const prev = this.butterfly.position.clone();
      this.butterfly.position.set(x, y, z);
      const dx = x - prev.x;
      const dz = z - prev.z;
      if (Math.hypot(dx, dz) > 0.001) {
        this.butterfly.rotation.y = Math.atan2(dx, dz);
      }
      this._flap(this._flapAngle(t));
      this._pushTrail(this.butterfly.position);
      this._updateTrail(dt);
      this._updateBurst(dt);
      this._updateDust(dt, t);
      this._syncPointTime();
      return;
    }

    if (phase === PHASES.BURST) {
      const f = pt / PHASE_DURATIONS[PHASES.BURST];
      this._flapMinis(t);
      this._updateDust(dt, t);
      this._syncPointTime();
      for (const mini of this.minis) {
        const dir = mini.userData.dir;
        const spread = 1 + f * 2.6;
        mini.position.set(
          this._burstOrigin.x + dir[0] * spread,
          this._burstOrigin.y + dir[1] * spread,
          this._burstOrigin.z + dir[2] * spread,
        );
        mini.rotation.y += dt * 1.5;
      }
      this._updateBurst(dt);
      return;
    }

    if (phase === PHASES.CONVERGE) {
      const f = pt / PHASE_DURATIONS[PHASES.CONVERGE];
      this._updateConverge(dt, f);
      return;
    }

    if (phase === PHASES.FADE) {
      this._updateBurst(dt);
      return;
    }
  }

  _updateDust(dt, t) {
    // 金色尘埃缓慢下飘 + 轻微左右摇摆，落到底部后回到顶部
    if (!this.dust) return;
    const g = this.dust.geometry;
    const pos = g.attributes.position.array;
    const n = this.dust.count;
    for (let i = 0; i < n; i++) {
      pos[i * 3 + 1] -= dt * (0.08 + (i % 5) * 0.02);
      pos[i * 3] += Math.sin(t * 0.6 + i) * dt * 0.05;
      if (pos[i * 3 + 1] < -0.6) pos[i * 3 + 1] = 4.0;
    }
    g.attributes.position.needsUpdate = true;
  }

  _flap(angle) {
    // 左右翅绕身体轴反向旋转
    this.wingL.rotation.y = angle;
    this.wingR.rotation.y = -angle;
    // 翅尖滞后弯曲：与扇动角速度反向，越快弯得越多
    const vel = flapAngleVelocityAt(this.elapsed);
    this.wingL.material.uniforms.u_bend.value = -vel * 0.22;
    this.wingR.material.uniforms.u_bend.value = vel * 0.22;
  }

  _syncPointTime() {
    // 所有粒子材质的时间统一推进（闪烁呼吸、色带漂移）
    const t = this.elapsed;
    for (const m of [this.wingL, this.wingR, this.bodyMesh]) {
      if (m) m.material.uniforms.u_time.value = t;
    }
    if (this.burst) this.burst.points.material.uniforms.u_time.value = t;
    if (this.trail) this.trail.points.material.uniforms.u_time.value = t;
    if (this.dust) this.dust.points.material.uniforms.u_time.value = t;
    for (const mini of this.minis || []) {
      for (const part of Object.values(mini.userData.meshes)) {
        part.material.uniforms.u_time.value = t;
      }
    }
  }

  _flapMinis(t) {
    for (const mini of this.minis) {
      const s = 1 - Math.abs(Math.sin((t * Math.PI * 2) / 2.8 + mini.userData.flapPhase)) * 0.35;
      mini.scale.set(s, 1, 1);
    }
  }

  _boxMouthPoints(n) {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 0.7;
      pts.push({
        pos: [Math.cos(a) * r, 0.9, Math.sin(a) * r],
        vel: [Math.cos(a) * (0.6 + Math.random()), 1.2 + Math.random() * 1.6, Math.sin(a) * (0.6 + Math.random())],
        color: [1.0, 0.82, 0.45],
        size: 0.05 + Math.random() * 0.05,
        life: 0.9 + Math.random() * 0.5,
      });
    }
    return pts;
  }

  _spawnBurst(list, lifeScale = 1) {
    const g = this.burst.geometry;
    const pos = g.attributes.position.array;
    const col = g.attributes.aColor.array;
    const size = g.attributes.aSize.array;
    const alpha = g.attributes.aAlpha.array;
    for (const p of list) {
      if (this._burstCount >= this.burstCap) break;
      const i = this._burstCount;
      pos[i * 3] = p.pos[0];
      pos[i * 3 + 1] = p.pos[1];
      pos[i * 3 + 2] = p.pos[2];
      col[i * 3] = p.color[0];
      col[i * 3 + 1] = p.color[1];
      col[i * 3 + 2] = p.color[2];
      size[i] = p.size;
      alpha[i] = 1;
      this._burstVelocities[i * 3] = p.vel[0];
      this._burstVelocities[i * 3 + 1] = p.vel[1];
      this._burstVelocities[i * 3 + 2] = p.vel[2];
      this._burstLife[i] = p.life * lifeScale;
      this._burstMaxLife[i] = p.life * lifeScale;
      this._burstCount += 1;
    }
    g.attributes.position.needsUpdate = true;
    g.attributes.aColor.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
    this.burst.points.visible = this._burstCount > 0;
  }

  _explodeMain() {
    // 主蝴蝶炸成粒子云：翅膀/身体所有点按局部坐标向外飞散
    this._burstOrigin = this.butterfly.position.clone();
    const origin = this._burstOrigin;
    const list = [];
    const d = this.butterflyData;
    const rotY = this.butterfly.rotation.y;
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    for (let i = 0; i < d.count; i++) {
      const lx = d.positions[i * 3];
      const ly = d.positions[i * 3 + 1];
      const lz = d.positions[i * 3 + 2];
      const wx = origin.x + lx * cos + lz * sin;
      const wy = origin.y + ly;
      const wz = origin.z - lx * sin + lz * cos;
      const r = Math.max(0.15, Math.hypot(lx, ly));
      const vx = (lx / r) * (0.8 + Math.random() * 1.4);
      const vy = (ly / r) * (0.6 + Math.random() * 1.2) + 0.35;
      const vz = (lz + (Math.random() - 0.5) * 0.8);
      list.push({
        pos: [wx, wy, wz],
        vel: [vx, vy, vz],
        color: [d.colors[i * 3], d.colors[i * 3 + 1], d.colors[i * 3 + 2]],
        size: d.sizes[i],
        life: 1.1 + Math.random() * 0.5,
      });
    }
    this._spawnBurst(list, 1);
  }

  _dissolveMinis() {
    // 5 只小蝴蝶化作金蓝色粒子，准备螺旋汇聚
    if (this._minisDissolved) return;
    this._minisDissolved = true;
    const list = [];
    for (const mini of this.minis) {
      const d = mini.userData.data;
      const p = mini.position;
      const goldBlue = Math.random() < 0.5;
      for (let i = 0; i < d.count; i++) {
        const lx = d.positions[i * 3] * 0.3 + p.x;
        const ly = d.positions[i * 3 + 1] * 0.3 + p.y;
        const lz = d.positions[i * 3 + 2] * 0.3 + p.z;
        list.push({
          pos: [lx, ly, lz],
          vel: [(Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4],
          color: goldBlue ? [1.0, 0.82, 0.45] : [0.35, 0.62, 1.0],
          size: d.sizes[i],
          life: 2.2,
        });
      }
      mini.visible = false;
    }
    this._spawnBurst(list, 1);
    // 汇聚起点：当前所有粒子位置快照
    const g = this.burst.geometry;
    this._convergeFrom = new Float32Array(g.attributes.position.array.slice(0, this._burstCount * 3));
  }

  _updateBurst(dt) {
    if (!this._burstCount) return;
    const g = this.burst.geometry;
    const pos = g.attributes.position.array;
    const alpha = g.attributes.aAlpha.array;
    let alive = 0;
    for (let i = 0; i < this._burstCount; i++) {
      if (this._burstLife[i] <= 0) {
        alpha[i] = 0;
        continue;
      }
      this._burstLife[i] -= dt;
      const life = Math.max(0, this._burstLife[i] / this._burstMaxLife[i]);
      pos[i * 3] += this._burstVelocities[i * 3] * dt;
      pos[i * 3 + 1] += this._burstVelocities[i * 3 + 1] * dt;
      pos[i * 3 + 2] += this._burstVelocities[i * 3 + 2] * dt;
      this._burstVelocities[i * 3 + 1] -= dt * 0.35;
      this._burstVelocities[i * 3] *= 1 - dt * 0.7;
      this._burstVelocities[i * 3 + 2] *= 1 - dt * 0.7;
      // 爆炸粒子带闪烁：亮度随时间抖动
      alpha[i] = life * (0.7 + 0.3 * Math.sin(this.elapsed * 13 + i * 1.7));
      if (life > 0) alive += 1;
    }
    g.attributes.position.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
    this.burst.points.visible = alive > 0;
  }

  _updateConverge(dt, f) {
    // 金蓝色粒子旋转汇聚成螺旋：半径随时间收缩，整体上升旋转，最后淡出
    if (!this._convergeFrom) return;
    const g = this.burst.geometry;
    const pos = g.attributes.position.array;
    const alpha = g.attributes.aAlpha.array;
    const radius = 2.6 * (1 - f) + 0.15;
    const angle = f * Math.PI * 3.2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (let i = 0; i < this._burstCount; i++) {
      if (this._burstLife[i] <= 0) {
        alpha[i] = 0;
        continue;
      }
      this._burstLife[i] -= dt;
      const fx = this._convergeFrom[i * 3];
      const fy = this._convergeFrom[i * 3 + 1];
      const fz = this._convergeFrom[i * 3 + 2];
      // 绕中心旋转 + 向螺旋中心收缩 + 抬升
      const rx = fx * cos - fz * sin;
      const rz = fx * sin + fz * cos;
      const k = 1 - smooth(0, 1, f);
      const tx = rx * (0.15 + 0.85 * k);
      const ty = fy * k + (1 - k) * (0.9 + fy * 0.12);
      const tz = rz * (0.15 + 0.85 * k);
      // 螺旋半径叠加
      const hx = Math.cos(f * 9 + i * 0.01) * radius * 0.12;
      const hz = Math.sin(f * 9 + i * 0.01) * radius * 0.12;
      pos[i * 3] = tx + hx;
      pos[i * 3 + 1] = ty;
      pos[i * 3 + 2] = tz + hz;
      alpha[i] = Math.max(0, this._burstLife[i] / this._burstMaxLife[i]) * (1 - smooth(0.75, 1, f));
    }
    g.attributes.position.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
    this.burst.points.visible = true;
  }

  _pushTrail(p) {
    const slots = this.trail.slots;
    slots.push({ x: p.x, y: p.y, z: p.z, life: 1 });
    if (slots.length > this.trail.max) slots.shift();
    const g = this.trail.geometry;
    const pos = g.attributes.position.array;
    const col = g.attributes.aColor.array;
    const alpha = g.attributes.aAlpha.array;
    for (let i = 0; i < this.trail.max; i++) {
      const s = slots[i];
      if (!s) {
        alpha[i] = 0;
        continue;
      }
      pos[i * 3] = s.x;
      pos[i * 3 + 1] = s.y;
      pos[i * 3 + 2] = s.z;
      // 淡蓝金色渐变：越新的拖尾点越偏金，越旧越偏蓝
      const k = this.trail.max > 1 ? i / (this.trail.max - 1) : 0;
      col[i * 3] = 0.55 + 0.45 * k;
      col[i * 3 + 1] = 0.75 + 0.07 * k;
      col[i * 3 + 2] = 1.0 - 0.55 * k;
      alpha[i] = s.life * 0.7;
    }
    g.attributes.position.needsUpdate = true;
    g.attributes.aColor.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
  }

  _updateTrail(dt) {
    for (const s of this.trail.slots) s.life -= dt * 0.9;
    this.trail.slots = this.trail.slots.filter((s) => s.life > 0);
  }

  _projectTrackPoints() {
    // 把翅膀上的追踪点投影到屏幕，驱动 HUD 标注
    const w = window.innerWidth;
    const h = window.innerHeight;
    const v = new THREE.Vector3();
    const flap = this._flapAngle(this.elapsed);
    for (const { tp, dot, chip, coord } of this.trackEls) {
      const [ax, ay, az] = tp.anchor;
      // 翅膀扇动会带起锚点：绕身体轴旋转
      const side = ax < 0 ? -1 : 1;
      const rot = side * flap;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const lx = ax * cos + az * sin;
      const lz = -ax * sin + az * cos;
      v.set(
        this.butterfly.position.x + lx,
        this.butterfly.position.y + ay,
        this.butterfly.position.z + lz,
      ).project(this.camera);
      const x = (v.x * 0.5 + 0.5) * w;
      const y = (-v.y * 0.5 + 0.5) * h;
      const behind = v.z > 1;
      dot.style.display = behind ? 'none' : 'block';
      chip.style.display = behind ? 'none' : 'block';
      dot.style.left = `${x}px`;
      dot.style.top = `${y}px`;
      const offsetX = ax < 0 ? -150 : 18;
      chip.style.left = `${x + offsetX}px`;
      chip.style.top = `${y - 14}px`;
      coord.textContent = formatVec3(lx, ay, lz);
    }
  }

  dispose() {
    this.finished = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this._onResize);
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('pointermove', this._onPointerMove);
    this.canvas.removeEventListener('pointerup', this._onPointerUp);
    this.canvas.removeEventListener('pointercancel', this._onPointerUp);
    this.openBtn.removeEventListener('click', this._onOpenClick);
    this.skipBtn.removeEventListener('click', this._onSkipClick);
    this.nextBtn.removeEventListener('click', this._onNextClick);
    this.renderer?.dispose();
    this.root?.remove();
  }
}
