import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LETTER_LINES,
  LETTER_SIGNATURE,
  LETTER_DATE,
  LETTER_ENVELOPE_TO,
  nextLetterStage,
  dissolveDurationMs,
  dissolveProgress,
  createDissolveParticles,
  stepDissolveParticle,
  dissolveParticleAlpha,
} from '../src/ui/LetterIntro.js';

// 信件文案必须逐字等于用户 2026-12-09 截图全文，不得改动。
test('letter copy matches the screenshot text exactly', () => {
  assert.deepEqual(LETTER_LINES, [
    '见字如面，展信舒颜。',
    '当第一片雪花落在窗前，',
    '我把这一年的想念，',
    '悄悄托付给了圣诞老人——',
    '请他驾着雪橇，穿过漫天星光，',
    '把平安、健康和好运，',
    '一一送到你的身边。',
    '愿你这个冬天，有热茶、有笑声，',
    '有人惦记，也有星光，',
    '照亮你回家的路。',
  ]);
  assert.equal(LETTER_SIGNATURE, '—— 一直惦记你的人');
  assert.equal(LETTER_DATE, '2026年·圣诞夜');
  assert.equal(LETTER_ENVELOPE_TO, 'To：亲爱的你');
});

test('letter stage machine walks envelope -> letter -> dissolving -> hidden', () => {
  let stage = 'hidden';
  stage = nextLetterStage(stage, 'show');
  assert.equal(stage, 'envelope');
  stage = nextLetterStage(stage, 'open');
  assert.equal(stage, 'opening');
  stage = nextLetterStage(stage, 'opened');
  assert.equal(stage, 'letter');
  stage = nextLetterStage(stage, 'enter');
  assert.equal(stage, 'dissolving');
  stage = nextLetterStage(stage, 'done');
  assert.equal(stage, 'hidden');
});

test('skip dissolves from the envelope and follows the same path', () => {
  assert.equal(nextLetterStage('envelope', 'skip'), 'dissolving');
  assert.equal(nextLetterStage('letter', 'skip'), 'dissolving');
  assert.equal(nextLetterStage('opening', 'skip'), 'dissolving');
});

test('invalid stage events are ignored', () => {
  assert.equal(nextLetterStage('envelope', 'enter'), 'envelope');
  assert.equal(nextLetterStage('letter', 'open'), 'letter');
  assert.equal(nextLetterStage('hidden', 'enter'), 'hidden');
  assert.equal(nextLetterStage('dissolving', 'open'), 'dissolving');
});

test('dissolve lasts about 2.4s normally and 1.2s when skipped', () => {
  assert.equal(dissolveDurationMs({ fast: false }), 2400);
  assert.equal(dissolveDurationMs({ fast: true }), 1200);
  assert.equal(dissolveDurationMs(), 2400);
  assert.equal(dissolveProgress(0, 2400), 0);
  assert.equal(dissolveProgress(1200, 2400), 0.5);
  assert.equal(dissolveProgress(2400, 2400), 1);
  assert.equal(dissolveProgress(9999, 2400), 1);
  assert.equal(dissolveProgress(100, 0), 1);
});

test('dissolve particles are sampled inside the letter rect', () => {
  const rect = { x: 10, y: 20, width: 300, height: 400 };
  const particles = createDissolveParticles(rect, 50, () => 0.5);
  assert.equal(particles.length, 50);
  for (const p of particles) {
    assert.equal(p.x, 10 + 0.5 * 300);
    assert.equal(p.y, 20 + 0.5 * 400);
    assert.ok(p.size >= 1 && p.size <= 3.6);
    assert.ok(p.vy < 0, 'particles drift upward');
    assert.ok(p.maxLife > 1.6);
    assert.equal(p.gold, true, 'rand 0.5 is below the 0.62 gold threshold');
  }
  assert.deepEqual(createDissolveParticles(rect, 0), []);
  assert.deepEqual(createDissolveParticles(rect, -3), []);
});

test('dissolve particles wait out their delay, rise, then expire', () => {
  const [p] = createDissolveParticles({ x: 0, y: 0, width: 10, height: 10 }, 1, () => 0.5);
  const startY = p.y;
  assert.equal(stepDissolveParticle(p, 0.5), true);
  assert.equal(p.life, 0, 'still in delay, life does not advance');
  assert.equal(stepDissolveParticle(p, 0.5), true);
  assert.ok(p.life > 0);
  assert.ok(p.y < startY, 'particle moved upward after its delay');
  assert.ok(dissolveParticleAlpha(p) >= 0 && dissolveParticleAlpha(p) <= 1);
  p.life = p.maxLife;
  assert.equal(stepDissolveParticle(p, 0.01), false);
});

test('dissolve particle alpha fades in then out', () => {
  const p = { delay: 0, life: 0, maxLife: 2, size: 2 };
  assert.equal(dissolveParticleAlpha(p), 0);
  p.life = 0.2;
  assert.ok(Math.abs(dissolveParticleAlpha(p) - 0.5) < 1e-9);
  p.life = 0.4;
  assert.equal(dissolveParticleAlpha(p), 1);
  p.life = 1.2;
  assert.ok(Math.abs(dissolveParticleAlpha(p) - 0.5) < 1e-9);
  p.life = 2;
  assert.equal(dissolveParticleAlpha(p), 0);
  const delayed = { delay: 0.5, life: 0, maxLife: 2, size: 2 };
  assert.equal(dissolveParticleAlpha(delayed), 0);
});
