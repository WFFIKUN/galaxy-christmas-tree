import assert from 'node:assert/strict';
import test from 'node:test';
import { createTreeShare, readTreeShare, treeShareUrl } from '../src/storage/TreeShare.js';
import { sanitizeManifest } from '../supabase/functions/tree-share/validation.mjs';
import { handleTreeShareAction } from '../supabase/functions/tree-share/handler.mjs';

const VALID_JPEG =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AIyAD//Z';

const photoA = 'data:image/jpeg;base64,YWJj';
const photoB = 'data:image/jpeg;base64,ZGVm';
const greeting = '给朋友的圣诞树';
const snapshot = { greeting, blessing: { to: '给你', lines: ['圣诞快乐'] }, themeId: 'auroraIce' };
const settings = { storage: newStorage(), compress: async (url) => url };

function newStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

test('publishes the selected tree, uploads each new file once and skips reusable photos', async () => {
  const calls = [];
  const request = async (input) => {
    calls.push(input);
    if (input.action === 'begin') {
      const manifest = sanitizeManifest(input.manifest, input.shareId);
      assert.equal(manifest.greeting, greeting);
      assert.deepEqual(manifest.blessing, snapshot.blessing);
      assert.equal(manifest.themeId, 'auroraIce');
      assert.deepEqual(manifest.photos.map((photo) => photo.fileId), ['photo-1', 'photo-1', 'photo-2']);
      assert.equal(manifest.files[0].sha256, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
      return { uploadedIds: ['photo-1'] };
    }
    if (input.action === 'finish') return { shareId: input.shareId };
  };
  const shareId = await createTreeShare({ ...snapshot, photos: [photoA, photoA, photoB] }, {
    ...settings, storage: newStorage(), request,
  });
  assert.deepEqual(calls.map((call) => call.action), ['begin', 'upload', 'finish']);
  assert.equal(calls[1].fileId, 'photo-2');
  assert.equal(calls[1].dataUrl, photoB);
  assert.equal(calls[2].shareId, shareId);
  assert.match(calls[0].browserKey, /^[a-f0-9]{64}$/);
  assert.match(calls[0].managementKey, /^[a-f0-9]{64}$/);
});

test('after an ambiguous finish, retries the same session without losing the published link', async () => {
  const storage = newStorage();
  const requested = [];
  let published = false;
  const request = async (input) => {
    requested.push([input.action, input.shareId]);
    if (input.action === 'begin') return { uploadedIds: published ? ['photo-1'] : [] };
    if (input.action === 'finish') {
      if (!published) {
        published = true;
        throw new Error('连接中断');
      }
      return { shareId: input.shareId };
    }
  };
  const share = { ...snapshot, photos: [photoA] };
  const options = { ...settings, storage, request };
  await assert.rejects(createTreeShare(share, options), /连接中断/);
  const shareId = await createTreeShare(share, options);
  assert.deepEqual(requested, [
    ['begin', shareId], ['upload', shareId], ['finish', shareId],
    ['begin', shareId], ['finish', shareId],
  ]);
  const newId = await createTreeShare(share, options);
  assert.notEqual(newId, shareId);
});

test('reads a link without touching browser credentials and keeps the GitHub Pages subpath', async () => {
  const shareId = '95c39200-6ebb-4ee8-8fd1-fc323b236d3b';
  const url = treeShareUrl(shareId, 'https://example.com/galaxy-christmas-tree/?old=1#photos');
  assert.equal(url, 'https://example.com/galaxy-christmas-tree/?s=' + shareId);
  const complete = { ...snapshot, photos: [{ id: 'photo-1-0', url: 'https://img.example/a.jpg' }] };
  const read = await readTreeShare(shareId, { request: async (input) => {
    assert.deepEqual(input, { action: 'read', shareId });
    return { snapshot: complete };
  } });
  assert.deepEqual(read, complete);
});

test('begin filters out missing storage objects from uploadedIds and keeps existing ones', async () => {
  const shareId = '95c39200-6ebb-4ee8-8fd1-fc323b236d3b';
  const browserId = '12345678-1234-4234-8234-123456789abc';
  const key64 = 'a'.repeat(64);
  const refs = [
    { file_id: 'photo-1', object_id: 'obj-1' },
    { file_id: 'photo-2', object_id: 'obj-2' },
  ];
  const objs = [
    { id: 'obj-1', storage_path: 'u/missing.jpg' },
    { id: 'obj-2', storage_path: 'u/present.jpg' },
  ];

  const db = {
    async rpc() {
      return {
        data: { shareId, newBytes: 0, uploadedIds: ['photo-1', 'photo-2'], reusedIds: ['photo-1', 'photo-2'] },
        error: null,
      };
    },
    from(table) {
      const rows = table === 'tree_share_object_refs' ? refs : objs;
      return {
        select() {
          return {
            eq() { return this; },
            in() { return Promise.resolve({ data: rows, error: null }); },
          };
        },
      };
    },
    storage: {
      from() {
        return {
          async createSignedUrls(paths) {
            return {
              data: paths.map((p) =>
                p === 'u/present.jpg'
                  ? { path: p, signedUrl: 'https://example.test/present', error: null }
                  : { path: p, signedUrl: null, error: 'Object not found' }
              ),
              error: null,
            };
          },
        };
      },
    },
  };

  const result = await handleTreeShareAction(
    {
      protocolVersion: 1,
      action: 'begin',
      browserId,
      browserKey: key64,
      shareId,
      managementKey: key64,
      manifest: {
        greeting: 'Hi',
        blessing: { to: '', lines: [] },
        themeId: 'pinkGold',
        photos: [{ fileId: 'photo-1' }, { fileId: 'photo-2' }],
        files: [
          { fileId: 'photo-1', bytes: 100, sha256: 'a'.repeat(64) },
          { fileId: 'photo-2', bytes: 100, sha256: 'b'.repeat(64) },
        ],
      },
    },
    db,
    'c'.repeat(64)
  );

  assert.deepEqual(result.uploadedIds, ['photo-2']);
  assert.deepEqual(result.reusedIds, ['photo-2']);
});

test('upload skips existing storage object when ready, and repairs missing object without double-charging', async () => {
  const shareId = '95c39200-6ebb-4ee8-8fd1-fc323b236d3b';
  const browserId = '12345678-1234-4234-8234-123456789abc';
  const key64 = 'a'.repeat(64);
  let uploadCalls = 0;
  let rpcActions = [];
  const presentPaths = new Set(['u/present.jpg']);

  const db = {
    async rpc(_name, { p_action }) {
      rpcActions.push(p_action);
      return {
        data: { ready: true, path: presentPaths.has('u/repaired.jpg') ? 'u/present.jpg' : 'u/repaired.jpg' },
        error: null,
      };
    },
    storage: {
      from() {
        return {
          async createSignedUrls(paths) {
            return {
              data: paths.map((p) =>
                presentPaths.has(p)
                  ? { path: p, signedUrl: 'https://example.test/ok', error: null }
                  : { path: p, signedUrl: null, error: 'Object not found' }
              ),
              error: null,
            };
          },
          async upload(path) {
            uploadCalls++;
            presentPaths.add(path);
            return { error: null };
          },
        };
      },
    },
  };

  // Missing object gets repaired via upload
  const repaired = await handleTreeShareAction(
    {
      protocolVersion: 1,
      action: 'upload',
      browserId,
      browserKey: key64,
      shareId,
      managementKey: key64,
      fileId: 'photo-1',
      dataUrl: VALID_JPEG,
    },
    db
  );
  assert.equal(repaired.repaired, true);
  assert.equal(uploadCalls, 1);
  assert.deepEqual(rpcActions, ['upload-start']);

  // Existing object is skipped
  const reused = await handleTreeShareAction(
    {
      protocolVersion: 1,
      action: 'upload',
      browserId,
      browserKey: key64,
      shareId,
      managementKey: key64,
      fileId: 'photo-1',
      dataUrl: VALID_JPEG,
    },
    db
  );
  assert.equal(reused.reused, true);
  assert.equal(uploadCalls, 1);
});
