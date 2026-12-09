// 圣诞信件开场：信封 → 信纸 → 粒子化 → 圣诞树
//
// 信件文案逐字取自用户 2026-12-09 提供的截图全文，不得改动。
// 本模块不依赖 three.js；粒子化与阶段流转的纯函数可直接在 node 里单测。

export const LETTER_LINES = [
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
];

export const LETTER_SIGNATURE = '—— 一直惦记你的人';
export const LETTER_DATE = '2026年·圣诞夜';
export const LETTER_ENVELOPE_TO = 'To：亲爱的你';
export const LETTER_ENTER_LABEL = '点亮我的圣诞树';
export const LETTER_SKIP_LABEL = '跳过开场';

export const LETTER_STAGES = Object.freeze(['envelope', 'opening', 'letter', 'dissolving', 'hidden']);

// 信件开场阶段机：envelope(信封) → opening(正在拆开) → letter(读信)
// → dissolving(粒子化) → hidden(已进入圣诞树)。非法事件不改变阶段。
export function nextLetterStage(stage, event) {
  const transitions = {
    envelope: { open: 'opening', skip: 'dissolving' },
    opening: { opened: 'letter', skip: 'dissolving' },
    letter: { enter: 'dissolving', skip: 'dissolving' },
    dissolving: { done: 'hidden' },
    hidden: { show: 'envelope', replay: 'envelope' },
  };
  return transitions[stage]?.[event] ?? stage;
}

// 粒子化过渡时长：正常约 2.4 秒，跳过时缩短到约 1.2 秒。
export function dissolveDurationMs({ fast = false } = {}) {
  return fast ? 1200 : 2400;
}

export function dissolveProgress(elapsedMs, durationMs) {
  if (!(durationMs > 0)) return 1;
  return Math.min(1, Math.max(0, elapsedMs / durationMs));
}

// 在给定矩形内生成粒子化用的金色/白色光粒。
// rand 可注入，便于测试时确定性采样；默认用 Math.random。
export function createDissolveParticles(rect, count, rand = Math.random) {
  const particles = [];
  const n = Math.max(0, Math.floor(count));
  for (let i = 0; i < n; i++) {
    const gold = rand() < 0.62;
    particles.push({
      x: rect.x + rand() * rect.width,
      y: rect.y + rand() * rect.height,
      vx: (rand() - 0.5) * 14,
      vy: -(18 + rand() * 42),
      size: 1 + rand() * 2.6,
      delay: rand() * 0.7,
      life: 0,
      maxLife: 1.6 + rand() * 0.9,
      gold,
    });
  }
  return particles;
}

// 推进一颗光粒：先等 delay，再向上飘散、加速上升；寿命耗尽返回 false。
export function stepDissolveParticle(p, dt) {
  if (p.delay > 0) {
    p.delay -= dt;
    return true;
  }
  p.life += dt;
  p.x += p.vx * dt + Math.sin((p.life + p.size) * 3) * 0.3;
  p.y += p.vy * dt;
  p.vy -= 6 * dt;
  return p.life < p.maxLife;
}

// 光粒透明度：起步 20% 寿命内淡入，其余时间淡出。
export function dissolveParticleAlpha(p) {
  if (p.delay > 0) return 0;
  const t = p.life / p.maxLife;
  if (t <= 0) return 0;
  if (t < 0.2) return t / 0.2;
  return Math.max(0, 1 - (t - 0.2) / 0.8);
}

const reduceMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export class LetterIntro {
  constructor({ container, experience, onEnterTree } = {}) {
    this.container = container || null;
    this.experience = experience || null;
    this.onEnterTree = typeof onEnterTree === 'function' ? onEnterTree : null;
    this.stage = 'hidden';
    this._rafId = 0;
    this._timers = [];
    this._particles = [];
    this._dissolveStart = 0;
    this._dissolveDuration = 2400;
    this._dissolveSource = null;
    this.disabled = !this.container;
    if (this.disabled) return;
    this._buildDom();
    this._bindEvents();
  }

  _later(fn, ms) {
    const id = setTimeout(fn, ms);
    this._timers.push(id);
    return id;
  }

  _clearTimers() {
    for (const id of this._timers) clearTimeout(id);
    this._timers = [];
  }

  _buildDom() {
    this.container.innerHTML = `
      <div class="letter-sky" aria-hidden="true">
        <div class="letter-moon"></div>
        <div class="letter-stars"></div>
        <div class="letter-snow"></div>
        <div class="letter-hills"></div>
      </div>
      <canvas class="letter-dissolve-canvas" aria-hidden="true"></canvas>
      <div class="letter-stage">
        <button type="button" class="letter-skip" aria-label="跳过信件开场，直接进入圣诞树">${LETTER_SKIP_LABEL} ⏭</button>
        <ol class="letter-steps" aria-hidden="true">
          <li data-step="envelope" class="is-active">信封</li>
          <li data-step="letter">信件</li>
          <li data-step="tree">圣诞树</li>
        </ol>
        <div class="letter-envelope-wrap">
          <div class="letter-envelope" role="group" aria-label="一封圣诞信封">
            <div class="letter-envelope-flap" aria-hidden="true"></div>
            <div class="letter-envelope-paper" aria-hidden="true"></div>
            <div class="letter-envelope-to">${LETTER_ENVELOPE_TO}</div>
            <div class="letter-envelope-stamp" aria-hidden="true">
              <span class="letter-stamp-tree" aria-hidden="true"></span>
              <span class="letter-stamp-text">NORTH<br />POLE</span>
            </div>
            <button type="button" class="letter-wax-seal" aria-label="点开火漆，打开这封信">
              <span aria-hidden="true">✦</span>
            </button>
          </div>
          <p class="letter-envelope-hint">点一点火漆，打开这封信</p>
        </div>
        <div class="letter-paper-wrap hidden">
          <article class="letter-paper" aria-label="圣诞信件">
            <div class="letter-paper-lines"></div>
            <p class="letter-paper-signature">${LETTER_SIGNATURE}</p>
            <p class="letter-paper-date">${LETTER_DATE}</p>
          </article>
          <button type="button" class="letter-enter" aria-label="点亮我的圣诞树，进入圣诞树">
            <span aria-hidden="true">🎄</span> ${LETTER_ENTER_LABEL} →
          </button>
          <p class="letter-paper-hint">读完信，别忘了抬头看看窗外</p>
        </div>
      </div>`;

    this.skyEl = this.container.querySelector('.letter-sky');
    this.snowEl = this.container.querySelector('.letter-snow');
    this.starsEl = this.container.querySelector('.letter-stars');
    this.canvas = this.container.querySelector('.letter-dissolve-canvas');
    this.stageEl = this.container.querySelector('.letter-stage');
    this.skipBtn = this.container.querySelector('.letter-skip');
    this.stepsEl = this.container.querySelector('.letter-steps');
    this.envelopeWrap = this.container.querySelector('.letter-envelope-wrap');
    this.envelopeEl = this.container.querySelector('.letter-envelope');
    this.sealBtn = this.container.querySelector('.letter-wax-seal');
    this.paperWrap = this.container.querySelector('.letter-paper-wrap');
    this.paperEl = this.container.querySelector('.letter-paper');
    this.linesEl = this.container.querySelector('.letter-paper-lines');
    this.enterBtn = this.container.querySelector('.letter-enter');

    // 信纸正文逐行写入（只用给定的截图全文）。
    this.linesEl.replaceChildren();
    LETTER_LINES.forEach((text, i) => {
      const line = document.createElement('p');
      line.className = 'letter-paper-line';
      line.style.animationDelay = `${0.15 + i * 0.14}s`;
      line.textContent = text;
      this.linesEl.appendChild(line);
    });

    // 雪夜点缀：雪花与星星全部由 JS 生成，纯 CSS 做下落/闪烁。
    this.snowEl.replaceChildren();
    for (let i = 0; i < 26; i++) {
      const flake = document.createElement('i');
      flake.style.left = `${(i * 37.7 + 11) % 100}%`;
      flake.style.setProperty('--flake-size', `${2 + ((i * 7) % 4)}px`);
      flake.style.setProperty('--flake-duration', `${7 + ((i * 13) % 8)}s`);
      flake.style.setProperty('--flake-delay', `${-((i * 17) % 12)}s`);
      flake.style.opacity = `${0.45 + ((i * 3) % 5) * 0.11}`;
      this.snowEl.appendChild(flake);
    }
    this.starsEl.replaceChildren();
    for (let i = 0; i < 36; i++) {
      const star = document.createElement('i');
      star.style.left = `${(i * 53.3 + 5) % 100}%`;
      star.style.top = `${(i * 29.7 + 3) % 46}%`;
      star.style.setProperty('--star-delay', `${((i * 7) % 10) * 0.35}s`);
      this.starsEl.appendChild(star);
    }
  }

  _bindEvents() {
    this.sealBtn.addEventListener('click', () => this.open());
    this.enterBtn.addEventListener('click', () => this.enter());
    this.skipBtn.addEventListener('click', () => this.skip());
  }

  _setStep(step) {
    if (!this.stepsEl) return;
    const order = ['envelope', 'letter', 'tree'];
    const activeIndex = step === 'tree' ? 2 : order.indexOf(step);
    this.stepsEl.querySelectorAll('li').forEach((li, i) => {
      li.classList.toggle('is-active', i === activeIndex);
      li.classList.toggle('is-done', i < activeIndex);
    });
  }

  _holdTree() {
    if (this.experience && typeof this.experience.holdIntro === 'function') {
      this.experience.holdIntro(true);
    }
  }

  _releaseTree() {
    if (this.experience && typeof this.experience.releaseIntro === 'function') {
      this.experience.releaseIntro();
    }
  }

  show() {
    if (this.disabled) return;
    this._clearTimers();
    cancelAnimationFrame(this._rafId);
    if (this._dissolveSource) {
      this._dissolveSource.style.opacity = '';
      this._dissolveSource.style.transform = '';
      this._dissolveSource.style.filter = '';
      this._dissolveSource = null;
    }
    this._particles = [];
    if (this._dissolveCtx) this._dissolveCtx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.stage = nextLetterStage(this.stage, 'show');
    this.container.classList.remove('hidden', 'is-dissolving');
    this.container.setAttribute('aria-hidden', 'false');
    this.container.style.setProperty('--dissolve-ms', '2400ms');
    this.envelopeWrap.classList.remove('hidden');
    this.envelopeEl.classList.remove('is-opening', 'is-open');
    this.paperWrap.classList.add('hidden');
    this.paperEl.classList.remove('is-ready');
    this.skipBtn.classList.remove('hidden');
    this._setStep('envelope');
    this._holdTree();
  }

  // 工具栏「再看一次这封信」：把树开场重置回起点并重新hold住，再展示信封。
  replay() {
    if (this.disabled) return;
    if (this.experience && typeof this.experience.replayIntro === 'function') {
      this.experience.replayIntro();
    }
    this.show();
  }

  open() {
    if (this.disabled || this.stage !== 'envelope') return;
    this.stage = nextLetterStage(this.stage, 'open');
    this.envelopeEl.classList.add('is-opening');
    this._setStep('letter');
    this._later(() => {
      if (this.stage !== 'opening') return;
      this.stage = nextLetterStage(this.stage, 'opened');
      this.envelopeWrap.classList.add('hidden');
      this.paperWrap.classList.remove('hidden');
      // 信纸逐行浮现完成后再亮起「点亮我的圣诞树」按钮。
      this._later(() => {
        if (this.stage === 'letter') this.paperEl.classList.add('is-ready');
      }, 1700);
    }, 950);
  }

  enter() {
    if (this.disabled || this.stage !== 'letter') return;
    this._startDissolve({ fast: false, source: this.paperEl });
  }

  skip() {
    if (this.disabled || this.stage === 'dissolving' || this.stage === 'hidden') return;
    const source = this.stage === 'letter' ? this.paperEl : this.envelopeEl;
    this._startDissolve({ fast: true, source });
  }

  _startDissolve({ fast, source }) {
    this.stage = nextLetterStage(this.stage, this.stage === 'envelope' || this.stage === 'opening' ? 'skip' : 'enter');
    if (this.stage !== 'dissolving') this.stage = 'dissolving';
    this._clearTimers();
    this.skipBtn.classList.add('hidden');
    this._setStep('tree');

    const duration = reduceMotion() ? 900 : dissolveDurationMs({ fast });
    this._dissolveDuration = duration;
    this.container.style.setProperty('--dissolve-ms', `${duration}ms`);
    this.container.classList.add('is-dissolving');

    // 信纸/信封化作金色与白色光粒向上飘散；同一时刻放开树开场，
    // 让树在信件下方同步螺旋生长，光粒汇入树的过程不黑屏。
    this._dissolveSource = source || this.paperEl;
    this._releaseTree();
    try {
      if (this.experience && typeof this.experience.triggerSparkAtNDC === 'function') {
        this.experience.triggerSparkAtNDC(0, 0.35);
      }
    } catch (_) {
      // 撒星光只是点缀，失败也不阻塞进树。
    }

    const containerRect = this.container.getBoundingClientRect();
    const sourceRect = this._dissolveSource.getBoundingClientRect();
    const rect = {
      x: sourceRect.left - containerRect.left,
      y: sourceRect.top - containerRect.top,
      width: sourceRect.width,
      height: sourceRect.height,
    };
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.canvas.width = Math.max(1, Math.round(containerRect.width * dpr));
    this.canvas.height = Math.max(1, Math.round(containerRect.height * dpr));
    const ctx = this.canvas.getContext('2d');
    const isMobile = Math.min(window.innerWidth, window.innerHeight) < 650;
    this._particles = createDissolveParticles(rect, isMobile ? 420 : 720);
    this._dissolveCtx = ctx;
    this._dissolveDpr = dpr;
    this._dissolveStart = performance.now();

    const tick = (now) => {
      const elapsed = now - this._dissolveStart;
      const progress = dissolveProgress(elapsed, this._dissolveDuration);
      // 信纸随粒子化同步淡出、轻微上浮；背景夜空同步淡出，露出下方生长的树。
      if (this._dissolveSource) {
        this._dissolveSource.style.opacity = String(Math.max(0, 1 - progress * 0.92));
        this._dissolveSource.style.transform = `translateY(${-14 * progress}px) scale(${1 + 0.03 * progress})`;
        this._dissolveSource.style.filter = `blur(${(2.2 * progress).toFixed(1)}px)`;
      }
      const dt = 0.016;
      this._particles = this._particles.filter((p) => stepDissolveParticle(p, dt));
      if (ctx) {
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        for (const p of this._particles) {
          const alpha = dissolveParticleAlpha(p);
          if (alpha <= 0) continue;
          ctx.globalAlpha = alpha;
          ctx.fillStyle = p.gold ? '#ffd98a' : '#ffffff';
          ctx.beginPath();
          ctx.arc(p.x * dpr, p.y * dpr, p.size * dpr, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      if (elapsed < this._dissolveDuration + 900 && this._particles.length > 0) {
        this._rafId = requestAnimationFrame(tick);
      } else {
        this._finishDissolve();
      }
    };
    this._rafId = requestAnimationFrame(tick);
  }

  _finishDissolve() {
    cancelAnimationFrame(this._rafId);
    if (this._dissolveSource) {
      this._dissolveSource.style.opacity = '';
      this._dissolveSource.style.transform = '';
      this._dissolveSource.style.filter = '';
    }
    if (this._dissolveCtx) this._dissolveCtx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this._particles = [];
    this.stage = nextLetterStage(this.stage, 'done');
    this.container.classList.add('hidden');
    this.container.classList.remove('is-dissolving');
    this.container.setAttribute('aria-hidden', 'true');
    if (this.onEnterTree) this.onEnterTree();
  }

  destroy() {
    this._clearTimers();
    cancelAnimationFrame(this._rafId);
    this.stage = 'hidden';
  }
}
