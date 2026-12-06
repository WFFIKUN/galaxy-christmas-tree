const ROTATED_CLASS = 'landscape-rotated';

export function setupMobileLandscape(button, toolbarButton, mobile, hideToolbar = () => {}) {
  if (!mobile) return;
  const portrait = window.matchMedia('(orientation: portrait)');
  let enabled = false;
  let entryPosition = portrait.matches ? 'intro' : null;
  let playing = false;
  let controlsHidden = false;
  let timer;
  const classes = document.body.classList;
  const sync = () => {
    const rotated = enabled && portrait.matches;
    const isIntroPrompt = entryPosition === 'intro';
    const rotationChanged = classes.contains(ROTATED_CLASS) !== rotated;
    classes.toggle(ROTATED_CLASS, rotated);
    classes.toggle('mobile-playback', playing);
    classes.toggle('playback-controls-hidden', controlsHidden);
    button.hidden = !playing || (controlsHidden && !isIntroPrompt) || (!enabled && (!entryPosition || !portrait.matches));
    button.classList.toggle('landscape-toggle-intro', isIntroPrompt);
    toolbarButton.hidden = !enabled && !portrait.matches;
    button.textContent = toolbarButton.textContent = enabled ? '退出横屏' : '横屏';
    if (rotationChanged) window.dispatchEvent(new Event('resize'));
  };

  const setPlaying = (nextPlaying) => {
    if (playing === nextPlaying) return;
    playing = nextPlaying;
    controlsHidden = playing;
    if (!playing) {
      window.clearTimeout(timer);
      entryPosition = null;
    }
    sync();
    hideToolbar();
  };

  const toggleControls = () => {
    if (!playing) return;
    controlsHidden = !controlsHidden;
    sync();
    if (controlsHidden) hideToolbar();
  };

  const toggle = () => {
    window.clearTimeout(timer);
    entryPosition = null;
    enabled = !enabled;
    sync();
    hideToolbar();
  };
  button.addEventListener('click', toggle);
  toolbarButton.addEventListener('click', toggle);
  portrait.addEventListener('change', sync);

  sync();
  if (portrait.matches) {
    timer = window.setTimeout(() => {
      entryPosition = 'corner';
      sync();
    }, 4000);
  }

  return { setPlaying, toggleControls };
}

export function isLandscapeRotated() {
  return document.body.classList.contains(ROTATED_CLASS);
}

export function canvasPoint(canvas, clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  return isLandscapeRotated()
    ? [clientY - rect.top, rect.right - clientX]
    : [clientX - rect.left, clientY - rect.top];
}
