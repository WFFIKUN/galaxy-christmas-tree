// tree-share 单文件版：把 validation.mjs + handler.mjs 合并进 index.ts，
// 供 Supabase 控制台 Edge Functions 编辑器直接粘贴部署（CLI 部署请用原来的三个文件）。
// 由脚本自动生成，改逻辑请改三个源文件后重新生成。

const FILE_LIMIT = 300 * 1024;
const BROWSER_LIMIT = 20_000_000;
const GLOBAL_LIMIT = 200_000_000;
const MAX_PHOTOS = 25;
const ALLOWED_THEMES = new Set([
  'pinkGold',
  'auroraIce',
  'classicEmerald',
  'violetNebula',
]);

const validId = (value) =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

const validKey = (value) =>
  typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

const validFileId = (value) =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value);

const text = (value, max) => String(value || '').slice(0, max);

async function hash(value) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function sanitizeManifest(value, shareId) {
  if (
    !validId(shareId) ||
    !value ||
    typeof value !== 'object' ||
    !Array.isArray(value.photos) ||
    value.photos.length > MAX_PHOTOS ||
    !Array.isArray(value.files) ||
    value.files.length > MAX_PHOTOS
  ) {
    throw new Error(`分享照片清单无效或超过 ${MAX_PHOTOS} 张上限`);
  }

  const ids = new Set();
  const used = new Set();
  const aliases = new Map();
  const hashes = new Map();
  let totalBytes = 0;

  const files = value.files
    .map((file) => {
      if (
        !file ||
        !validFileId(file.fileId) ||
        ids.has(file.fileId) ||
        !Number.isInteger(file.bytes) ||
        file.bytes < 1 ||
        file.bytes > FILE_LIMIT ||
        !validKey(file.sha256)
      ) {
        throw new Error('照片清单无效或单张超过 300KB');
      }
      ids.add(file.fileId);
      const previous = hashes.get(file.sha256);
      if (previous) {
        if (previous.bytes !== file.bytes) {
          throw new Error('照片清单相同哈希长度不一致');
        }
        aliases.set(file.fileId, previous.fileId);
        return null;
      }
      const clean = { fileId: file.fileId, bytes: file.bytes, sha256: file.sha256 };
      hashes.set(file.sha256, clean);
      totalBytes += file.bytes;
      return clean;
    })
    .filter(Boolean);

  const photos = value.photos.map((photo) => {
    if (!photo || !validFileId(photo.fileId) || !ids.has(photo.fileId)) {
      throw new Error('照片清单引用无效');
    }
    used.add(photo.fileId);
    return { fileId: aliases.get(photo.fileId) || photo.fileId };
  });

  if (used.size !== ids.size || totalBytes > BROWSER_LIMIT) {
    throw new Error('照片数量、引用或 20MB 容量不符合要求');
  }

  const greeting = text(value.greeting, 60).replace(/\s+/g, ' ').trim() || 'Merry Christmas';
  const rawBlessing = value.blessing && typeof value.blessing === 'object' ? value.blessing : {};
  const blessing = {
    to: text(rawBlessing.to, 40),
    lines: (Array.isArray(rawBlessing.lines) ? rawBlessing.lines : [])
      .slice(0, 12)
      .map((line) => text(line, 80)),
  };
  for (const [key, max] of [['sender', 16], ['fireworkText', 24]]) {
    const value = rawBlessing[key];
    if (typeof value !== 'string') continue;
    const line = Array.from(value.trim().replace(/\s+/g, ' ')).slice(0, max).join('');
    if (line) blessing[key] = line;
  }
  const themeId = ALLOWED_THEMES.has(value.themeId) ? value.themeId : 'pinkGold';

  return {
    version: 1,
    greeting,
    blessing,
    themeId,
    photos,
    files,
    totalBytes,
  };
}

