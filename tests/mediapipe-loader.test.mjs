import assert from 'node:assert/strict';
import test from 'node:test';
import { createMediaPipeAssetLoader } from '../src/interaction/MediaPipeAssetLoader.js';

function createMockCacheStorage() {
  const stores = new Map();
  return {
    stores,
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        async match(key) {
          const entry = store.get(key);
          return entry ? entry.clone() : undefined;
        },
        async put(key, response) {
          store.set(key, response.clone());
        },
      };
    },
  };
}

function makeStreamResponse(chunks, { status = 200, contentType = 'application/octet-stream', totalBytes } = {}) {
  const resolvedTotal = totalBytes ?? chunks.reduce((s, c) => s + c.byteLength, 0);
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: {
      'content-type': contentType,
      'content-length': String(resolvedTotal),
    },
  });
}

test('multi-source race picks fastest valid mirror and aborts slower mirrors', async () => {
  const abortedUrls = [];
  const fastPayload = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);

  const fetchFn = (url, { signal }) => {
    if (url.includes('slow')) {
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => {
          abortedUrls.push(url);
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        });
      });
    }
    return Promise.resolve(makeStreamResponse([fastPayload]));
  };

  const loader = createMediaPipeAssetLoader({ fetchFn, cacheStorage: null });
  const bytes = await loader.loadAsset({
    cacheKey: 'test.bin',
    urls: ['https://slow.example/test.bin', 'https://fast.example/test.bin'],
    expectedBytes: fastPayload.byteLength,
    minBytes: 4,
  });

  assert.deepEqual(bytes, fastPayload);
  assert.deepEqual(abortedUrls, ['https://slow.example/test.bin']);
});

test('multi-source race ignores 404 and text/html fallback pages', async () => {
  const validPayload = new Uint8Array(64).fill(9);

  const fetchFn = async (url) => {
    if (url.includes('notfound')) {
      return new Response('missing', { status: 404, headers: { 'content-type': 'text/plain' } });
    }
    if (url.includes('html')) {
      return new Response('<html>blocked</html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
    return new Promise((resolve) =>
      setTimeout(() => resolve(makeStreamResponse([validPayload])), 15)
    );
  };

  const loader = createMediaPipeAssetLoader({ fetchFn, cacheStorage: null });
  const bytes = await loader.loadAsset({
    cacheKey: 'model.task',
    urls: ['https://notfound.example/a', 'https://html.example/b', 'https://cdn.example/c'],
    expectedBytes: validPayload.byteLength,
    minBytes: 16,
  });

  assert.equal(bytes.byteLength, 64);
});

test('persists downloaded bytes in Cache API and reuses warm cache with zero network fetches', async () => {
  const cacheStorage = createMockCacheStorage();
  let networkCalls = 0;
  const payload = new Uint8Array([10, 20, 30, 40, 50]);

  const loader1 = createMediaPipeAssetLoader({
    fetchFn: async () => {
      networkCalls++;
      return makeStreamResponse([payload]);
    },
    cacheStorage,
  });

  const first = await loader1.loadAsset({
    cacheKey: 'cached.wasm',
    urls: ['https://cdn.example/cached.wasm'],
    expectedBytes: payload.byteLength,
    minBytes: 4,
    contentType: 'application/wasm',
  });
  assert.deepEqual(first, payload);
  assert.equal(networkCalls, 1);

  const loader2 = createMediaPipeAssetLoader({
    fetchFn: async () => {
      networkCalls++;
      throw new Error('should not hit network when cached');
    },
    cacheStorage,
  });

  const second = await loader2.loadAsset({
    cacheKey: 'cached.wasm',
    urls: ['https://cdn.example/cached.wasm'],
    expectedBytes: payload.byteLength,
    minBytes: 4,
    contentType: 'application/wasm',
  });
  assert.deepEqual(second, payload);
  assert.equal(networkCalls, 1);
});

test('deduplicates concurrent loadBundle calls and emits monotonic 0..100 progress', async () => {
  const callsByKey = new Map();
  const makeSized = (len, fill) => new Uint8Array(len).fill(fill);
  const loaderBytes = makeSized(60_000, 1);
  const wasmBytes = makeSized(1_200_000, 2);
  const modelBytes = makeSized(1_100_000, 3);

  const fetchFn = async (url) => {
    const key = url.endsWith('.js') ? 'js' : url.endsWith('.wasm') ? 'wasm' : 'model';
    callsByKey.set(key, (callsByKey.get(key) || 0) + 1);
    const data = key === 'js' ? loaderBytes : key === 'wasm' ? wasmBytes : modelBytes;
    const half = Math.floor(data.byteLength / 2);
    return new Promise((resolve) =>
      setTimeout(
        () => resolve(makeStreamResponse([data.subarray(0, half), data.subarray(half)])),
        15
      )
    );
  };

  const loader = createMediaPipeAssetLoader({ fetchFn, cacheStorage: createMockCacheStorage() });
  const progressEvents = [];

  const preloadPromise = loader.loadBundle({
    loaderFile: 'vision_wasm_internal.js',
    wasmFile: 'vision_wasm_internal.wasm',
  });
  const interactivePromise = loader.loadBundle({
    loaderFile: 'vision_wasm_internal.js',
    wasmFile: 'vision_wasm_internal.wasm',
    onProgress: (pct) => progressEvents.push(pct),
  });

  const [a, b] = await Promise.all([preloadPromise, interactivePromise]);
  assert.equal(a.loaderBytes.byteLength, loaderBytes.byteLength);
  assert.equal(b.wasmBytes.byteLength, wasmBytes.byteLength);
  assert.equal(b.modelBytes.byteLength, modelBytes.byteLength);

  // One winning request per asset (4 mirrors raced once per asset -> <= 4 attempts per asset, NOT 8)
  for (const key of ['js', 'wasm', 'model']) {
    assert.equal(callsByKey.get(key), 4);
  }

  assert.ok(progressEvents.length >= 2);
  assert.equal(progressEvents.at(-1), 100);
  for (let i = 1; i < progressEvents.length; i++) {
    assert.ok(progressEvents[i] > progressEvents[i - 1]);
  }
});
