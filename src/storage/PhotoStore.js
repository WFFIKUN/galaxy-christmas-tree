const DB_NAME = 'GalaxyTreePhotosDB';
const STORE_NAME = 'photos';
const DB_VERSION = 1;

/**
 * 将用户上传的任意图片文件统一规范化为 sRGB 像素的 JPEG DataURL，
 * 最长边限制在 1024px，防止大图占满显存及广色域偏色。
 */
export function normalizeImageFile(file, { maxSide = 1024, quality = 0.88, maxBytes = Infinity } = {}) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片文件失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('图片解码失败'));
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height, 1));
        let w = Math.max(1, Math.round(img.width * scale));
        let h = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { colorSpace: 'srgb' }) || canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('无法创建图片画布'));
          return;
        }
        while (true) {
          canvas.width = w;
          canvas.height = h;
          ctx.fillStyle = '#09070c';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          const padding = dataUrl.endsWith('==') ? 2 : dataUrl.endsWith('=') ? 1 : 0;
          const bytes = (dataUrl.length - 23) * 3 / 4 - padding;
          if (dataUrl.startsWith('data:image/jpeg;base64,') && bytes <= maxBytes) {
            resolve({ dataUrl, width: w, height: h });
            return;
          }
          if (Math.max(w, h) <= 64) {
            reject(new Error('无法将照片压缩到分享大小'));
            return;
          }
          w = Math.max(1, Math.floor(w * 0.8));
          h = Math.max(1, Math.floor(h * 0.8));
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * 生成 3 张暗金质感圣诞示例贺卡（纯本地 2D Canvas 绘制，零外链依赖）
 */
export function createSampleCards() {
  const specs = [
    {
      title: 'Merry Christmas',
      sub: '2026 · 粉金星河',
      quote: 'May every starlight bring warmth',
      bg1: '#1a0f1f',
      bg2: '#09060d',
      accent: '#f9dda0',
      glow: '#f3a6d2',
    },
    {
      title: 'Winter Galaxy',
      sub: '极光之夜 · 星尘相伴',
      quote: 'Catch a wish in the cosmos',
      bg1: '#0a1826',
      bg2: '#050810',
      accent: '#a8f5ff',
      glow: '#6d9bff',
    },
    {
      title: 'Starlight Wishes',
      sub: '璀璨岁末 · 平安喜乐',
      quote: 'Always shining bright together',
      bg1: '#17120c',
      bg2: '#070609',
      accent: '#f8d47b',
      glow: '#ffb678',
    },
  ];

  return specs.map((s, idx) => {
    const w = 512;
    const h = 640;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { colorSpace: 'srgb' }) || c.getContext('2d');

    const grad = ctx.createRadialGradient(w * 0.5, h * 0.4, 30, w * 0.5, h * 0.5, w * 0.8);
    grad.addColorStop(0, s.bg1);
    grad.addColorStop(1, s.bg2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // 柔和星尘点缀
    for (let i = 0; i < 42; i++) {
      const px = ((Math.sin((i + 1) * 78.233 + idx * 13) * 43758.5453) % 1 + 1) % 1;
      const py = ((Math.sin((i + 1) * 19.193 + idx * 31) * 29183.123) % 1 + 1) % 1;
      ctx.fillStyle = i % 3 === 0 ? s.glow : s.accent;
      ctx.globalAlpha = 0.25 + (i % 5) * 0.12;
      ctx.beginPath();
      ctx.arc(px * w, py * h, 1.2 + (i % 3), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 精致内框
    ctx.strokeStyle = s.accent;
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 24, w - 48, h - 48);
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 1;
    ctx.strokeRect(34, 34, w - 68, h - 68);
    ctx.globalAlpha = 1;

    // 顶部星芒徽章
    ctx.fillStyle = s.accent;
    ctx.font = '32px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('✦', w / 2, 165);

    // 主标题
    ctx.shadowColor = s.glow;
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#fff8f2';
    ctx.font = 'italic 44px Georgia, serif';
    ctx.fillText(s.title, w / 2, h * 0.47);
    ctx.shadowBlur = 0;

    // 中文副标题
    ctx.fillStyle = s.accent;
    ctx.font = '500 22px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(s.sub, w / 2, h * 0.57);

    // 底部英文寄语
    ctx.fillStyle = 'rgba(255, 245, 236, 0.72)';
    ctx.font = 'italic 18px Georgia, serif';
    ctx.fillText(s.quote, w / 2, h * 0.78);

    return {
      id: `sample-${idx}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      dataUrl: c.toDataURL('image/jpeg', 0.9),
      width: w,
      height: h,
    };
  });
}

export class PhotoStore {
  constructor() {
    this.db = null;
    this.memory = [];
  }

  async init() {
    if (!('indexedDB' in window)) return;
    try {
      this.db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } catch (err) {
      console.warn('IndexedDB unavailable, using in-memory store:', err);
      this.db = null;
    }
  }

  async getAll() {
    if (!this.db) return [...this.memory];
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([...this.memory]);
      } catch {
        resolve([...this.memory]);
      }
    });
  }

  async add(item) {
    this.memory.push(item);
    if (!this.db) return;
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async remove(id) {
    this.memory = this.memory.filter((p) => p.id !== id);
    if (!this.db) return;
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async clear() {
    this.memory = [];
    if (!this.db) return;
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}
