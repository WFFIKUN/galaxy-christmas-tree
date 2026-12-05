import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitizeManifest } from '../supabase/functions/tree-share/validation.mjs';

test('keeps optional firework text in shared blessings and bounds both fields', () => {
  const shareId = '12345678-1234-4123-8123-123456789abc';
  const blessing = { to: '给你', lines: ['圣诞快乐'] };
  const manifest = { photos: [], files: [], blessing };
  assert.deepEqual(sanitizeManifest(manifest, shareId).blessing, blessing);

  manifest.blessing = {
    ...blessing,
    sender: '  小雪  ',
    fireworkText: '  愿你 天天开心' + '！'.repeat(24),
  };
  assert.deepEqual(sanitizeManifest(manifest, shareId).blessing, {
    ...blessing,
    sender: '小雪',
    fireworkText: ('愿你 天天开心' + '！'.repeat(24)).slice(0, 24),
  });

  manifest.blessing = { ...blessing, sender: '雪'.repeat(20), fireworkText: ' ' };
  assert.deepEqual(sanitizeManifest(manifest, shareId).blessing, {
    ...blessing,
    sender: '雪'.repeat(16),
  });
});
