import './style.css';
import { Experience } from './scene/Experience.js';
import { HandController } from './interaction/HandController.js';
import { Controls } from './ui/Controls.js';
import { LetterIntro } from './ui/LetterIntro.js';
import { setupMobileLandscape } from './ui/MobileLandscape.js';
import { PhotoStore } from './storage/PhotoStore.js';
import { AudioStore } from './storage/AudioStore.js';
import { readTreeShare, treeShareUrl } from './storage/TreeShare.js';

const canvas = document.getElementById('scene');
const errorOverlay = document.getElementById('webgl-error');
const errorTitle = document.getElementById('webgl-error-title');
const errorText = document.getElementById('webgl-error-text');
const sharedId = new URL(location.href).searchParams.get('s');
let sharedTree;

function showFatalError(msg) {
  errorText.textContent = msg;
  errorOverlay.classList.remove('hidden');
  if (sharedId === null) return;

  const fallback = document.getElementById('share-fallback');
  fallback.classList.remove('hidden');
  const makeTree = document.createElement('a');
  makeTree.href = treeShareUrl();
  makeTree.className = 'tool-btn';
  makeTree.textContent = '制作我的圣诞树';
  errorTitle.textContent = sharedTree?.greeting || '无法打开圣诞树分享';
  fallback.replaceChildren();
  if (sharedTree) {
    const blessing = document.createElement('p');
    blessing.textContent = [sharedTree.blessing?.to, ...(sharedTree.blessing?.lines || [])].filter(Boolean).join('\n');
    const grid = document.createElement('div');
    grid.className = 'photo-grid';
    for (const photo of sharedTree.photos) {
      const original = document.createElement('a');
      original.className = 'photo-thumb-card';
      original.href = photo.url;
      const img = document.createElement('img');
      img.src = photo.url;
      img.alt = '查看分享照片';
      img.loading = 'lazy';
      original.append(img);
      grid.append(original);
    }
    fallback.append(blessing, grid);
  }
  fallback.append(makeTree);
}

async function start() {
  if (sharedId !== null) {
    errorTitle.textContent = '正在打开圣诞树分享';
    errorText.textContent = '正在读取照片和祝福…';
    errorOverlay.classList.remove('hidden');
    sharedTree = await readTreeShare(sharedId);
    errorOverlay.classList.add('hidden');
  }
  let controls = null;
  let landscape;
  const syncPlayback = () => landscape?.setPlaying(
    !experience.introCompleted || Boolean(controls?.openingPlaying) || experience.photoFireworks.playing
  );

  const photoStore = sharedTree ? null : new PhotoStore();
  const audioStore = sharedTree ? null : new AudioStore();

  const experience = new Experience(canvas, {
    // 信件开场期间先hold住树开场，等信纸粒子化时再放开，
    // 让树在信件下方同步螺旋生长、平滑衔接。
    holdIntro: true,
    onStatus: (info) => controls?.updateStatus(info),
    onError: (msg) => showFatalError(msg),
    onIntroStart: () => {
      document.body.classList.add('intro-pending');
      controls?.cancelIntroPoetry();
      syncPlayback();
    },
    onIntroReveal: () => document.body.classList.remove('intro-pending'),
    onIntroComplete: () => {
      controls?.playIntroPoetry();
      syncPlayback();
      handController.schedulePreload();
    },
    onFocusChange: () => controls?.syncModeUI(),
    onReticleUpdate: (st) => controls?.updateReticle(st),
    onCanvasTap: () => landscape?.toggleControls(),
    onPhotoFireworksChange: (playing, failed) => {
      controls?.syncPhotoFireworksUI(playing, failed);
      syncPlayback();
    },
    playFireworksWithoutPhotos: (complete) => controls.playFireworksWithoutPhotos(complete),
  });

  // 圣诞信件开场（信封 → 信纸 → 粒子化 → 树开场）。
  // 初始化失败也不阻塞圣诞树：直接放开树开场。
  let letterIntro = null;
  try {
    letterIntro = new LetterIntro({
      container: document.getElementById('letter-intro'),
      experience,
    });
  } catch (err) {
    console.error(err);
    letterIntro = null;
  }

  const handController = new HandController({
    video: document.getElementById('webcam-video'),
    previewCanvas: document.getElementById('webcam-canvas'),
    onStateChange: (st) => controls?.handleCamState(st),
    onGestureLabel: (text, active) => controls?.handleGestureLabel(text, active),
    onFireworksGesture: () => controls?.startFireworks(),
    onModeCommand: (mode) => {
      if (experience.photoFireworks.playing) return;
      if (mode === 'SCATTER' && experience.mode === 'FOCUS') return;
      if (experience.mode !== mode) {
        experience.setMode(mode);
        controls?.syncModeUI();
      }
    },
    hasPhotos: () =>
      experience.photoWall.hasVisiblePhotos() &&
      (experience.mode === 'SCATTER' || experience.mode === 'FOCUS'),
    onPinchGrab: (ndcX, ndcY) => {
      experience.grabNearestPhoto(ndcX, ndcY, true);
    },
    onPinchRelease: () => experience.releasePinchedPhoto(),
    onPinchSpark: (ndcX, ndcY) => {
      experience.triggerSparkAtNDC(ndcX, ndcY);
    },
    onFrame: (handState, dt) => {
      experience.applyHandInput(handState, dt);
    },
  });

  controls = new Controls({ experience, handController, photoStore, audioStore, sharedTree, onOpeningPlaybackChange: syncPlayback, onReplayLetter: () => letterIntro?.replay() });
  landscape = setupMobileLandscape(
    document.getElementById('btn-landscape'),
    document.getElementById('btn-toolbar-landscape'),
    experience.mobile,
    () => controls.setToolbarHidden(true)
  );
  syncPlayback();
  controls.updateStatus({
    count: experience.treeParticles.particleCount,
    mode: experience.mode,
    theme: experience.targetTheme.name,
  });

  // 信件开场就绪后展示信封；信件模块不可用时直接放开树开场。
  if (letterIntro && !letterIntro.disabled) letterIntro.show();
  else experience.releaseIntro();
}

// 背景音乐由设置面板里的「音乐设置」管理（见 Controls.js），
// 左下角点歌台已删除，不再这里初始化。
start().catch((err) => {
  console.error(err);
  showFatalError(err?.message || '初始化 WebGL 渲染环境失败，请检查浏览器硬件加速设置。');
});