async function validateJpeg(dataUrl) {
  if (
    typeof dataUrl !== 'string' ||
    dataUrl.length > (FILE_LIMIT * 4) / 3 + 40 ||
    !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(dataUrl)
  ) {
    throw new Error('仅支持 300KB 以内的 JPEG 照片');
  }

  let bytes;
  try {
    bytes = Uint8Array.from(atob(dataUrl.slice(23)), (c) => c.charCodeAt(0));
  } catch {
    throw new Error('照片编码无效');
  }

  if (
    bytes.length > FILE_LIMIT ||
    bytes.length < 4 ||
    bytes[0] !== 255 ||
    bytes[1] !== 216 ||
    bytes.at(-2) !== 255 ||
    bytes.at(-1) !== 217
  ) {
    throw new Error('JPEG 照片无效或已截断');
  }

  let offset = 2;
  let frame = 0;
  let scan = false;
  const components = new Map();
  const quantizers = new Set();
  const huffman = new Set();

  while (offset < bytes.length - 2) {
    if (bytes[offset++] !== 255) throw new Error('JPEG 段无效');
    while (offset < bytes.length && bytes[offset] === 255) offset++;
    const marker = bytes[offset++];
    if (marker === 217 && offset === bytes.length) break;
    if (marker === 0 || marker === 216 || marker === 217 || marker === undefined) {
      throw new Error('JPEG 段无效');
    }
    if (marker === 1 || (marker >= 208 && marker <= 215)) continue;
    if (offset + 2 > bytes.length - 2) throw new Error('JPEG 段已截断');
    const length = (bytes[offset] << 8) | bytes[offset + 1];
    if (length < 2 || offset + length > bytes.length - 2) throw new Error('JPEG 段已截断');

    if (marker === 219) {
      let position = offset + 2;
      while (position < offset + length) {
        const table = bytes[position++];
        const precision = table >> 4;
        if (precision > 1 || (table & 15) > 3) throw new Error('JPEG 量化表无效');
        quantizers.add(table & 15);
        position += precision ? 128 : 64;
      }
      if (position !== offset + length) throw new Error('JPEG 量化表已截断');
    }

    if (marker === 196) {
      let position = offset + 2;
      while (position < offset + length) {
        const table = bytes[position++];
        if ((table >> 4) > 1 || (table & 15) > 3 || position + 16 > offset + length) {
          throw new Error('JPEG 编码表无效');
        }
        let symbols = 0;
        let slots = 1;
        for (let i = 0; i < 16; i++) {
          const count = bytes[position++];
          symbols += count;
          slots = slots * 2 - count;
          if (slots < 0) throw new Error('JPEG 编码表无效');
        }
        if (!symbols || symbols > 256 || position + symbols > offset + length) {
          throw new Error('JPEG 编码表已截断');
        }
        position += symbols;
        huffman.add(table);
      }
    }

    if ([192, 193, 194].includes(marker)) {
      const height = (bytes[offset + 3] << 8) | bytes[offset + 4];
      const width = (bytes[offset + 5] << 8) | bytes[offset + 6];
      const count = bytes[offset + 7];
      if (frame || bytes[offset + 2] !== 8 || ![1, 3].includes(count) || length !== 8 + 3 * count) {
        throw new Error('JPEG 图像组件无效');
      }
      if (!height || !width || height > 900 || width > 900) {
        throw new Error('照片尺寸需在 900px 以内');
      }
      for (let i = 0; i < count; i++) {
        const start = offset + 8 + i * 3;
        const id = bytes[start];
        const sampling = bytes[start + 1];
        const quantizer = bytes[start + 2];
        if (
          components.has(id) ||
          !(sampling >> 4) ||
          (sampling >> 4) > 4 ||
          !(sampling & 15) ||
          (sampling & 15) > 4 ||
          quantizer > 3
        ) {
          throw new Error('JPEG 图像组件无效');
        }
        components.set(id, quantizer);
      }
      frame = marker;
    }

    if (marker === 218) {
      const count = bytes[offset + 2];
      const seen = new Set();
      if (!frame || !count || count > components.size || length !== 6 + 2 * count) {
        throw new Error('JPEG 扫描段无效');
      }
      const ss = bytes[offset + 3 + count * 2];
      const se = bytes[offset + 4 + count * 2];
      const ah = bytes[offset + 5 + count * 2] >> 4;
      if (ss > se || se > 63) throw new Error('JPEG 扫描段无效');
      const needsDc = frame !== 194 || (ss === 0 && ah === 0);
      const needsAc = frame !== 194 || se > 0;
      for (let i = 0; i < count; i++) {
        const id = bytes[offset + 3 + i * 2];
        const table = bytes[offset + 4 + i * 2];
        const quantizer = components.get(id);
        if (
          quantizer === undefined ||
          !quantizers.has(quantizer) ||
          seen.has(id) ||
          (needsDc && !huffman.has(table >> 4)) ||
          (needsAc && !huffman.has(16 + (table & 15)))
        ) {
          throw new Error('JPEG 扫描组件无效');
        }
        seen.add(id);
      }
      scan = true;
      offset += length;
      while (offset < bytes.length - 2) {
        if (bytes[offset] === 255) {
          let nextIndex = offset + 1;
          while (nextIndex < bytes.length && bytes[nextIndex] === 255) nextIndex++;
          const next = bytes[nextIndex];
          if (next === 0 && nextIndex === offset + 1) {
            offset += 2;
            continue;
          }
          if (next >= 208 && next <= 215) {
            offset = nextIndex + 1;
            continue;
          }
          if (next === 217 && nextIndex === bytes.length - 1) {
            offset = bytes.length - 2;
            break;
          }
          break;
        }
        offset++;
      }
      continue;
    }

    offset += length;
  }

  if (!frame || !scan) throw new Error('JPEG 缺少图像内容');
  for (const quantizer of components.values()) {
    if (!quantizers.has(quantizer)) throw new Error('JPEG 图像组件无效');
  }
  return { bytes, sha256: await hash(bytes) };
}

