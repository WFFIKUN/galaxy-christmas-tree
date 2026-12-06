const ROTATED_CLASS = 'landscape-rotated';

export function setupMobileLandscape(button, mobile) {
  const portrait = window.matchMedia('(orientation: portrait)');
  if (!mobile || !portrait.matches) return;

  let enabled = false;
  let entryPosition = 'intro';
  const classes = document.body.classList;
  const sync = () => {
    const rotated = enabled && portrait.matches;
    const rotationChanged = classes.contains(ROTATED_CLASS) !== rotated;
    classes.toggle(ROTATED_CLASS, rotated);
    button.hidden = !enabled && (!entryPosition || !portrait.matches);
    button.classList.toggle('landscape-toggle-intro', entryPosition === 'intro');
    button.textContent = enabled ? '退出横屏' : '横屏';
    if (rotationChanged) window.dispatchEvent(new Event('resize'));
  };
  sync();

  const timer = window.setTimeout(() => {
    entryPosition = 'corner';
    sync();
  }, 4000);

  button.addEventListener('click', () => {
    window.clearTimeout(timer);
    entryPosition = null;
    enabled = !enabled;
    sync();
  });
  portrait.addEventListener('change', sync);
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
