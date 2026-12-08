// MusicPlayer.js
// 点歌台：优先播放用户提供的两首 mp3（public/music/song1.mp3 / song2.mp3），
// 打开页面即尝试自动轮播；mp3 未上传/加载失败时，自动回退到原来的
// Web Audio 合成旋律（圣诞歌《Jingle Bells》+《生日快乐歌》），不白屏、不弹窗。

const NOTE_FREQ = {
  C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.0,
};

// [音名, 拍数]，null 表示休止（合成回退用）
const SONGS = {
  xmas: {
    label: '圣诞歌',
    emoji: '🎄',
    bpm: 112,
    // Jingle Bells 主歌旋律（公有领域传统民谣）
    notes: [
      ['E4', 1], ['E4', 1], ['E4', 2],
      ['E4', 1], ['E4', 1], ['E4', 2],
      ['E4', 1], ['G4', 1], ['C4', 1.5], ['D4', 0.5], ['E4', 2],
      ['F4', 1], ['F4', 1], ['F4', 1.5], ['F4', 0.5],
      ['F4', 1], ['E4', 1], ['E4', 1], ['E4', 0.5], ['E4', 0.5],
      ['E4', 1], ['D4', 1], ['D4', 1], ['E4', 1], ['D4', 2], ['G4', 2],
      null,
    ],
  },
  birthday: {
    label: '生日快乐',
    emoji: '🎂',
    bpm: 104,
    // Happy Birthday 旋律（公有领域旋律）
    notes: [
      ['G4', 0.75], ['G4', 0.25], ['A4', 1], ['G4', 1], ['C5', 1], ['B4', 2],
      ['G4', 0.75], ['G4', 0.25], ['A4', 1], ['G4', 1], ['D5', 1], ['C5', 2],
      ['G4', 0.75], ['G4', 0.25], ['G5', 1], ['E5', 1], ['C5', 1], ['B4', 1], ['A4', 2],
      ['F5', 0.75], ['F5', 0.25], ['E5', 1], ['C5', 1], ['D5', 1], ['C5', 2],
      null,
    ],
  },
};

// mp3 曲目：与点歌台按钮一一对应，播完自动切到下一首，无限轮播。
// 每首 mp3 加载失败时回退到 synth 字段对应的合成旋律。
const MP3_TRACKS = [
  { id: 'music1', label: '音乐 1', emoji: '🎵', url: `${import.meta.env.BASE_URL}music/song1.mp3`, synth: 'xmas' },
  { id: 'music2', label: '音乐 2', emoji: '🎵', url: `${import.meta.env.BASE_URL}music/song2.mp3`, synth: 'birthday' },
];

const STYLE = `
.xm-widget{position:fixed;left:max(12px,env(safe-area-inset-left));bottom:max(12px,env(safe-area-inset-bottom));z-index:6;font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;user-select:none}
.xm-fab{width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,232,204,.28);background:rgba(14,10,20,.66);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);color:#f8d47b;font-size:19px;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.35);transition:transform .18s ease,background .18s ease}
.xm-fab:hover{background:rgba(255,235,214,.16);transform:scale(1.06)}
.xm-fab:active{transform:scale(.94)}
.xm-fab.playing{background:linear-gradient(180deg,#e04b46,#b02c29);color:#fff;border-color:rgba(255,255,255,.35);animation:xmPulse 1.4s ease-in-out infinite}
@keyframes xmPulse{0%,100%{box-shadow:0 0 0 0 rgba(224,75,70,.55)}50%{box-shadow:0 0 0 12px rgba(224,75,70,0)}}
.xm-panel{position:absolute;left:0;bottom:54px;display:none;flex-direction:column;gap:7px;width:168px;padding:12px;border-radius:16px;border:1px solid rgba(255,232,204,.22);background:rgba(14,10,20,.82);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);box-shadow:0 12px 36px rgba(0,0,0,.45)}
.xm-panel.open{display:flex;animation:xmPop .22s ease}
@keyframes xmPop{from{opacity:0;transform:translateY(8px) scale(.96)}to{opacity:1;transform:translateY(0) scale(1)}}
.xm-title{font-size:12px;letter-spacing:.18em;color:rgba(248,212,123,.85);text-align:center;margin-bottom:2px}
.xm-song{display:flex;align-items:center;gap:8px;padding:9px 11px;border-radius:11px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.07);color:#f6ebe0;font-size:13px;cursor:pointer;text-align:left;transition:background .15s ease,border-color .15s ease}
.xm-song:hover{background:rgba(255,255,255,.15)}
.xm-song.active{border-color:rgba(248,212,123,.75);background:rgba(248,212,123,.16);color:#ffe9b8}
.xm-stop{padding:8px;border-radius:11px;border:1px solid rgba(255,255,255,.14);background:transparent;color:rgba(246,235,224,.78);font-size:12px;cursor:pointer}
.xm-stop:hover{background:rgba(255,255,255,.1)}
.xm-eq{display:inline-flex;gap:2px;align-items:flex-end;height:13px;margin-left:auto}
.xm-eq i{width:3px;background:currentColor;border-radius:1px;animation:xmEq .8s ease-in-out infinite}
.xm-eq i:nth-child(1){height:60%;animation-delay:0s}.xm-eq i:nth-child(2){height:100%;animation-delay:.18s}.xm-eq i:nth-child(3){height:40%;animation-delay:.34s}
@keyframes xmEq{0%,100%{transform:scaleY(.4)}50%{transform:scaleY(1)}}
@media (max-width:560px){.xm-widget{bottom:max(10px,env(safe-area-inset-bottom));left:max(10px,env(safe-area-inset-left))}.xm-panel{width:158px}}
@media (prefers-reduced-motion:reduce){.xm-fab.playing{animation:none}.xm-eq i{animation:none}}
`;

