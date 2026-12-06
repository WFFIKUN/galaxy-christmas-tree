const ROTATED_CLASS = 'landscape-rotated';

export function setupMobileLandscape(button, toolbarButton, mobile, hideToolbar = () => {}) {
  if (!mobile) return;
  const portrait = window.matchMedia('(orientation: portrait)');
  let enabled = false;
  let entryPosition = portrait.matches ? 'intro' : null;
  let controlsHidden = false;
  let timer;
  const classes = document.body.classList;
  const sync = () => {
    const rotated = enabled && portrait.matches;
    const rotationChanged = classes.contains(ROTATED_CLASS) !== rotated;
    const inLandscape = enabled || !portrait.matches;
    const immersive = controlsHidden && inLandscape;
    classes.toggle(ROTATED_CLASS, rotated);
    classes.toggle('mobile-landscape', inLandscape);
    classes.toggle('landscape-controls-hidden', immersive);
    button.hidden = immersive || (!enabled && (!entryPosition || !portrait.matches));
    button.classList.toggle('landscape-toggle-intro', entryPosition === 'intro');
    toolbarButton.hidden = !enabled && !portrait.matches;
    button.textContent = toolbarButton.textContent = enabled ? '退出横屏' : '横屏';
    if (rotationChanged) window.dispatchEvent(new Event('resize'));
  };

  const hideControls = () => {
    if (!enabled && portrait.matches) return;
    controlsHidden = true;
    sync();
    hideToolbar();
  };

  const revealControls = () => {
    if (!controlsHidden) return;
    controlsHidden = false;
    sync();
  };

  const finishPlayback = () => {
    window.clearTimeout(timer);
    entryPosition = null;
    controlsHidden = false;
    sync();
  };

  const toggle = () => {
    window.clearTimeout(timer);
    entryPosition = null;
    enabled = !enabled;
    if (enabled) hideControls();
    else {
      controlsHidden = false;
      sync();
    }
  };
  button.addEventListener('click', toggle);
  toolbarButton.addEventListener('click', toggle);
  portrait.addEventListener('change', () => {
    if (!portrait.matches && !enabled) hideControls();
    else sync();
  });

  if (portrait.matches) {
    sync();
    timer = window.setTimeout(() => {
      entryPosition = 'corner';
      sync();
    }, 4000);
  } else hideControls();

  return { hideControls, revealControls, finishPlayback };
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
