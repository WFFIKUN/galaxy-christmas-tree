import assert from 'node:assert/strict';
import test from 'node:test';
import { canvasPoint, setupMobileLandscape } from '../src/ui/MobileLandscape.js';

test('the landscape entry moves to the corner after four seconds and stays usable', (t) => {
  const { button, portrait } = mockPage(t);
  setupMobileLandscape(button, false);
  assert.equal(button.hidden, true);
  portrait.matches = false;
  setupMobileLandscape(button, true);
  assert.equal(button.hidden, true);
  portrait.matches = true;
  setupMobileLandscape(button, true);
  assert.equal(button.hidden, false);
  assert.ok(button.classList.contains('landscape-toggle-intro'));
  t.mock.timers.tick(3999);
  assert.ok(button.classList.contains('landscape-toggle-intro'));
  t.mock.timers.tick(1);
  assert.equal(button.hidden, false);
  assert.equal(button.classList.contains('landscape-toggle-intro'), false);
  button.dispatchEvent(new Event('click'));
  assert.equal(button.textContent, '退出横屏');
});

test('entering and leaving landscape preserve the active view and map touches to the rotated canvas', (t) => {
  const { button, portrait, classes } = mockPage(t);
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, right: 390 }) };
  setupMobileLandscape(button, true);
  button.dispatchEvent(new Event('click'));
  assert.ok(classes.has('landscape-rotated'));
  assert.equal(button.textContent, '退出横屏');
  t.mock.timers.tick(4000);
  assert.equal(button.hidden, false);
  assert.equal(button.classList.contains('landscape-toggle-intro'), false);
  assert.deepEqual(canvasPoint(canvas, 310, 125), [125, 80]);

  portrait.matches = false;
  portrait.dispatchEvent(new Event('change'));
  assert.equal(classes.has('landscape-rotated'), false);
  assert.deepEqual(canvasPoint(canvas, 310, 125), [310, 125]);

  portrait.matches = true;
  portrait.dispatchEvent(new Event('change'));
  assert.ok(classes.has('landscape-rotated'));
  button.dispatchEvent(new Event('click'));
  assert.equal(classes.has('landscape-rotated'), false);
  assert.equal(button.hidden, true);
});

function mockPage(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const portrait = Object.assign(new EventTarget(), { matches: true });
  const buttonClasses = new Set();
  const button = Object.assign(new EventTarget(), {
    hidden: true,
    textContent: '横屏',
    classList: {
      contains: name => buttonClasses.has(name),
      toggle(name, value) {
        if (value) buttonClasses.add(name);
        else buttonClasses.delete(name);
      },
    },
  });
  const classes = new Set();
  globalThis.window = Object.assign(new EventTarget(), { matchMedia: () => portrait, setTimeout, clearTimeout });
  globalThis.document = {
    body: {
      classList: {
        contains: name => classes.has(name),
        toggle(name, value) {
          if (value) classes.add(name);
          else classes.delete(name);
        },
      },
    },
  };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });
  return { button, portrait, classes };
}
