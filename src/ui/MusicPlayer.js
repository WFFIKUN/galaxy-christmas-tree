// MusicPlayer.js
// 纯播放引擎，不创建任何 UI：
// - 播放列表来自用户在「音乐设置」里上传的音频（AudioStore，IndexedDB）
// - 2 首按顺序轮播，1 首单曲循环，0 首不播、不报错
// - 打开页面后尝试自动播放，浏览器拦截时等用户第一次交互后再开始
// - 音量 0.5；删除正在播的音频时自动播下一首，没有就停

export const MUSIC_VOLUME = 0.5;

export class MusicPlayer {
  /**
   * @param {object} [options]
   * @param {() => HTMLAudioElement} [options.audioFactory] 注入音频元素（测试用）
   * @param {(state: {playing: boolean, currentId: string|null, count: number}) => void} [options.onStateChange]
   */
  constructor({ audioFactory = () => new Audio(), onStateChange = () => {} } = {}) {
    this._audioFactory = audioFactory;
    this._onStateChange = onStateChange;
    this.audio = audioFactory();
    this.audio.preload = 'auto';
    this.audio.volume = MUSIC_VOLUME;
    this.audio.addEventListener('ended', () => this._onTrackEnded());
    this.audio.addEventListener('error', () => this._onTrackError());

    /** @type {{id: string, name: string, duration: number|null, blob: Blob}[]} */
    this.tracks = [];
    this._urls = new Map(); // id -> object URL
    this.currentIndex = -1;
    this.playing = false;
    this.userStopped = false;
    this._gestureBound = false;
    this._trackToken = 0;
    this._failCount = 0; // 连续播失败计数，避免坏文件无限跳播
  }

  get count() {
    return this.tracks.length;
  }

  get currentId() {
    return this.currentIndex >= 0 ? this.tracks[this.currentIndex]?.id ?? null : null;
  }

  _emit() {
    this._onStateChange({
      playing: this.playing,
      currentId: this.currentId,
      count: this.tracks.length,
    });
  }

  _trackUrl(track) {
    if (!this._urls.has(track.id)) {
      this._urls.set(track.id, URL.createObjectURL(track.blob));
    }
    return this._urls.get(track.id);
  }

  _revokeUrl(id) {
    const url = this._urls.get(id);
    if (url) {
      URL.revokeObjectURL(url);
      this._urls.delete(id);
    }
  }

  /** 用新列表替换播放列表；尽量保持正在播的曲目不断。 */
  setTracks(tracks) {
    const keepId = this.currentId;
    const keepPlaying = this.playing;
    const oldIds = new Set(this.tracks.map((t) => t.id));
    for (const id of oldIds) {
      if (!tracks.some((t) => t.id === id)) this._revokeUrl(id);
    }
    this.tracks = [...tracks];
    if (keepId) {
      const idx = this.tracks.findIndex((t) => t.id === keepId);
      this.currentIndex = idx;
      if (idx === -1 && keepPlaying) {
        this.playing = false;
        this.audio.pause();
      }
    } else {
      this.currentIndex = -1;
    }
    this._emit();
  }

  /** 删除一首；删掉正在播的就播下一首，没有就停。 */
  removeTrack(id) {
    const idx = this.tracks.findIndex((t) => t.id === id);
    if (idx === -1) return;
    const wasCurrent = idx === this.currentIndex;
    const wasPlaying = this.playing;
    this.tracks.splice(idx, 1);
    this._revokeUrl(id);
    if (!this.tracks.length) {
      this.currentIndex = -1;
      this.playing = false;
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
      this._emit();
      return;
    }
    if (wasCurrent) {
      // 下一首顶上来（删的是最后一首就回到第一首）
      this.currentIndex = idx % this.tracks.length;
      if (wasPlaying && !this.userStopped) {
        this._playCurrent();
      } else {
        this.playing = false;
        this._emit();
      }
      return;
    }
    if (idx < this.currentIndex) this.currentIndex -= 1;
    this._emit();
  }

  _playCurrent() {
    const track = this.tracks[this.currentIndex];
    if (!track) {
      this.playing = false;
      this._emit();
      return;
    }
    const token = ++this._trackToken;
    this.audio.src = this._trackUrl(track);
    this.audio.load();
    const attempt = this.audio.play();
    if (attempt && typeof attempt.catch === 'function') {
      attempt.catch((err) => {
        if (token !== this._trackToken) return; // 已被更新的播放请求取代
        if (err?.name === 'NotAllowedError') {
          // 浏览器禁自动播放：等用户第一次交互后再开始（不报错、不弹窗）
          this.playing = false;
          this._emit();
          this._waitForGesture();
        } else {
          console.warn('[music] 音频播放失败，跳到下一首：', err);
          this._skipBroken();
        }
      });
    }
    this.playing = true;
    this._emit();
  }

  play(index = this.currentIndex >= 0 ? this.currentIndex : 0) {
    if (!this.tracks.length) return false;
    this.userStopped = false;
    this._failCount = 0;
    this.currentIndex = ((index % this.tracks.length) + this.tracks.length) % this.tracks.length;
    this._playCurrent();
    return true;
  }

  pause() {
    this.userStopped = true;
    this._trackToken += 1;
    this.audio.pause();
    this.playing = false;
    this._emit();
  }

  toggle() {
    if (this.playing) {
      this.pause();
    } else {
      this.play();
    }
  }

  stop() {
    this.userStopped = true;
    this._trackToken += 1;
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    this.playing = false;
    this._emit();
  }

  /** 切回页面时恢复播放（仅当用户没手动暂停且当前没在播）。 */
  resume() {
    if (!this.tracks.length || this.userStopped || this.playing) return;
    this.play(this.currentIndex >= 0 ? this.currentIndex : 0);
  }

  /** 打开页面后尝试自动播放（从第一首开始轮播）。 */
  tryAutoplay() {
    if (!this.tracks.length || this.playing) return;
    this.play(0);
  }

  _waitForGesture() {
    if (this._gestureBound || typeof document === 'undefined') return;
    this._gestureBound = true;
    const kick = () => {
      this._gestureBound = false;
      if (!this.userStopped && !this.playing && this.tracks.length) {
        this.play(this.currentIndex >= 0 ? this.currentIndex : 0);
      }
    };
    for (const evt of ['pointerdown', 'touchstart', 'keydown']) {
      document.addEventListener(evt, kick, { once: true, passive: true });
    }
  }

  _onTrackEnded() {
    if (!this.playing || this.userStopped || !this.tracks.length) return;
    this._failCount = 0;
    // 播完一首自动切下一首；只有一首时回到自己（单曲循环）
    this.currentIndex = (this.currentIndex + 1) % this.tracks.length;
    this._playCurrent();
  }

  _onTrackError() {
    if (!this.playing || !this.audio.src) return;
    this._skipBroken();
  }

  _skipBroken() {
    // 连续坏文件超过列表长度就停，避免无限跳播
    this._failCount += 1;
    if (this._failCount > this.tracks.length) {
      this.playing = false;
      this._emit();
      return;
    }
    this.currentIndex = (this.currentIndex + 1) % this.tracks.length;
    this._playCurrent();
  }

  dispose() {
    this._trackToken += 1;
    this.audio.pause();
    for (const id of Array.from(this._urls.keys())) this._revokeUrl(id);
    this.tracks = [];
    this.currentIndex = -1;
    this.playing = false;
  }
}