const BUCKET = 'tree-share-photos';

class ShareError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const KNOWN_ERRORS = new Set([
  '匿名凭证无效',
  '分享管理凭证无效',
  '无权更新此分享',
  '无权管理此分享',
  '上传会话不匹配',
  '此匿名浏览器累计分享超过 20MB',
  '全站分享空间达到 200MB 上限',
  '今天生成海报次数较多，请明天再试',
  '上传会话已关闭',
  '照片与上传清单不符',
  '该照片正在上传，请稍后重试',
  '照片尚未全部上传',
  '已发布分享不能取消',
  '云端分享正在清理中，请完成清理后重试',
  '此分享链接已失效，请重新分享',
  '照片正在清理，请稍后重试',
]);

async function rpcTransaction(db, action, input) {
  const { data, error } = await db.rpc('tree_share_transaction', {
    p_action: action,
    p_input: input,
  });
  if (error) {
    const known = KNOWN_ERRORS.has(error.message);
    throw new ShareError(
      known ? error.message : '分享服务暂时不可用，请稍后重试',
      known ? 400 : 503
    );
  }
  return data;
}

async function findExistingPaths(bucket, paths) {
  const unique = [...new Set((paths || []).filter((p) => typeof p === 'string' && p))];
  if (!unique.length) return new Set();
  const { data, error } = await bucket.createSignedUrls(unique, 60);
  if (error || !Array.isArray(data)) return new Set();
  return new Set(
    data.filter((item) => item && !item.error && item.signedUrl).map((item) => item.path)
  );
}

async function uploadOrVerifyExisting(bucket, path, bytes, sha256) {
  const { error } = await bucket.upload(path, bytes, {
    contentType: 'image/jpeg',
    upsert: false,
  });
  const status = Number(error?.statusCode);
  const settled = !error || (status >= 400 && status < 500 && status !== 408);

  if (error) {
    if (
      !['400', '409'].includes(String(error.statusCode)) &&
      !/already exists|duplicate/i.test(error.message || '')
    ) {
      const err = new ShareError('照片上传失败，请重试', 503);
      err.settled = settled;
      throw err;
    }
    const existing = await bucket.download(path);
    if (existing.error || !existing.data) {
      const err = new ShareError('已有照片无法核对，请重试', 503);
      err.settled = settled;
      throw err;
    }
    const actual = new Uint8Array(await existing.data.arrayBuffer());
    if (actual.length !== bytes.length || (await hash(actual)) !== sha256) {
      const err = new ShareError('已有照片与清单不符，不能覆盖');
      err.settled = settled;
      throw err;
    }
  }
}

async function cleanSharedFiles(db, auth) {
  const bucket = db.storage.from(BUCKET);
  const pending = await rpcTransaction(db, 'cleanup-list', auth);
  let freedBytes = 0;
  let cleanupPending = false;

  for (const file of pending.files || []) {
    try {
      const { error } = await bucket.remove([file.path]);
      if (error) throw error;
      const result = await rpcTransaction(db, 'cleanup-done', {
        ...auth,
        cleanupId: file.id,
      });
      freedBytes += result.freedBytes || 0;
    } catch {
      cleanupPending = true;
    }
  }

  const quota = await rpcTransaction(db, 'quota', auth);
  return {
    freedBytes,
    cleanupPending: cleanupPending || !!quota.clearing || !!quota.cleanupPending,
    quota,
  };
}

