import assert from 'node:assert/strict';

function createClassList(initial = []) {
  const classes = new Set(initial);
  return {
    add: (...names) => names.forEach((n) => classes.add(n)),
    remove: (...names) => names.forEach((n) => classes.delete(n)),
    toggle: (n, force) => {
      if (force === undefined) {
        if (classes.has(n)) classes.delete(n);
        else classes.add(n);
      } else if (force) {
        classes.add(n);
      } else {
        classes.delete(n);
      }
    },
    contains: (n) => classes.has(n),
    values: () => [...classes],
  };
}

function matchSingle(el, sel) {
  const s = sel.trim();
  if (!s) return false;
  if (s === 'input:not([type="checkbox"]):not([type="radio"]):not([type="range"])') {
    return el.tagName === 'INPUT' && !['checkbox', 'radio', 'range'].includes(el.type);
  }
  if (s === 'input[type="checkbox"]' || s === 'input[type="radio"]') {
    return el.tagName === 'INPUT' && s.includes(`"${el.type}"`);
  }
  if (s === '[contenteditable="true"]') return el.attributes['contenteditable'] === 'true';
  if (s === '[data-run]') return el.attributes['data-run'] !== undefined;
  if (s.startsWith('button.')) return el.tagName === 'BUTTON' && el.classList.contains(s.slice(7));
  if (s.startsWith('#')) return el.id === s.slice(1);
  if (s.startsWith('.')) {
    const [cls, sub] = s.slice(1).split(/\s+/);
    if (!sub) return el.classList.contains(cls);
    return el.tagName === sub.toUpperCase() && Boolean(el.parent?.classList?.contains(cls));
  }
  return el.tagName === s.toUpperCase();
}

function createElement({ tagName = 'DIV', id = '', classes = [], type = '', rect = { left: 10, top: 10, width: 100, height: 36 }, attributes = {} } = {}) {
  const listeners = new Map();
  const classList = createClassList(classes);
  const el = {
    tagName: tagName.toUpperCase(),
    id,
    type,
    checked: false,
    disabled: false,
    attributes: { ...attributes },
    dataset: {},
    style: {},
    children: [],
    parent: null,
    classList,
    setAttribute(k, v) { this.attributes[k] = String(v); },
    getBoundingClientRect() { return { ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height }; },
    addEventListener(evt, fn) {
      if (!listeners.has(evt)) listeners.set(evt, []);
      listeners.get(evt).push(fn);
    },
    dispatch(evt, extra = {}) {
      for (const fn of listeners.get(evt) || []) fn({ target: this, ...extra });
    },
    append(...nodes) {
      for (const node of nodes) {
        if (node && typeof node === 'object') node.parent = this;
        this.children.push(node);
      }
    },
    matches(selectorList) {
      return selectorList.split(',').some((part) => matchSingle(this, part));
    },
    closest(selectorList) {
      let cur = this;
      while (cur) {
        if (cur.matches?.(selectorList)) return cur;
        cur = cur.parent;
      }
      return null;
    },
    querySelector(selectorList) {
      for (const child of this.children) {
        if (child?.matches?.(selectorList)) return child;
        const nested = child?.querySelector?.(selectorList);
        if (nested) return nested;
      }
      return null;
    },
  };
  return el;
}

const docListeners = new Map();
const rootEl = createElement({ tagName: 'HTML' });
const bodyEl = createElement({ tagName: 'BODY' });
const allImpactEls = [];

function createMockCtx() {
  return {
    save() {}, restore() {}, setTransform() {}, clearRect() {}, translate() {}, rotate() {},
    beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, arc() {}, ellipse() {},
    closePath() {}, fill() {}, stroke() {}, clip() {}, fillRect() {},
  };
}

globalThis.Path2D = class Path2D {
  moveTo() {}
  lineTo() {}
  quadraticCurveTo() {}
  arc() {}
  closePath() {}
};
globalThis.getComputedStyle = () => ({
  getPropertyValue: (prop) => ({ '--accent': '#73c7ec', '--anime-gold': '#e5c07b', 'color-scheme': 'dark' }[prop] || ''),
});
globalThis.document = {
  documentElement: rootEl,
  body: bodyEl,
  addEventListener(evt, fn) {
    if (!docListeners.has(evt)) docListeners.set(evt, []);
    docListeners.get(evt).push(fn);
  },
  createElement(tag) {
    const el = createElement({ tagName: tag });
    if (tag.toUpperCase() === 'CANVAS') {
      el.getContext = () => createMockCtx();
    }
    return el;
  },
  querySelectorAll(sel) {
    if (sel === '.sakuga-impact-frame') return allImpactEls.filter((el) => el.classList.contains('sakuga-impact-frame'));
    return [];
  },
};
globalThis.window = {
  innerWidth: 1280,
  innerHeight: 800,
  devicePixelRatio: 1,
  scrollX: 0,
  scrollY: 0,
  addEventListener() {},
  matchMedia: () => ({ matches: false, addEventListener() {} }),
};

