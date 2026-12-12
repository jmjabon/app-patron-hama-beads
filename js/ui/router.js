const screens = new Map();
let activeName = null;

export function registerScreen(name, controller) {
  screens.set(name, controller);
}

export function navigateTo(name, params = {}) {
  if (!screens.has(name)) return;

  if (activeName && activeName !== name) {
    const prevEl = document.getElementById(`screen-${activeName}`);
    const prevCtrl = screens.get(activeName);
    prevCtrl?.onLeave?.();
    prevEl?.classList.remove('is-active');
  }

  activeName = name;
  const nextEl = document.getElementById(`screen-${name}`);
  const nextCtrl = screens.get(name);
  nextEl?.classList.add('is-active');
  nextCtrl?.onEnter?.(params);
}

export function getActiveScreen() {
  return activeName;
}