async function handleTreeShareAction(input, db, sourceHash = '') {
  if (!input || typeof input !== 'object') {
    throw new ShareError('请求格式无效');
  }

  if (input.action === 'read') {
    if (!validId(input.shareId)) throw new ShareError('分享链接无效');
    const { data, error } = await db
      .from('tree_shares')
      .select('snapshot, updated_at')
      .eq('share_id', input.shareId)
      .maybeSingle();

    if (error) throw new ShareError('分享服务暂时不可用', 503);
    if (!data) throw new ShareError('这份星河圣诞树尚未分享或已失效', 404);

    const snapshot = data.snapshot;
    const objects = snapshot?.objects || {};
    const photoRefs = Array.isArray(snapshot?.photos) ? snapshot.photos : [];
    let photos = [];
    if (photoRefs.length > 0) {
      const paths = [...new Set(photoRefs.map((p) => objects[p.fileId]))];
      if (paths.some((p) => typeof p !== 'string')) {
        throw new ShareError('照片暂时无法读取，请重试', 503);
      }

      const bucket = db.storage.from(BUCKET);
      const { data: urls, error: signError } = await bucket.createSignedUrls(paths, 3600);
      if (signError || !urls || urls.some((u) => u.error || !u.signedUrl)) {
        throw new ShareError('照片暂时无法读取，请重试', 503);
      }

      const urlMap = new Map(urls.map((u) => [u.path, u.signedUrl]));
      photos = photoRefs.map((p, index) => ({
        id: `${p.fileId}-${index}`,
        url: urlMap.get(objects[p.fileId]),
      }));
    }

    return {
      updatedAt: data.updated_at,
      snapshot: {
        version: 1,
        greeting: snapshot.greeting || 'Merry Christmas',
        blessing: snapshot.blessing || { to: '', lines: [] },
        themeId: snapshot.themeId || 'pinkGold',
        photos,
      },
    };
  }

  if (input.protocolVersion !== 1) {
    throw new ShareError('请刷新网页后重试');
  }
  if (!validId(input.browserId) || !validKey(input.browserKey)) {
    throw new ShareError('匿名凭证无效');
  }

  const auth = {
    browserId: input.browserId,
    browserHash: await hash(input.browserKey),
  };

  if (
    ![
      'quota',
      'list',
      'begin',
      'upload',
      'finish',
      'cancel',
      'revoke',
      'clear',
      'retry-cleanup',
    ].includes(input.action)
  ) {
    throw new ShareError('不支持的请求');
  }

  if (['begin', 'upload', 'finish', 'cancel'].includes(input.action)) {
    if (!validId(input.shareId) || !validKey(input.managementKey)) {
      throw new ShareError('分享管理凭证无效');
    }
    auth.shareId = input.shareId;
    auth.managementHash = await hash(input.managementKey);
  }

  if (input.action === 'revoke') {
    if (!validId(input.shareId)) throw new ShareError('分享链接无效');
    auth.shareId = input.shareId;
  }

  if (['quota', 'list'].includes(input.action)) {
    return rpcTransaction(db, input.action, auth);
  }

  if (input.action === 'begin') {
    if (input.targetId && !validId(input.targetId)) {
      throw new ShareError('分享链接无效');
    }
    if (!validKey(sourceHash)) {
      throw new ShareError('分享服务暂时不可用', 503);
    }
    const cleanManifest = sanitizeManifest(input.manifest, input.shareId);
    if (cleanManifest.files.length > 0) {
      const { data: ownedObjects, error: ownedError } = await db
        .from('tree_share_objects')
        .select('sha256')
        .eq('owner_id', input.browserId)
        .in('state', ['pending', 'ready']);
      if (ownedError) {
        throw new ShareError('分享服务暂时不可用，请稍后重试', 503);
      }
      const existingHashes = new Set(
        (ownedObjects || []).map((row) => row?.sha256).filter(Boolean)
      );
      const newCount = cleanManifest.files.filter(
        (file) => !existingHashes.has(file.sha256)
      ).length;
      if (existingHashes.size + newCount > MAX_PHOTOS) {
        throw new ShareError(
          `每位用户最多可上传 ${MAX_PHOTOS} 张照片，请在「管理分享」中清理旧分享后再试`,
          400
        );
      }
    }
    const result = await rpcTransaction(db, 'begin', {
      ...auth,
      targetId: input.targetId || input.shareId,
      // 兼容线上旧库 tree_share_sessions.total_bytes >= 1 约束（配额按 files 扣减，0 照片实际占 0 字节）
      manifest: { ...cleanManifest, totalBytes: cleanManifest.totalBytes || 1 },
      sourceHash,
    });

    if (Array.isArray(result?.uploadedIds) && result.uploadedIds.length > 0) {
      const { data: refs, error: refsError } = await db
        .from('tree_share_object_refs')
        .select('file_id, object_id')
        .eq('session_id', input.shareId)
        .in('file_id', result.uploadedIds);

      if (!refsError && Array.isArray(refs) && refs.length > 0) {
        const objectIds = [...new Set(refs.map((r) => r.object_id).filter(Boolean))];
        const { data: objs, error: objsError } = await db
          .from('tree_share_objects')
          .select('id, storage_path')
          .in('id', objectIds);

        if (!objsError && Array.isArray(objs)) {
          const pathByObj = new Map(objs.map((o) => [o.id, o.storage_path]));
          const pathByFile = new Map(
            refs.map((r) => [r.file_id, pathByObj.get(r.object_id)]).filter(([, p]) => Boolean(p))
          );
          const existing = await findExistingPaths(
            db.storage.from(BUCKET),
            [...pathByFile.values()]
          );
          const verifiedIds = result.uploadedIds.filter((id) =>
            existing.has(pathByFile.get(id))
          );
          result.uploadedIds = verifiedIds;
          if (Array.isArray(result.reusedIds)) {
            result.reusedIds = result.reusedIds.filter((id) =>
              existing.has(pathByFile.get(id))
            );
          }
        }
      }
    }

    return result;
  }

  if (input.action === 'upload') {
    if (!validFileId(input.fileId)) {
      throw new ShareError('照片编号无效');
    }
    const { bytes, sha256 } = await validateJpeg(input.dataUrl);
    const file = {
      ...auth,
      fileId: input.fileId,
      bytes: bytes.length,
      sha256,
    };

    const start = await rpcTransaction(db, 'upload-start', file);
    const bucket = db.storage.from(BUCKET);
    if (start.ready) {
      const existing = await findExistingPaths(bucket, [start.path]);
      if (existing.has(start.path)) {
        return { fileId: input.fileId, bytes: bytes.length, reused: true };
      }
      await uploadOrVerifyExisting(bucket, start.path, bytes, sha256);
      return { fileId: input.fileId, bytes: bytes.length, repaired: true };
    }

    try {
      await uploadOrVerifyExisting(bucket, start.path, bytes, sha256);
      await rpcTransaction(db, 'upload-done', file);
    } catch (error) {
      if (error?.settled) {
        await rpcTransaction(db, 'upload-failed', file).catch(() => {});
      }
      throw error;
    }

    return { fileId: input.fileId, bytes: bytes.length };
  }

  const result =
    input.action === 'retry-cleanup'
      ? {}
      : await rpcTransaction(db, input.action, auth);
  const cleaned = await cleanSharedFiles(db, auth);
  return {
    ...result,
    ...cleaned,
    freedBytes: (result.freedBytes || 0) + cleaned.freedBytes,
  };
}


