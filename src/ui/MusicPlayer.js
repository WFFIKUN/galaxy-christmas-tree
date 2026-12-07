// MusicPlayer.js
// 纯 Web Audio 合成的点歌台：圣诞歌《Jingle Bells》+《生日快乐歌》
// 不依赖任何外部音频/字体文件，与现有 3D 场景完全解耦。

const NOTE_FREQ = {
  C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.0,
};

// [音名, 拍数]，null 表示休止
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
    this.current = null; // 'xmas' | 'birthday'
    this._inject();
    this._bind();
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
        <button class="xm-song" type="button" data-song="xmas">
          <span>🎄</span><span>圣诞歌</span>
          <span class="xm-eq" hidden><i></i><i></i><i></i></span>
        </button>
        <button class="xm-song" type="button" data-song="birthday">
          <span>🎂</span><span>生日快乐</span>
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
        if (this.current === id && this.ctx) {
          this.stop();
        } else {
          this.play(id);
        }
      });
    });
    this.stopBtn.addEventListener('click', () => this.stop());

    // 移动端切后台后 AudioContext 可能被挂起，回到页面时尝试恢复
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.ctx?.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    });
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
    const song = SONGS[this.current];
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

  play(id) {
    if (!SONGS[id]) return;
    try {
      this._ensureContext();
    } catch (err) {
      console.warn(err);
      return;
    }
    this.ctx.resume().catch(() => {});
    this._clearTimer();
    this.current = id;
    this.noteIndex = 0;
    this.nextTime = this.ctx.currentTime + 0.08;
    this.timer = setInterval(this._scheduler, 60);
    this._syncUI(true);
  }

  stop() {
    this._clearTimer();
    if (this.ctx) {
      // 关闭并重建上下文，立即静音所有余音
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.master = null;
    }
    this.current = null;
    this._syncUI(false);
  }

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