class MusicPlayer {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.timer = null;
    this.noteIndex = 0;
    this.nextTime = 0;
    this.current = null; // 'music1' | 'music2'（mp3 曲目 id；合成回退时同样用它做 UI 高亮）
    this.synthId = null; // 当前合成回退对应的 SONGS id
    this.mode = null; // 'mp3' | 'synth' | null
    this.userStopped = false;
    this._gestureBound = false;
    this._trackToken = 0;

    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.volume = 0.5;
    this.audio.addEventListener('ended', () => this._onTrackEnded());
    this.audio.addEventListener('error', () => this._onAudioError());

    this._inject();
    this._bind();
    // 打开页面即尝试自动播放（音乐 1 → 音乐 2 轮播）
    this._tryAutoplay();
  }

  _inject() {
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.appendChild(style);

    const wrap = document.createElement('div');
    wrap.className = 'xm-widget';
    wrap.innerHTML = `
      <div class="xm-panel" id="xm-panel" role="group" aria-label="选择背景音乐">
        <div class="xm-title">点 歌 台</div>
        <button class="xm-song" type="button" data-song="music1">
          <span>🎵</span><span>音乐 1</span>
          <span class="xm-eq" hidden><i></i><i></i><i></i></span>
        </button>
        <button class="xm-song" type="button" data-song="music2">
          <span>🎵</span><span>音乐 2</span>
          <span class="xm-eq" hidden><i></i><i></i><i></i></span>
        </button>
        <button class="xm-stop" type="button">⏹ 停止播放</button>
      </div>
      <button class="xm-fab" id="xm-fab" type="button" aria-expanded="false" aria-label="打开音乐点歌台">🎵</button>
    `;
    document.body.appendChild(wrap);

    this.fab = wrap.querySelector('#xm-fab');
    this.panel = wrap.querySelector('#xm-panel');
    this.songBtns = Array.from(wrap.querySelectorAll('.xm-song'));
    this.stopBtn = wrap.querySelector('.xm-stop');
  }

  _bind() {
    this.fab.addEventListener('click', () => {
      const open = this.panel.classList.toggle('open');
      this.fab.setAttribute('aria-expanded', String(open));
    });
    this.songBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.song;
        if (this.current === id && this.mode) {
          this.stop();
        } else {
          this.userStopped = false;
          this.play(id);
        }
      });
    });
    this.stopBtn.addEventListener('click', () => this.stop());

    // 移动端切后台后音频可能被挂起，回到页面时尝试恢复
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      if (this.mode === 'synth' && this.ctx?.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (this.mode === 'mp3' && this.current && this.audio.paused && !this.userStopped) {
        this.audio.play().catch(() => {});
      }
    });
  }

  // —— 自动播放：先直接尝试；被浏览器拦截时，等用户第一次交互后再开始 ——
  _tryAutoplay() {
    this.play('music1', { auto: true });
  }

  _waitForGesture() {
    if (this._gestureBound) return;
    this._gestureBound = true;
    const kick = () => {
      this._gestureBound = false;
      if (!this.userStopped && !this.mode) {
        this.play(this.current || 'music1');
      }
    };
    for (const evt of ['pointerdown', 'touchstart', 'keydown']) {
      document.addEventListener(evt, kick, { once: true, passive: true });
    }
  }

  _track(id) {
    return MP3_TRACKS.find((t) => t.id === id) || MP3_TRACKS[0];
  }

  _onTrackEnded() {
    if (this.mode !== 'mp3' || !this.current || this.userStopped) return;
    // 播完一首自动切下一首，无限轮播
    const idx = MP3_TRACKS.findIndex((t) => t.id === this.current);
    const next = MP3_TRACKS[(idx + 1) % MP3_TRACKS.length];
    this.play(next.id);
  }

  _onAudioError() {
    // mp3 加载失败（例如文件尚未上传到仓库）：静默回退到合成旋律
    if (this.mode !== 'mp3' || !this.current) return;
    if (!this.audio.src) return;
    console.warn(`[music] mp3 加载失败，回退合成旋律：${this.current}`);
    this._playSynth(this._track(this.current).synth, this.current);
  }

  play(id, { auto = false } = {}) {
    const track = this._track(id);
    const token = ++this._trackToken;
    this.userStopped = false;
    this.current = track.id;
    this.mode = 'mp3';
    this._clearTimer();
    this._stopSynth();

    this.audio.src = track.url;
    this.audio.load();
    const attempt = this.audio.play();
    if (attempt && typeof attempt.catch === 'function') {
      attempt.catch((err) => {
        if (token !== this._trackToken) return; // 已被更新的播放请求取代
        if (err?.name === 'NotAllowedError') {
          // 浏览器禁自动播放：等用户第一次交互后再开始（不报错、不弹窗）
          this.mode = null;
          this._syncUI(false);
          this._waitForGesture();
        } else {
          // 其他播放异常也回退合成旋律
          console.warn('[music] mp3 播放失败，回退合成旋律：', err);
          this._playSynth(track.synth, track.id);
        }
      });
    }
    this._syncUI(true);
    return true;
  }

  stop() {
    this.userStopped = true;
    this._trackToken += 1;
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    this._clearTimer();
    this._stopSynth();
    this.current = null;
    this.synthId = null;
    this.mode = null;
    this._syncUI(false);
  }

  // —— 合成旋律（回退通道，沿用原来的 Web Audio 实现） ——
  _playSynth(synthId, uiId) {
    if (!SONGS[synthId]) return;
    try {
      this._ensureContext();
    } catch (err) {
      console.warn(err);
      return;
    }
    this.ctx.resume().catch(() => {});
    this._clearTimer();
    this.mode = 'synth';
    this.synthId = synthId;
    this.current = uiId || MP3_TRACKS.find((t) => t.synth === synthId)?.id || null;
    this.noteIndex = 0;
    this.nextTime = this.ctx.currentTime + 0.08;
    this.timer = setInterval(this._scheduler, 60);
    this._syncUI(true);
  }

  _stopSynth() {
    this._clearTimer();
    if (this.ctx) {
      // 关闭并重建上下文，立即静音所有余音
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.master = null;
    }
    this.synthId = null;
  }

  _ensureContext() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('当前浏览器不支持 Web Audio');
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    // 简单压限，避免谐波叠加爆音
    const comp = this.ctx.createDynamicsCompressor();
    this.master.connect(comp);
    comp.connect(this.ctx.destination);
  }

  _playNote(freq, start, duration) {
    // 主音：三角波，柔和铃感
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;

    // 高八度泛音，模拟八音盒
    const osc2 = this.ctx.createOscillator();
    const gain2 = this.ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.value = freq * 2;
    gain2.gain.value = 0.28;

    const peak = 0.22;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration * 0.95);
    gain2.gain.setValueAtTime(0.0001, start);
    gain2.gain.exponentialRampToValueAtTime(peak * 0.28, start + 0.01);
    gain2.gain.exponentialRampToValueAtTime(0.0001, start + duration * 0.8);

    osc.connect(gain).connect(this.master);
    osc2.connect(gain2).connect(this.master);
    osc.start(start); osc2.start(start);
    osc.stop(start + duration); osc2.stop(start + duration);
  }

  _scheduler = () => {
    const song = SONGS[this.synthId];
    if (!song || !this.ctx) return;
    const beat = 60 / song.bpm;
    while (this.nextTime < this.ctx.currentTime + 0.2) {
      const item = song.notes[this.noteIndex];
      if (item) {
        const [name, beats] = item;
        const dur = beats * beat;
        this._playNote(NOTE_FREQ[name], this.nextTime, dur);
        this.nextTime += dur;
      } else {
        this.nextTime += beat * 1.2; // 段落/结尾停顿
      }
      this.noteIndex += 1;
      if (this.noteIndex >= song.notes.length) {
        this.noteIndex = 0;
        this.nextTime += beat * 1.6; // 循环间隔
      }
    }
  };

  _clearTimer() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  _syncUI(playing) {
    this.fab.classList.toggle('playing', playing);
    this.fab.textContent = playing ? '♪' : '🎵';
    this.songBtns.forEach((btn) => {
      const active = playing && btn.dataset.song === this.current;
      btn.classList.toggle('active', active);
      const eq = btn.querySelector('.xm-eq');
      if (eq) eq.hidden = !active;
    });
  }
}

export function setupMusicPlayer() {
  if (typeof document === 'undefined') return null;
  if (document.querySelector('.xm-widget')) return null;
  return new MusicPlayer();
}