let rafQueue = [];
let simNow = 100;
globalThis.performance = { now: () => simNow };
globalThis.requestAnimationFrame = (cb) => {
  rafQueue.push(cb);
  return rafQueue.length;
};

function dispatchDoc(evt, target, extra = {}) {
  for (const fn of docListeners.get(evt) || []) fn({ target, button: 0, ...extra });
}

function stepFrames(count = 1, stepMs = 16) {
  for (let i = 0; i < count; i++) {
    simNow += stepMs;
    const batch = rafQueue.splice(0);
    for (const cb of batch) cb(simNow);
  }
}

const { createSakugaVfxFeature } = await import(`../web/features/sakuga-vfx.js?test=${Date.now()}`);
const vfx = createSakugaVfxFeature();
vfx.bind();

// 1. Default ON checks
assert.equal(vfx.isEnabled(), true);

// 2. Primary milestone button click spawns particles and triggers impact frame
const saveBtn = createElement({ tagName: 'BUTTON', id: 'saveButton', classes: ['primary'], rect: { left: 900, top: 20, width: 120, height: 40 } });
allImpactEls.push(saveBtn);
bodyEl.append(saveBtn);

dispatchDoc('pointerdown', saveBtn);
assert.ok(window.SakugaFX._debugState().liveCount > 0, 'pointerdown on primary should spawn ticks');
dispatchDoc('click', saveBtn);
assert.equal(saveBtn.classList.contains('sakuga-impact-frame'), true);
assert.equal(window.SakugaFX._debugState().hasCanvas, true);
assert.ok(window.SakugaFX._debugState().liveCount >= 5, 'primary click should spawn burst, puffs, shards, stars, feathers');

// Advance past 45ms impact frame and let particles finish
stepFrames(5, 16);
assert.equal(saveBtn.classList.contains('sakuga-impact-frame'), false);
stepFrames(80, 20);
assert.equal(window.SakugaFX._debugState().liveCount, 0);
assert.equal(window.SakugaFX._debugState().running, false, 'animation loop must sleep when idle');

// 3. Hidden switch checkbox (0x0 input rect, visible <i> sibling) resolves visual anchor
const switchLabel = createElement({ tagName: 'LABEL', classes: ['switch'], rect: { left: 100, top: 100, width: 42, height: 24 } });
const switchInput = createElement({ tagName: 'INPUT', type: 'checkbox', rect: { left: 0, top: 0, width: 0, height: 0 } });
const switchKnob = createElement({ tagName: 'I', rect: { left: 100, top: 100, width: 42, height: 24 } });
switchLabel.append(switchInput, switchKnob);
bodyEl.append(switchLabel);

switchInput.checked = true;
dispatchDoc('change', switchInput);
assert.ok(window.SakugaFX._debugState().liveCount > 0, 'checking hidden switch should spawn slash/shards/star via sibling <i>');
stepFrames(80, 20);
assert.equal(window.SakugaFX._debugState().liveCount, 0);

switchInput.checked = false;
dispatchDoc('change', switchInput);
assert.ok(window.SakugaFX._debugState().liveCount > 0, 'unchecking switch should spawn puff/ticks');
stepFrames(80, 20);

// 4. Strict editor isolation (CodeMirror, textarea, markdown-preview, text inputs)
const cmWrap = createElement({ tagName: 'DIV', classes: ['CodeMirror'] });
const cmChild = createElement({ tagName: 'BUTTON', classes: ['secondary'] });
cmWrap.append(cmChild);
const textarea = createElement({ tagName: 'TEXTAREA' });
const textInput = createElement({ tagName: 'INPUT', type: 'text' });
bodyEl.append(cmWrap, textarea, textInput);

dispatchDoc('pointerdown', cmChild);
dispatchDoc('click', cmChild);
dispatchDoc('pointerdown', textarea);
dispatchDoc('click', textarea);
dispatchDoc('change', textInput);
assert.equal(window.SakugaFX._debugState().liveCount, 0, 'excluded editor zones must spawn 0 particles');

// 5. Toast celebration
const toastEl = createElement({ tagName: 'DIV', id: 'toast', classes: ['toast', 'show'], rect: { left: 800, top: 700, width: 200, height: 42 } });
bodyEl.append(toastEl);
vfx.celebrateToast(toastEl, 'Đã lưu bản dịch');
stepFrames(1, 16);
assert.ok(window.SakugaFX._debugState().liveCount >= 4, 'completion toast should celebrate with puffs, wob, stars, feather, kira');

// 6. Disabling clears everything and ignores clicks
rootEl.dataset.sakugaVfx = 'off';
vfx.syncState();
assert.equal(vfx.isEnabled(), false);
assert.equal(window.SakugaFX._debugState().liveCount, 0);
dispatchDoc('pointerdown', saveBtn);
dispatchDoc('click', saveBtn);
assert.equal(saveBtn.classList.contains('sakuga-impact-frame'), false);
assert.equal(window.SakugaFX._debugState().liveCount, 0);

console.log('sakuga-vfx-check-ok');
