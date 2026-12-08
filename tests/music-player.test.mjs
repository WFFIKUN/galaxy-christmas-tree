import assert from 'node:assert/strict';
import test from 'node:test';
import { MusicPlayer } from '../src/ui/MusicPlayer.js';
import { AudioStore, MAX_MUSIC_TRACKS, formatAudioDuration } from '../src/storage/AudioStore.js';

class FakeAudio extends EventTarget {
  constructor() {
    super();
    this._src = '';
    this.volume = 1;
    this.preload = '';
    this.paused = true;
    this.played = [];
  }

  set src(value) {
    this._src = value;
  }

  get src() {
    return this._src;
  }

  play() {
    this.paused = false;
    this.played.push(this._src);
    return Promise.resolve();
  }

  pause() {
    this.paused = true;
  }

  load() {}

  removeAttribute() {
    this._src = '';
  }

  end() {
    this.dispatchEvent(new Event('ended'));
  }
}

function track(id, name) {
  return { id, name, duration: 60, blob: new Blob([`audio-${id}`], { type: 'audio/mpeg' }) };
}

function playerWith(tracks) {
  const audio = new FakeAudio();
  const player = new MusicPlayer({ audioFactory: () => audio });
  player.setTracks(tracks);
  return { player, audio };
}

test('two tracks play in order and loop back to the first', () => {
  const { player, audio } = playerWith([track('a', '一.mp3'), track('b', '二.mp3')]);
  assert.equal(player.play(0), true);
  assert.equal(player.currentId, 'a');
  assert.equal(audio.played.length, 1);
  audio.end();
  assert.equal(player.currentId, 'b');
  assert.equal(audio.played.length, 2);
  audio.end();
  assert.equal(player.currentId, 'a');
  assert.equal(audio.played.length, 3);
});

test('a single track loops on itself', () => {
  const { player, audio } = playerWith([track('a', '一.mp3')]);
  player.play(0);
  audio.end();
  assert.equal(player.currentId, 'a');
  assert.equal(audio.played.length, 2);
});

test('zero tracks: play returns false and nothing throws', () => {
  const { player } = playerWith([]);
  assert.equal(player.play(), false);
  assert.equal(player.playing, false);
  player.toggle();
  assert.equal(player.playing, false);
});

test('pause stops playback and toggle resumes it', () => {
  const { player, audio } = playerWith([track('a', '一.mp3')]);
  player.play(0);
  assert.equal(player.playing, true);
  player.toggle();
  assert.equal(player.playing, false);
  assert.equal(audio.paused, true);
  player.toggle();
  assert.equal(player.playing, true);
  assert.equal(player.currentId, 'a');
});

test('removing the playing track plays the next one; removing the last stops', () => {
  const { player, audio } = playerWith([track('a', '一.mp3'), track('b', '二.mp3')]);
  player.play(0);
  player.removeTrack('a');
  assert.equal(player.currentId, 'b');
  assert.equal(player.playing, true);
  assert.equal(audio.played.length, 2);
  player.removeTrack('b');
  assert.equal(player.playing, false);
  assert.equal(player.count, 0);
});

test('removing a non-playing track keeps the current one', () => {
  const { player } = playerWith([track('a', '一.mp3'), track('b', '二.mp3')]);
  player.play(1);
  player.removeTrack('a');
  assert.equal(player.currentId, 'b');
  assert.equal(player.playing, true);
});

test('AudioStore keeps tracks in memory and enforces the two-track cap constant', async () => {
  assert.equal(MAX_MUSIC_TRACKS, 2);
  const store = new AudioStore();
  await store.init();
  assert.deepEqual(await store.getAll(), []);
  await store.add(track('a', '一.mp3'));
  await store.add(track('b', '二.mp3'));
  assert.equal((await store.getAll()).length, 2);
  await store.remove('a');
  assert.deepEqual((await store.getAll()).map((t) => t.id), ['b']);
  await store.clear();
  assert.deepEqual(await store.getAll(), []);
});

test('formatAudioDuration formats m:ss and blanks out unknown durations', () => {
  assert.equal(formatAudioDuration(125), '2:05');
  assert.equal(formatAudioDuration(60), '1:00');
  assert.equal(formatAudioDuration(null), '');
  assert.equal(formatAudioDuration(NaN), '');
});
