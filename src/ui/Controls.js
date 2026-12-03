import { THEMES, THEME_ORDER } from '../config/themes.js';
import { normalizeImageFile, createSampleCards } from '../storage/PhotoStore.js';
import { treeShareUrl } from '../storage/TreeShare.js';
import { TreeShareDialog } from './TreeShareDialog.js';

const GREETING_STORAGE_KEY = 'galaxy_tree_greeting';
const BLESSING_STORAGE_KEY = 'galaxy_tree_blessing';

const DEFAULT_BLESSING = {
  to: 'TO: 亲爱的你',
  lines: [
    '圣诞快乐！',
    '但愿这个冬天，爱与好运同在，',
    '在无法预料的未来里，',
    '我们平安就好。',
    '祝眉目舒展，顺问冬安。',
  ],
};

export class Controls {
  constructor({ experience, handController, photoStore, sharedTree }) {
    this.experience = experience;
    this.handController = handController;
    this.photoStore = photoStore;
    this.shared = Boolean(sharedTree);

    this.greetingEl = document.getElementById('greeting');
    this.btnRotate = document.getElementById('btn-rotate');
    this.btnReplay = document.getElementById('btn-replay');
    this.btnMode = document.getElementById('btn-mode');
    this.modeLabel = document.getElementById('mode-label');
    this.themeGroup = document.getElementById('theme-group');
    this.selectQuality = document.getElementById('select-quality');
    this.btnCam = document.getElementById('btn-cam');
    this.btnPhotos = document.getElementById('btn-photos');
    this.photoBadge = document.getElementById('photo-badge');
    this.btnBlessing = document.getElementById('btn-blessing');
    this.btnShot = document.getElementById('btn-shot');
    this.btnReset = document.getElementById('btn-reset');
    this.btnFull = document.getElementById('btn-full');

    this.photoInput = document.getElementById('photo-input');
    this.photoModal = document.getElementById('photo-modal');
    this.btnPhotoClose = document.getElementById('btn-photo-close');
    this.btnPhotoUpload = document.getElementById('btn-photo-upload');
    this.btnPhotoSample = document.getElementById('btn-photo-sample');
    this.btnPhotoToggle = document.getElementById('btn-photo-toggle');
    this.btnPhotoClear = document.getElementById('btn-photo-clear');
    this.photoGrid = document.getElementById('photo-grid');

    this.camHud = document.getElementById('cam-hud');
    this.handReticle = document.getElementById('hand-reticle');
    this.btnCamCollapse = document.getElementById('btn-cam-collapse');
    this.btnCamClose = document.getElementById('btn-cam-close');
    this.camCollapsed = false;
    this.gestureBadge = document.getElementById('gesture-badge');
    this.camError = document.getElementById('cam-error');
    this.statusEl = document.getElementById('status');
    this.hintEl = document.getElementById('hint');

    this.introPoetry = document.getElementById('intro-poetry');
    this.poetryLetter = document.getElementById('poetry-letter');
    this.poetryToEl = document.getElementById('poetry-to');
    this.poetryLinesEl = document.getElementById('poetry-lines');
    this.poetryTimers = [];

    this.blessingModal = document.getElementById('blessing-modal');
    this.btnBlessingClose = document.getElementById('btn-blessing-close');
    this.inputBlessingTo = document.getElementById('input-blessing-to');
    this.inputBlessingBody = document.getElementById('input-blessing-body');
    this.btnBlessingSave = document.getElementById('btn-blessing-save');
    this.btnBlessingReset = document.getElementById('btn-blessing-reset');
    this.btnBlessingCancel = document.getElementById('btn-blessing-cancel');

    this.blessing = sharedTree ? sharedTree.blessing : this._loadBlessing();

    this.themeButtons = new Map();
    this.editingGreeting = false;
    this.savedGreeting = (sharedTree ? sharedTree.greeting : localStorage.getItem(GREETING_STORAGE_KEY)) || 'Merry Christmas';

    this._initGreeting();
    this._initThemeDots();
    this._initHintText();
    this._bindEvents();
    this.applyThemeUI(this.experience.themeId);
    this.syncRotateUI();
    this.syncModeUI();
    if (sharedTree) {
      this.experience.setTheme(sharedTree.themeId);
      this.applyThemeUI(this.experience.themeId);
      this.btnBlessing.classList.add('hidden');
      this.greetingEl.removeAttribute('title');
      this.greetingEl.removeAttribute('aria-label');
      this.poetryLetter.removeAttribute('title');
      document.getElementById('photo-edit-actions').classList.add('hidden');
      const makeTree = document.getElementById('make-own-tree');
      makeTree.href = treeShareUrl();
      makeTree.classList.remove('hidden');
      for (const photo of sharedTree.photos) {
        this.experience.photoWall.addPhoto({ id: photo.id, dataUrl: photo.url });
      }
      this.refreshPhotoUI();
    } else {
      this._loadStoredPhotos();
      new TreeShareDialog(() => ({
        greeting: this.savedGreeting,
        blessing: this.blessing,
        themeId: this.experience.themeId,
        photos: this.experience.photoWall.items.map((photo) => photo.dataUrl),
      }));
    }
  }

