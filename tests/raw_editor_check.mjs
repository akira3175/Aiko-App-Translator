import assert from 'node:assert/strict';
import { createEditorFeature } from '../web/features/editor.js';

function createClassList(initial = []) {
  const classes = new Set(initial);
  return {
    add: (...names) => names.forEach((n) => classes.add(n)),
    remove: (...names) => names.forEach((n) => classes.delete(n)),
    toggle: (n, force) => {
      if (force === undefined) {
        if (classes.has(n)) classes.delete(n);
        else classes.add(n);
      } else if (force) classes.add(n);
      else classes.delete(n);
    },
    contains: (n) => classes.has(n),
  };
}

function createElement(id = '', classes = []) {
  const listeners = new Map();
  return {
    id,
    value: '',
    checked: false,
    disabled: false,
    hidden: false,
    readOnly: false,
    innerHTML: '',
    textContent: '',
    title: '',
    attributes: {},
    dataset: {},
    style: {},
    classList: createClassList(classes),
    setAttribute(k, v) { this.attributes[k] = String(v); },
    getAttribute(k) { return this.attributes[k]; },
    addEventListener(evt, fn) {
      if (!listeners.has(evt)) listeners.set(evt, []);
      listeners.get(evt).push(fn);
    },
    dispatch(evt, extra = {}) {
      for (const fn of listeners.get(evt) || []) fn({ target: this, currentTarget: this, preventDefault() {}, ...extra });
    },
    focus() {},
    select() {},
    closest(selector) {
      if (selector === '.source-panel' && this.id === 'sourceChild') return elements.get('.source-panel');
      return null;
    },
    getBoundingClientRect() { return { left: 0, top: 0, width: 500, height: 600 }; },
    querySelectorAll() { return []; },
  };
}