import { createClient } from 'npm:@supabase/supabase-js@2.49.8';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, apikey',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
};

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers });

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return reply({ error: '不支持的请求' }, 405);

  try {
    const reader = request.body?.getReader();
    if (!reader) return reply({ error: '请求不能为空' }, 400);

    let bytes = 0;
    const chunks: Uint8Array[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 2 * 1024 * 1024) {
        await reader.cancel();
        return reply({ error: '单次请求过大，请缩小图片后重试' }, 413);
      }
      chunks.push(value);
    }

    const body = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.length;
    }

    let input: unknown;
    try {
      input = JSON.parse(new TextDecoder().decode(body));
    } catch {
      return reply({ error: '请求格式无效' }, 400);
    }
    if (!input || typeof input !== 'object') {
      return reply({ error: '请求格式无效' }, 400);
    }

    const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const db = createClient(Deno.env.get('SUPABASE_URL') || '', secret, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const clientIp = (request.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
    const sourceHash = await hash(`${secret}|${clientIp}`);

    return reply(await handleTreeShareAction(input, db, sourceHash));
  } catch (error) {
    if (error instanceof ShareError) {
      return reply({ error: error.message }, error.status);
    }
    if (
      error instanceof Error &&
      /分享照片清单|照片清单|照片数量|JPEG|照片尺寸|照片编码|仅支持/.test(error.message)
    ) {
      return reply({ error: error.message }, 400);
    }
    console.error('Tree share failed');
    return reply({ error: '分享服务暂时不可用，请稍后重试' }, 503);
  }
});
