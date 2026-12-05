import assert from 'node:assert/strict';
import test from 'node:test';
import { PhotoFireworks, fireworkPhotoLayout, sampleFireworkImage } from '../src/scene/PhotoFireworks.js';
import { Experience } from '../src/scene/Experience.js';
import { Controls } from '../src/ui/Controls.js';

test('photo bursts fit the side slots on desktop and stay above the tree on portrait screens', () => {
  for (const aspect of [0.45, 1, 1.8, 3]) {
    const right = fireworkPhotoLayout(1280, 720, aspect, 0);
    const left = fireworkPhotoLayout(1280, 720, aspect, 1);
    assert.ok(right.x - right.width * 0.60 >= 1280 * 0.65);
    assert.ok(left.x + left.width * 0.60 <= 1280 * 0.35);
    assert.ok(Math.abs(right.width / right.height - aspect) < 1e-6);
    const portrait = fireworkPhotoLayout(390, 844, aspect, 0);
    assert.equal(portrait.x, 195);
    assert.ok(portrait.y + portrait.height * 0.60 < 844 * 0.44);
  }
});

test('particles keep the source colors and skip transparent pixels', () => {
  const cloud = sampleFireworkImage(new Uint8ClampedArray([
    20, 40, 80, 255, 255, 100, 0, 0, 90, 210, 255, 255,
  ]), 3, 1);
  assert.equal(cloud.positions.length, 6);
  assert.deepEqual(Array.from(cloud.colors), [20, 40, 80, 90, 210, 255].map(n => Math.fround(n / 255)));
  assert.ok(cloud.positions[0] < cloud.positions[3]);
});

test('fireworks play one photo at a time, skip failures and end after one pass', async () => {
  const events = [];
  const seen = [];
  const image = sampleFireworkImage(new Uint8ClampedArray([180, 120, 90, 255]), 1, 1);
  const show = new PhotoFireworks(active => events.push(active), async id => {
    seen.push(id);
    if (id === 'bad') throw Error('decode failed');
    return image;
  });
  assert.equal(show.start(['a', 'bad', 'b']), true);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(seen, ['a']);
  show.update(10, false, 1280, 720);
  assert.deepEqual(seen, ['a']);
  show.update(10, true, 1280, 720);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(seen, ['a', 'bad', 'b']);
  assert.equal(show.playing, true);
  show.update(10, true, 1280, 720);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(show.playing, false);
  assert.deepEqual(events, [true, false]);
  show.dispose();
});

test('an empty photo show waits for the countdown, starts its finale once and can stop', () => {
  const events = [];
  const completions = [];
  const show = new PhotoFireworks(active => events.push(active), () => assert.fail('No photo should be decoded'),
    complete => completions.push(complete));
  assert.equal(show.start([]), true);
  show.update(0.5, false, 1280, 720);
  assert.equal(completions.length, 0);
  show.update(0.5, true, 1280, 720);
  show.update(0.5, true, 1280, 720);
  assert.equal(completions.length, 1);
  assert.equal(show.playing, true);
  assert.equal(show.scene.visible, false);
  show.stop();
  assert.equal(show.start([]), true);
  show.update(1, true, 1280, 720);
  completions[0]();
  assert.equal(show.playing, true);
  completions[1]();
  assert.equal(show.playing, false);
  assert.deepEqual(events, [true, false, true, false]);
  show.dispose();
});

test('stopping a show discards a photo that finishes decoding later', async () => {
  let finish;
  const show = new PhotoFireworks(() => {}, () => new Promise(resolve => { finish = resolve; }));
  show.start(['a']);
  show.stop();
  finish(sampleFireworkImage(new Uint8ClampedArray([180, 120, 90, 255]), 1, 1));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(show.playing, false);
  assert.equal(show.scene.visible, false);
  show.dispose();
});