  _loadBlessing() {
    try {
      const raw = localStorage.getItem(BLESSING_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const to = typeof parsed?.to === 'string' ? parsed.to : DEFAULT_BLESSING.to;
        const lines = Array.isArray(parsed?.lines)
          ? parsed.lines.filter((s) => typeof s === 'string')
          : DEFAULT_BLESSING.lines;
        if (to || lines.length) {
          return { to, lines };
        }
      }
    } catch {
      // 忽略损坏的本地缓存
    }
    return { to: DEFAULT_BLESSING.to, lines: [...DEFAULT_BLESSING.lines] };
  }

  openBlessingModal() {
    if (this.shared) return;
    this.cancelIntroPoetry();
    this.inputBlessingTo.value = this.blessing.to;
    this.inputBlessingBody.value = this.blessing.lines.join('\n');
    this.blessingModal.classList.remove('hidden');
    this.inputBlessingBody.focus();
  }

  closeBlessingModal() {
    this.blessingModal.classList.add('hidden');
  }

  cancelIntroPoetry() {
    for (const id of this.poetryTimers) {
      clearTimeout(id);
    }
    this.poetryTimers = [];
    if (!this.introPoetry) return;
    this.introPoetry.classList.add('hidden');
    this.introPoetry.classList.remove('is-visible', 'is-fading');
    this.poetryToEl.textContent = '';
    this.poetryLinesEl.innerHTML = '';
  }

  playIntroPoetry() {
    if (!this.introPoetry) return;
    this.cancelIntroPoetry();

    const schedule = (fn, delay) => {
      const id = setTimeout(fn, delay);
      this.poetryTimers.push(id);
      return id;
    };

    this.introPoetry.classList.remove('hidden', 'is-fading');
    requestAnimationFrame(() => {
      this.introPoetry.classList.add('is-visible');
    });

    // 右侧祝福语逐字打印
    const cursor = document.createElement('span');
    cursor.className = 'typing-cursor';

    let t = 80;
    const toChars = Array.from(this.blessing.to || '');
    if (toChars.length) {
      toChars.forEach((_, i) => {
        schedule(() => {
          this.poetryToEl.textContent = toChars.slice(0, i + 1).join('');
          this.poetryToEl.appendChild(cursor);
        }, t);
        t += 36;
      });
      t += 160;
    }

    (this.blessing.lines || []).forEach((lineText) => {
      const lineDiv = document.createElement('div');
      lineDiv.className = 'poetry-line';
      this.poetryLinesEl.appendChild(lineDiv);

      const chars = Array.from(lineText);
      if (!chars.length) {
        t += 90;
        return;
      }
      chars.forEach((_, ci) => {
        schedule(() => {
          lineDiv.textContent = chars.slice(0, ci + 1).join('');
          lineDiv.appendChild(cursor);
        }, t);
        t += 38;
      });
      t += 120;
    });

    // 打字完成后移除光标，停留约 3 秒后柔和淡出消失
    schedule(() => {
      cursor.remove();
    }, t);

    schedule(() => {
      this.introPoetry.classList.add('is-fading');
      this.introPoetry.classList.remove('is-visible');
    }, t + 3000);

    schedule(() => {
      this.cancelIntroPoetry();
    }, t + 4150);
  }

  _initGreeting() {
    this.greetingEl.textContent = this.savedGreeting;
  }