const elements = new Map();
function getEl(selector) {
  if (!elements.has(selector)) {
    const cls = selector.startsWith('.') ? [selector.slice(1)] : [];
    elements.set(selector, createElement(selector.replace(/^[#.]/, ''), cls));
  }
  return elements.get(selector);
}

const findOptionButtons = [];
const findActionButtons = [
  Object.assign(createElement(), { dataset: { findEditor: 'source', findAction: 'replace-all' } }),
  Object.assign(createElement(), { dataset: { findEditor: 'source', findAction: 'replace' } }),
];
const editorModeButtons = [
  Object.assign(createElement(), { dataset: { editorMode: 'source-preview' } }),
  Object.assign(createElement(), { dataset: { editorMode: 'source-text' } }),
  Object.assign(createElement(), { dataset: { editorMode: 'target-text' } }),
  Object.assign(createElement(), { dataset: { editorMode: 'target-preview' } }),
];

globalThis.HTMLElement = class {};
globalThis.requestAnimationFrame = (cb) => { cb(); return 1; };
globalThis.matchMedia = () => ({ matches: false });
globalThis.getSelection = () => ({ toString() { return ''; } });
globalThis.document = {
  body: createElement('body'),
  querySelector: getEl,
  querySelectorAll(selector) {
    if (selector === '[data-find-action]') return findActionButtons;
    if (selector === '[data-find-option]') return findOptionButtons;
    if (selector.startsWith('[data-editor-mode^=')) {
      const prefix = selector.match(/"([^"]+)"/)?.[1] || '';
      return editorModeButtons.filter((b) => b.dataset.editorMode.startsWith(prefix));
    }
    return [];
  },
  addEventListener() {},
};

function makeCodeMirror(textarea, options) {
  let value = textarea.value || '';
  let focused = false;
  const opts = { ...options };
  const handlers = new Map();
  const wrapper = createElement(`${textarea.id}Wrapper`);
  const emit = (evt) => {
    for (const fn of handlers.get(evt) || []) fn(cm);
  };
  const cm = {
    on(evt, fn) {
      if (!handlers.has(evt)) handlers.set(evt, []);
      handlers.get(evt).push(fn);
    },
    getValue() { return value; },
    setValue(next) {
      value = String(next ?? '');
      emit('change');
    },
    clearHistory() {},
    getOption(key) { return opts[key]; },
    setOption(key, val) { opts[key] = val; },
    listSelections() { return []; },
    markText() { return { clear() {} }; },
    refresh() {},
    getCursor() { return { line: 0, ch: 0 }; },
    setCursor() {},
    setSelection() {},
    getSelection() { return 'selected'; },
    getRange() { return ''; },
    indexFromPos(pos) {
      const lines = value.split('\n');
      let idx = 0;
      for (let i = 0; i < pos.line; i++) idx += lines[i].length + 1;
      return idx + pos.ch;
    },
    posFromIndex(index) {
      const prefix = value.slice(0, index);
      const lines = prefix.split('\n');
      return { line: lines.length - 1, ch: lines[lines.length - 1].length };
    },
    replaceRange(text, from, to) {
      const start = cm.indexFromPos(from);
      const end = to ? cm.indexFromPos(to) : start;
      value = value.slice(0, start) + text + value.slice(end);
      emit('change');
    },
    operation(fn) { fn(); },
    focus() { focused = true; },
    blur() { focused = false; },
    hasFocus() { return focused; },
    scrollIntoView() {},
    getWrapperElement() { return wrapper; },
    getScrollerElement() { return { scrollTop: 0 }; },
    charCoords() { return { top: 0 }; },
    getScrollInfo() { return { clientHeight: 400 }; },
  };
  return cm;
}

globalThis.CodeMirror = { fromTextArea: makeCodeMirror };

const state = {
  project: 'Demo',
  current: null,
  currentImages: [],
  imageUrls: {},
  dirty: false,
  sourceEditing: false,
  sourceDirty: false,
  sourceSaving: false,
  timer: null,
};
const toasts = [];
let apiCalls = 0;
let confirmCalls = 0;
let confirmResult = true;
globalThis.confirm = () => {
  confirmCalls++;
  return confirmResult;
};

let saveSourceCalls = 0;
const editorFeature = createEditorFeature({
  api: async () => {
    apiCalls++;
    return { translated: 'x', detected_language: 'zh' };
  },
  escapeHtml: (v) => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;'),
  positionPopover() {},
  saveChapter: async () => {},
  saveSourceChapter: async () => {
    saveSourceCalls++;
    const formatted = '# Title\n\nSaved line\n';
    editorFeature.setEditorValue('source', formatted);
    editorFeature.lockSource();
  },
  state,
  toast: (msg) => toasts.push(msg),
});

editorFeature.init();
editorFeature.bind();
editorFeature.setEditorMode('source-preview');

// 1. Locked by default, cannot unlock without a selected chapter.
assert.equal(editorFeature.views.source.getOption('readOnly'), true);
assert.equal(getEl('#toggleSourceEdit').hidden, false);
assert.equal(getEl('#cancelSourceEdit').hidden, true);
assert.equal(getEl('#saveSourceButton').hidden, true);
assert.equal(getEl('#sourceReplaceRow').hidden, true);
assert.equal(getEl('#sourceFindBar').classList.contains('replace-bar'), false);

getEl('#toggleSourceEdit').onclick();
assert.equal(state.sourceEditing, false);
assert.equal(toasts.at(-1), 'Hãy chọn một chương trước');

// 2. Load chapter: remains locked; preview double-click must not unlock or switch when locked.
state.current = 'v1_c1_s1.md';
editorFeature.setEditorValue('source', '# Title\n\nFoo foo\n');
editorFeature.lockSource();
getEl('#sourcePreview').ondblclick({
  target: { closest: () => ({ dataset: { sourceLine: '0' } }) },
  clientY: 80,
  preventDefault() {},
});
assert.equal(getEl('#sourceEditorShell').classList.contains('editor-hidden'), true);

// 3. Unlock source: enables editing, switches to source-text, shows Cancel/Save and replace row.
getEl('#toggleSourceEdit').onclick();
assert.equal(state.sourceEditing, true);
assert.equal(state.sourceDirty, false);
assert.equal(editorFeature.views.source.getOption('readOnly'), false);
assert.equal(getEl('#toggleSourceEdit').hidden, true);
assert.equal(getEl('#cancelSourceEdit').hidden, false);
assert.equal(getEl('#saveSourceButton').hidden, false);
assert.equal(getEl('#saveSourceButton').disabled, false);
assert.equal(getEl('#sourceReplaceRow').hidden, false);
assert.equal(getEl('#sourceFindBar').classList.contains('replace-bar'), true);
assert.equal(getEl('.source-panel').classList.contains('is-editing-source'), true);
assert.equal(getEl('#sourceEditorShell').classList.contains('editor-hidden'), false);

// 4. Selection lookup does not pop up while editing source.
editorFeature.views.source.getWrapperElement().dispatch('mouseup', { clientX: 10, clientY: 10 });
assert.equal(apiCalls, 0);

// 5. Find & replace inside unlocked source updates text and marks only sourceDirty (never target dirty/autosave).
getEl('#sourceFind').value = 'foo';
getEl('#sourceReplace').value = 'Bar';
findActionButtons[0].onclick();
assert.equal(editorFeature.value('source'), '# Title\n\nBar Bar\n');
assert.equal(state.sourceDirty, true);
assert.equal(state.dirty, false);
assert.equal(state.timer, null);

// 6. Cancel with confirmation reverts source and relocks.
confirmResult = true;
getEl('#cancelSourceEdit').onclick();
assert.equal(editorFeature.value('source'), '# Title\n\nFoo foo\n');
assert.equal(state.sourceEditing, false);
assert.equal(state.sourceDirty, false);
assert.equal(editorFeature.views.source.getOption('readOnly'), true);
assert.equal(getEl('#sourceReplaceRow').hidden, true);

// 7. Unlock without changes -> confirmDiscardSource relocks silently without confirm().
const prevConfirms = confirmCalls;
getEl('#toggleSourceEdit').onclick();
assert.equal(editorFeature.confirmDiscardSource(), true);
assert.equal(confirmCalls, prevConfirms);
assert.equal(state.sourceEditing, false);

// 8. Unlock, edit, and save via Ctrl+S inside focused source editor.
getEl('#toggleSourceEdit').onclick();
editorFeature.views.source.focus();
editorFeature.views.source.setValue('  # Title  \n  Saved line');
assert.equal(state.sourceDirty, true);
const handledShortcut = editorFeature.handleShortcut({
  ctrlKey: true,
  metaKey: false,
  key: 's',
  target: null,
  preventDefault() {},
});
assert.equal(handledShortcut, true);
assert.equal(saveSourceCalls, 1);
assert.equal(state.sourceEditing, false);
assert.equal(state.sourceDirty, false);
assert.equal(editorFeature.views.source.getOption('readOnly'), true);
assert.equal(editorFeature.value('source'), '# Title\n\nSaved line\n');

console.log('raw-editor-check-ok');