test('sharp image detail only contributes while the particles hold their photo shape', async () => {
  const frame = sampleFireworkImage(new Uint8ClampedArray([180, 120, 90, 255]), 1, 1);
  frame.source = { width: 720, height: 960 };
  const show = new PhotoFireworks(() => {}, async () => frame);
  show.start(['portrait']);
  await new Promise(resolve => setImmediate(resolve));
  show.update(1.2, true, 1280, 720);
  assert.equal(show.detail.visible, false);
  show.update(1, true, 1280, 720);
  assert.equal(show.detail.visible, true);
  assert.equal(show.detail.material.uniforms.u_image.value.image, frame.source);
  let disposed = false;
  show.detail.material.uniforms.u_image.value.addEventListener('dispose', () => { disposed = true; });
  show.update(1.7, true, 1280, 720);
  assert.equal(show.detail.visible, false);
  show.stop();
  assert.equal(disposed, true);
  show.dispose();
});

test('unbound sparks have their own wider burst area and separate trail samples', async () => {
  const frame = sampleFireworkImage(new Uint8ClampedArray([180, 120, 90, 255]), 1, 1);
  frame.aspect = 3 / 4;
  const show = new PhotoFireworks(() => {}, async () => frame);
  show.start(['portrait']);
  await new Promise(resolve => setImmediate(resolve));
  show.update(1.20, true, 1440, 810);
  const photo = show.uniforms.u_extent.value;
  const burst = show.uniforms.u_sparkExtent.value;
  assert.ok(burst.x > photo.x * 0.65 && burst.y > photo.y * 0.54);
  const trails = show.sparks.geometry.getAttribute('position');
  assert.equal(trails.count, 228 * 6);
  assert.equal(trails.getX(0), trails.getX(1));
  assert.ok(trails.getY(0) < trails.getY(1));
  show.update(0, true, 390, 844);
  assert.ok(burst.y < (2 * 8 * Math.tan(Math.PI / 10)) * 0.20);
  show.dispose();
});

test('a photo show waits for the tree, counts down, and returns to tree form without scattering', () => {
  let prepared = 0;
  const modes = [];
  globalThis.window = { matchMedia: () => ({ matches: false }) };
  const experience = Object.assign(Object.create(Experience.prototype), {
    mode: 'SCATTER',
    countdownElapsed: null,
    fireworkCountdown: false,
    photoWall: { items: [{ dataUrl: 'portrait' }] },
    photoFireworks: { start: () => true },
    treeParticles: { prepareCountdown: () => prepared++ },
    setMode(mode) { this.mode = mode; modes.push(mode); this.cancelCountdown(); },
  });
  assert.equal(experience.startPhotoFireworks(), true);
  assert.equal(experience.fireworkCountdown, true);
  experience._advanceCountdown(0.8, false);
  assert.equal(prepared, 0);
  experience._advanceCountdown(0.1, true);
  assert.equal(prepared, 1);
  assert.equal(experience.countdownElapsed, 0);
  for (const expected of [1, 2, 3]) {
    experience._advanceCountdown(1, true);
    assert.equal(experience.countdownElapsed, expected);
    assert.equal(experience.fireworkCountdown, true);
  }
  experience._advanceCountdown(0.6, true);
  assert.equal(experience.countdownElapsed, null);
  assert.equal(experience.fireworkCountdown, false);
  assert.deepEqual(modes, ['TREE']);
});

test('clearing the opening blessing leaves the photo countdown scheduled', () => {
  let cancelled = 0;
  const experience = { fireworkCountdown: true, cancelCountdown: () => cancelled++ };
  const controls = Object.assign(Object.create(Controls.prototype), {
    experience, finale: { cancel() {} }, poetryRunId: 0, poetryTimers: [],
  });
  controls.cancelIntroPoetry();
  assert.equal(cancelled, 0);
  experience.fireworkCountdown = false;
  controls.cancelIntroPoetry();
  assert.equal(cancelled, 1);
});