  _initThemeDots() {
    this.themeGroup.innerHTML = '';
    for (const id of THEME_ORDER) {
      const theme = THEMES[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'theme-dot';
      btn.style.background = theme.swatch;
      btn.title = theme.name;
      btn.setAttribute('aria-label', `切换${theme.name}主题`);
      btn.dataset.themeId = id;
      btn.addEventListener('click', () => {
        this.experience.setTheme(id);
        this.applyThemeUI(id);
      });
      this.themeGroup.appendChild(btn);
      this.themeButtons.set(id, btn);
    }
  }

  _initHintText() {
    if (this.experience.mobile) {
      this.hintEl.textContent = '单指旋转 · 双指缩放 · 点击撒星光 · 点击文字改祝福';
    }
  }

  applyThemeUI(themeId) {
    const theme = THEMES[themeId];
    if (!theme) return;
    const root = document.documentElement.style;
    root.setProperty('--accent', theme.accent);
    root.setProperty('--accent-soft', theme.accentSoft);
    root.setProperty('--greeting-color', theme.textColor);
    root.setProperty('--greeting-shadow', theme.textShadow);

    for (const [id, btn] of this.themeButtons) {
      btn.classList.toggle('active', id === themeId);
    }
  }

  syncRotateUI() {
    const auto = this.experience.autoRotate;
    this.btnRotate.textContent = auto ? '❚❚' : '▶';
    this.btnRotate.setAttribute('aria-label', auto ? '暂停自动旋转' : '继续自动旋转');
  }

  syncModeUI() {
    const isScatter = this.experience.mode === 'SCATTER';
    const isFocus = this.experience.mode === 'FOCUS';
    this.modeLabel.textContent = isScatter ? '聚合成树' : '星云散开';
    this.btnMode.classList.toggle('active', isScatter || isFocus);
  }

  updateStatus({ count, ms, mode, theme, fps }) {
    const modeText =
      mode === 'SCATTER' ? '星云态' : mode === 'FOCUS' ? '照片聚焦' : '圣诞树';
    const fpsPart = fps ? ` · ${fps} FPS` : '';
    const timePart = ms !== undefined ? ` · ${ms} ms` : '';
    this.statusEl.textContent = `${count.toLocaleString()} 粒子 · ${theme} · ${modeText}${fpsPart}${timePart}`;
  }

  async _loadStoredPhotos() {
    if (!this.photoStore) return;
    await this.photoStore.init();
    const list = await this.photoStore.getAll();
    for (const item of list) {
      this.experience.photoWall.addPhoto(item);
    }
    this.refreshPhotoUI();
  }

  refreshPhotoUI() {
    const items = this.experience.photoWall.items;
    const count = items.length;
    this.photoBadge.textContent = String(count);
    this.photoBadge.classList.toggle('hidden', count === 0);
    this.btnPhotoToggle.textContent = this.experience.photoWall.visible ? '隐藏挂件' : '显示挂件';

    this.photoGrid.innerHTML = '';
    if (!count) {
      const empty = document.createElement('div');
      empty.className = 'photo-empty';
      empty.textContent = '暂无挂件照片，点击「上传照片」或「示例贺卡」即可添加到圣诞树。';
      this.photoGrid.appendChild(empty);
      return;
    }

    for (const item of items) {
      const card = document.createElement('div');
      card.className = 'photo-thumb-card';
      card.title = '点击在 3D 场景中聚焦观赏';

      const img = document.createElement('img');
      img.src = item.dataUrl;
      img.alt = '照片挂件';

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'photo-thumb-del';
      del.textContent = '×';
      del.title = '删除照片';
      del.addEventListener('click', async (e) => {
        e.stopPropagation();
        await this.photoStore?.remove(item.id);
        this.experience.photoWall.removePhoto(item.id);
        if (this.experience.focusedPhotoId === item.id) {
          this.experience.exitFocus();
        }
        this.refreshPhotoUI();
      });

      card.addEventListener('click', () => {
        if (!this.experience.photoWall.visible) {
          this.experience.photoWall.setVisible(true);
        }
        this.closePhotoModal();
        this.experience.focusPhoto(item.id);
        this.syncModeUI();
      });

      card.appendChild(img);
      if (!this.shared) card.appendChild(del);
      this.photoGrid.appendChild(card);
    }
  }

  openPhotoModal() {
    this.refreshPhotoUI();
    this.photoModal.classList.remove('hidden');
  }

  closePhotoModal() {
    this.photoModal.classList.add('hidden');
  }

  setCamCollapsed(collapsed) {
    this.camCollapsed = Boolean(collapsed);
    this.camHud?.classList.toggle('is-collapsed', this.camCollapsed);
    if (this.btnCamCollapse) {
      this.btnCamCollapse.textContent = this.camCollapsed ? '展开' : '收起';
      this.btnCamCollapse.setAttribute('aria-label', this.camCollapsed ? '展开摄像头画面' : '收起摄像头画面');
    }
  }

  handleCamState({ active, loading, message, error }) {
    this.btnCam.classList.toggle('active', active);
    if (!active) {
      this.updateReticle({ visible: false });
    }
    if (active || loading || error) {
      this.camHud.classList.remove('hidden');
    } else {
      this.camHud.classList.add('hidden');
    }
    if (error) {
      this.setCamCollapsed(false);
      this.camError.textContent = error;
      this.camError.classList.remove('hidden');
      this.gestureBadge.textContent = '手势不可用';
      this.gestureBadge.classList.remove('active');
    } else {
      this.camError.classList.add('hidden');
      if (message) {
        this.gestureBadge.textContent = message;
      }
    }
  }

  handleGestureLabel(text, detected) {
    this.gestureBadge.textContent = text;
    this.gestureBadge.classList.toggle('active', Boolean(detected));
    if (!detected) {
      this.updateReticle({ visible: false });
    }
  }

  updateReticle({ visible, x = 0.5, y = 0.5, locked = false, pinching = false }) {
    if (!this.handReticle) return;
    if (!visible) {
      this.handReticle.classList.add('hidden');
      this.handReticle.classList.remove('is-locked', 'is-pinching');
      return;
    }
    this.handReticle.classList.remove('hidden');
    this.handReticle.classList.toggle('is-locked', Boolean(locked));
    this.handReticle.classList.toggle('is-pinching', Boolean(pinching));
    const px = Math.round(x * window.innerWidth);
    const py = Math.round(y * window.innerHeight);
    this.handReticle.style.transform = `translate3d(${px}px, ${py}px, 0) translate(-50%, -50%)`;
  }

  _beginEditGreeting() {
    if (this.shared || this.editingGreeting) return;
    this.editingGreeting = true;
    this.savedGreeting = this.greetingEl.textContent.trim() || 'Merry Christmas';
    this.greetingEl.contentEditable = 'true';
    this.greetingEl.focus();

    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(this.greetingEl);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  _finishEditGreeting(save) {
    if (!this.editingGreeting) return;
    this.editingGreeting = false;
    this.greetingEl.contentEditable = 'false';

    if (save) {
      const next = this.greetingEl.textContent.replace(/\s+/g, ' ').trim();
      this.savedGreeting = next || 'Merry Christmas';
      this.greetingEl.textContent = this.savedGreeting;
      localStorage.setItem(GREETING_STORAGE_KEY, this.savedGreeting);
    } else {
      this.greetingEl.textContent = this.savedGreeting;
    }
  }

  _captureShot() {
    const theme = THEMES[this.experience.themeId];
    const style = getComputedStyle(this.greetingEl);
    const rect = this.greetingEl.getBoundingClientRect();
    const glowMatch = style.textShadow.match(/rgba?\([^)]+\)|#[0-9a-fA-F]{3,8}/g);
    const glowColor = glowMatch ? glowMatch[glowMatch.length - 1] : theme.accent;

    this.experience.captureScreenshot(this.greetingEl.textContent.trim(), {
      rect,
      fontSize: style.fontSize,
      fontFamily: style.fontFamily,
      color: theme.textColor,
      glowColor,
      centered: window.innerWidth <= 820,
    });
  }

  _toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  _bindEvents() {
    this.btnRotate.addEventListener('click', () => {
      this.experience.setAutoRotate(!this.experience.autoRotate);
      this.syncRotateUI();
    });

    this.btnReplay?.addEventListener('click', () => {
      this.experience.replayIntro();
      this.syncModeUI();
    });

    this.btnMode.addEventListener('click', () => {
      const nextMode = this.experience.mode === 'TREE' ? 'SCATTER' : 'TREE';
      this.experience.setMode(nextMode);
      this.syncModeUI();
    });

    this.selectQuality.addEventListener('change', (e) => {
      this.experience.setQuality(e.target.value);
    });

    this.btnCam.addEventListener('click', () => {
      this.handController.toggle();
    });

    this.btnCamCollapse?.addEventListener('click', () => {
      this.setCamCollapsed(!this.camCollapsed);
    });

    this.btnCamClose.addEventListener('click', () => {
      this.handController.stop();
    });

    this.btnPhotos?.addEventListener('click', () => this.openPhotoModal());
    this.btnBlessing?.addEventListener('click', () => this.openBlessingModal());
    this.poetryLetter?.addEventListener('click', () => this.openBlessingModal());
    this.btnBlessingClose?.addEventListener('click', () => this.closeBlessingModal());
    this.btnBlessingCancel?.addEventListener('click', () => this.closeBlessingModal());
    this.blessingModal?.addEventListener('click', (e) => {
      if (e.target === this.blessingModal) this.closeBlessingModal();
    });
    this.btnBlessingReset?.addEventListener('click', () => {
      this.inputBlessingTo.value = DEFAULT_BLESSING.to;
      this.inputBlessingBody.value = DEFAULT_BLESSING.lines.join('\n');
    });
    this.btnBlessingSave?.addEventListener('click', () => {
      const to = this.inputBlessingTo.value.trim();
      const lines = this.inputBlessingBody.value
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      this.blessing =
        to || lines.length
          ? { to, lines }
          : { to: DEFAULT_BLESSING.to, lines: [...DEFAULT_BLESSING.lines] };
      localStorage.setItem(BLESSING_STORAGE_KEY, JSON.stringify(this.blessing));
      this.closeBlessingModal();
      this.playIntroPoetry();
    });
    this.btnPhotoClose?.addEventListener('click', () => this.closePhotoModal());
    this.photoModal?.addEventListener('click', (e) => {
      if (e.target === this.photoModal) this.closePhotoModal();
    });

    this.btnPhotoUpload?.addEventListener('click', () => this.photoInput.click());
    this.photoInput?.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (!files.length) return;
      for (const file of files) {
        try {
          const normalized = await normalizeImageFile(file);
          const item = {
            id: `photo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            ...normalized,
          };
          await this.photoStore?.add(item);
          this.experience.photoWall.addPhoto(item);
        } catch (err) {
          console.warn('Upload photo skipped:', err);
        }
      }
      if (!this.experience.photoWall.visible) {
        this.experience.photoWall.setVisible(true);
      }
      this.refreshPhotoUI();
    });

    this.btnPhotoSample?.addEventListener('click', async () => {
      const cards = createSampleCards();
      for (const item of cards) {
        await this.photoStore?.add(item);
        this.experience.photoWall.addPhoto(item);
      }
      if (!this.experience.photoWall.visible) {
        this.experience.photoWall.setVisible(true);
      }
      this.refreshPhotoUI();
    });

    this.btnPhotoToggle?.addEventListener('click', () => {
      const next = !this.experience.photoWall.visible;
      this.experience.photoWall.setVisible(next);
      if (!next && this.experience.mode === 'FOCUS') {
        this.experience.exitFocus();
      }
      this.refreshPhotoUI();
    });

    this.btnPhotoClear?.addEventListener('click', async () => {
      await this.photoStore?.clear();
      this.experience.photoWall.clear();
      if (this.experience.mode === 'FOCUS') {
        this.experience.exitFocus();
      }
      this.refreshPhotoUI();
    });

    this.btnShot.addEventListener('click', () => this._captureShot());

    this.btnReset.addEventListener('click', () => {
      this.experience.resetView();
      this.syncModeUI();
    });

    this.btnFull.addEventListener('click', () => this._toggleFullscreen());

    this.greetingEl.addEventListener('click', () => this._beginEditGreeting());
    this.greetingEl.addEventListener('blur', () => this._finishEditGreeting(true));
    this.greetingEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this._finishEditGreeting(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this._finishEditGreeting(false);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (this.editingGreeting || document.getElementById('tree-share-dialog').open) return;
      if (e.key === 'Escape') {
        if (this.blessingModal && !this.blessingModal.classList.contains('hidden')) {
          this.closeBlessingModal();
          return;
        }
        if (!this.photoModal.classList.contains('hidden')) {
          this.closePhotoModal();
          return;
        }
        if (this.experience.mode === 'FOCUS') {
          this.experience.exitFocus();
          this.syncModeUI();
        }
        return;
      }
      const tag = document.activeElement?.tagName;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;

      const k = e.key.toLowerCase();
      if (e.code === 'Space') {
        e.preventDefault();
        this.experience.setAutoRotate(!this.experience.autoRotate);
        this.syncRotateUI();
      } else if (k === 'x' || k === '2') {
        this.experience.setMode(this.experience.mode === 'TREE' ? 'SCATTER' : 'TREE');
        this.syncModeUI();
      } else if (k === 't' || k === '1') {
        this.experience.setMode('TREE');
        this.syncModeUI();
      } else if (k === 'r') {
        this.experience.resetView();
        this.syncModeUI();
      } else if (k === 'i') {
        this.experience.replayIntro();
        this.syncModeUI();
      } else if (k === 'g') {
        if (this.experience.photoWall.hasVisiblePhotos()) {
          this.experience.grabNearestPhoto(0, 0);
          this.syncModeUI();
        } else {
          this.openPhotoModal();
        }
      } else if (k === 's') {
        e.preventDefault();
        this._captureShot();
      } else if (k === 'f') {
        this._toggleFullscreen();
      }
    });
  }
}
