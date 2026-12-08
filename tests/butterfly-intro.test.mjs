import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PHASES,
  PHASE_DURATIONS,
  TRACK_POINTS,
  MODE_BAR,
  PHASE_MODE,
  IntroPhaseMachine,
  generateButterflyPoints,
  scanPercentAt,
  formatCoord,
  formatVec3,
} from '../src/scene/ButterflyIntro.js';

test('butterfly points: wing count close to target, body and red spot included', () => {
  const d = generateButterflyPoints({ count: 10000, seed: 2026 });
  assert.ok(d.wingCount >= 9000, `wingCount ${d.wingCount}`);
  assert.ok(d.count > d.wingCount, 'body points included');
  assert.equal(d.positions.length, d.count * 3);
  assert.equal(d.colors.length, d.count * 3);
  assert.equal(d.sizes.length, d.count);
  assert.ok(Math.abs(d.wingSpan - 3.2) < 0.01);
  // 左右翅对称：正负 x 都有大量点
  let neg = 0;
  let pos = 0;
  for (let i = 0; i < d.count; i++) {
    const x = d.positions[i * 3];
    if (x < -0.2) neg += 1;
    if (x > 0.2) pos += 1;
  }
  assert.ok(neg > 3000 && pos > 3000, `neg ${neg} pos ${pos}`);
  // 颜色在合理范围（绿→蓝→紫渐变 + 红斑）
  let hasRed = false;
  for (let i = 0; i < d.count; i++) {
    const r = d.colors[i * 3];
    const g = d.colors[i * 3 + 1];
    const b = d.colors[i * 3 + 2];
    assert.ok(r >= 0 && r <= 1 && g >= 0 && g <= 1 && b >= 0 && b <= 1);
    if (r > 0.9 && g < 0.5) hasRed = true;
  }
  assert.ok(hasRed, 'red spot present');
});

test('butterfly points: mini butterflies are smaller and fewer', () => {
  const d = generateButterflyPoints({ count: 1800, scale: 0.3, seed: 3001 });
  assert.ok(d.wingCount >= 1600, `wingCount ${d.wingCount}`);
  assert.ok(Math.abs(d.wingSpan - 0.96) < 0.02);
  let maxAbs = 0;
  for (let i = 0; i < d.count; i++) {
    maxAbs = Math.max(maxAbs, Math.abs(d.positions[i * 3]), Math.abs(d.positions[i * 3 + 1]));
  }
  assert.ok(maxAbs < 1.1, `maxAbs ${maxAbs}`);
});

test('butterfly points: deterministic for same seed', () => {
  const a = generateButterflyPoints({ count: 500, seed: 42 });
  const b = generateButterflyPoints({ count: 500, seed: 42 });
  assert.deepEqual(Array.from(a.positions), Array.from(b.positions));
});

test('phase machine: gift waits, then advances in order to done', () => {
  const seen = [];
  const m = new IntroPhaseMachine({ onPhaseChange: (p) => seen.push(p) });
  assert.equal(m.phase, PHASES.GIFT);
  m.update(10);
  assert.equal(m.phase, PHASES.GIFT, 'gift waits for a click');
  m.openGift();
  assert.equal(m.phase, PHASES.OPENING);
  const order = [PHASES.SCAN, PHASES.FLIGHT, PHASES.BURST, PHASES.CONVERGE, PHASES.FADE, PHASES.DONE];
  for (const next of order) {
    const dur = PHASE_DURATIONS[m.phase];
    m.update(dur + 0.05);
    assert.equal(m.phase, next, `expected ${next}, got ${m.phase}`);
  }
  assert.ok(m.finished);
  assert.deepEqual(seen, [PHASES.OPENING, ...order]);
});

test('phase machine: skip jumps straight to fade from any phase', () => {
  for (const start of [PHASES.GIFT, PHASES.SCAN, PHASES.FLIGHT, PHASES.BURST]) {
    const m = new IntroPhaseMachine();
    if (start !== PHASES.GIFT) {
      m.openGift();
      while (m.phase !== start) m.update(PHASE_DURATIONS[m.phase] + 0.01);
    }
    m.skip();
    assert.equal(m.phase, PHASES.FADE);
    m.update(PHASE_DURATIONS[PHASES.FADE] + 0.01);
    assert.ok(m.finished);
  }
});

test('phase machine: scan percent goes 0 to 100 monotonically', () => {
  const m = new IntroPhaseMachine();
  m.openGift();
  m.update(PHASE_DURATIONS[PHASES.OPENING] + 0.01);
  assert.equal(m.phase, PHASES.SCAN);
  assert.equal(m.scanPercent(), 0);
  let prev = 0;
  for (let i = 0; i < 10; i++) {
    m.update(PHASE_DURATIONS[PHASES.SCAN] / 10);
    const p = m.scanPercent();
    assert.ok(p >= prev && p <= 100, `percent ${p}`);
    prev = p;
  }
  assert.equal(m.scanPercent(), 100);
});

test('scanPercentAt helper: eased 0..100', () => {
  assert.equal(scanPercentAt(0, 3.5), 0);
  assert.equal(scanPercentAt(3.5, 3.5), 100);
  assert.equal(scanPercentAt(10, 3.5), 100);
  assert.ok(scanPercentAt(1.75, 3.5) > 30 && scanPercentAt(1.75, 3.5) < 70);
});

test('HUD data: 7 track points, 6 modes, every phase has a highlighted mode', () => {
  assert.equal(TRACK_POINTS.length, 7);
  assert.deepEqual(TRACK_POINTS.map((t) => t.id), ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7']);
  for (const tp of TRACK_POINTS) {
    assert.equal(tp.anchor.length, 3);
    assert.ok(tp.label.length > 0);
  }
  assert.equal(MODE_BAR.length, 6);
  for (const phase of Object.values(PHASES)) {
    if (phase === PHASES.DONE) continue;
    assert.ok(PHASE_MODE[phase], `phase ${phase} has a mode`);
    assert.ok(MODE_BAR.some((m) => m.id === PHASE_MODE[phase]));
  }
});

test('formatCoord/formatVec3 match HUD style', () => {
  assert.equal(formatCoord(0), '+0.00');
  assert.equal(formatCoord(-2.06), '−2.06');
  assert.equal(formatCoord(0.72), '+0.72');
  assert.equal(formatVec3(0, -2.06, 0.72), 'X+0.00 Y−2.06 Z+0.72');
});
