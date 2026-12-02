import assert from 'node:assert/strict';
import {bindImageShelf} from '../web/features/image-shelf.js';
import {createEditorFeature} from '../web/features/editor.js';

function escapeAttr(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function unescapeHtml(value) {
  return String(value ?? '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function matchesSelector(el, sel) {
  if (!el || el.nodeType !== 1) return false;
  sel = sel.trim();
  if (sel.startsWith('#')) return el.id === sel.slice(1);
  const attrOnly = [...sel.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)];
  let base = sel.replace(/\[[^\]]+\]/g, '');
  const parts = base.split('.').filter(Boolean);
  const hasTag = base && !base.startsWith('.');
  if (hasTag) {
    const tag = parts.shift().toLowerCase();
    if (el.tagName !== tag) return false;
  }
  for (const cls of parts) {
    if (!el.classList.contains(cls)) return false;
  }
  for (const [, attr, val] of attrOnly) {
    if (!el.hasAttribute(attr)) return false;
    if (val !== undefined && el.getAttribute(attr) !== val) return false;
  }
  return true;
}

class FakeElement {
  constructor(tagName = 'div', id = '') {
    this.nodeType = 1;
    this.tagName = tagName.toLowerCase();
    this.attrs = new Map();
    if (id) this.attrs.set('id', id);
    this.children = [];
    this.parentNode = null;
    this.listeners = new Map();
    this.value = '';
    this.disabled = false;
    this.open = false;
    this.style = { margin: '' };
    this.files = [];
    this._text = '';
    const self = this;
    this.classList = {
      _set() {
        return new Set((self.attrs.get('class') || '').split(/\s+/).filter(Boolean));
      },
      add(...names) {
        const s = this._set();
        names.forEach(n => s.add(n));
        self.attrs.set('class', [...s].join(' '));
      },
      remove(...names) {
        const s = this._set();
        names.forEach(n => s.delete(n));
        if (s.size) self.attrs.set('class', [...s].join(' '));
        else self.attrs.delete('class');
      },
      toggle(name, force) {
        const has = this._set().has(name);
        const on = force === undefined ? !has : Boolean(force);
        if (on) this.add(name);
        else this.remove(name);
      },
      contains(name) {
        return this._set().has(name);
      },
    };
    this.dataset = new Proxy({}, {
      get(_t, prop) {
        const attr = 'data-' + String(prop).replace(/[A-Z]/g, m => '-' + m.toLowerCase());
        return self.attrs.get(attr);
      },
      set(_t, prop, val) {
        const attr = 'data-' + String(prop).replace(/[A-Z]/g, m => '-' + m.toLowerCase());
        self.attrs.set(attr, String(val));
        return true;
      },
    });
  }

  get id() { return this.attrs.get('id') || ''; }
  set id(v) { this.attrs.set('id', String(v)); }
  get className() { return this.attrs.get('class') || ''; }
  set className(v) { this.attrs.set('class', String(v)); }
  get src() { return this.attrs.get('src') || ''; }
  set src(v) { this.attrs.set('src', String(v)); }
  get textContent() {
    if (!this.children.length) return this._text;
    return this.children.map(c => c.textContent).join('');
  }
  set textContent(v) {
    this.children = [];
    this._text = String(v ?? '');
  }
  get innerText() { return this.textContent; }

  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  hasAttribute(k) { return this.attrs.has(k); }
  removeAttribute(k) { this.attrs.delete(k); }

  append(...nodes) {
    for (const node of nodes) {
      if (typeof node === 'string') {
        const span = new FakeElement('span');
        span.textContent = node;
        span.parentNode = this;
        this.children.push(span);
      } else if (node) {
        node.parentNode = this;
        this.children.push(node);
      }
    }
  }
  appendChild(node) { this.append(node); return node; }
  replaceChildren(...nodes) {
    this.children = [];
    this._text = '';
    this.append(...nodes);
  }
  remove() {
    if (!this.parentNode) return;
    const idx = this.parentNode.children.indexOf(this);
    if (idx >= 0) this.parentNode.children.splice(idx, 1);
    this.parentNode = null;
  }
  replaceWith(node) {
    if (!this.parentNode) return;
    const idx = this.parentNode.children.indexOf(this);
    if (idx >= 0) {
      node.parentNode = this.parentNode;
      this.parentNode.children.splice(idx, 1, node);
      this.parentNode = null;
    }
  }
  contains(node) {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }
  closest(selector) {
    let cur = this;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }
  matches(selector) {
    return selector.split(',').some(part => {
      const steps = part.trim().split(/\s+/).filter(Boolean);
      if (!steps.length || !matchesSelector(this, steps[steps.length - 1])) return false;
      let cur = this.parentNode;
      for (let i = steps.length - 2; i >= 0; i--) {
        while (cur && !matchesSelector(cur, steps[i])) cur = cur.parentNode;
        if (!cur) return false;
        cur = cur.parentNode;
      }
      return true;
    });
  }
  querySelectorAll(selector) {
    const out = [];
    const walk = node => {
      for (const child of node.children) {
        if (child.matches(selector)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
  cloneNode(deep = false) {
    const copy = new FakeElement(this.tagName);
    copy.attrs = new Map(this.attrs);
    copy.style = { ...this.style };
    copy._text = this._text;
    copy.value = this.value;
    if (deep) {
      for (const child of this.children) {
        const cc = child.cloneNode(true);
        cc.parentNode = copy;
        copy.children.push(cc);
      }
    }
    return copy;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  showModal() { this.open = true; }
  close() { this.open = false; }
  focus() {}

  get innerHTML() {
    if (!this.children.length) return this._text;
    return this.children.map(c => c.outerHTML).join('');
  }
  set innerHTML(html) {
    this.children = [];
    this._text = '';
    const stack = [this];
    const tokenRe = /<\/?([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g;
    const voidTags = new Set(['img', 'br', 'hr', 'input']);
    let m;
    while ((m = tokenRe.exec(String(html || ''))) !== null) {
      if (m[3] !== undefined) {
        const parent = stack[stack.length - 1];
        const decoded = unescapeHtml(m[3]);
        if (parent.children.length === 0) parent._text += decoded;
        continue;
      }
      const isClose = m[0].startsWith('</');
      const tag = m[1].toLowerCase();
      if (isClose) {
        if (stack.length > 1 && stack[stack.length - 1].tagName === tag) stack.pop();
        continue;
      }
      const el = new FakeElement(tag);
      for (const am of m[2].matchAll(/([a-zA-Z0-9_-]+)(?:="([^"]*)")?/g)) {
        el.setAttribute(am[1], am[2] === undefined ? '' : unescapeHtml(am[2]));
      }
      stack[stack.length - 1].append(el);
      if (!voidTags.has(tag) && !m[2].trim().endsWith('/')) stack.push(el);
    }
  }
  get outerHTML() {
    const attrs = [...this.attrs.entries()].map(([k, v]) => `${k}="${escapeAttr(v)}"`);
    if (this.style.margin) attrs.push(`style="margin:${escapeAttr(this.style.margin)}"`);
    const attrStr = attrs.length ? ' ' + attrs.join(' ') : '';
    if (this.tagName === 'img') return `<img${attrStr}>`;
    return `<${this.tagName}${attrStr}>${this.innerHTML}</${this.tagName}>`;
  }
}

const byId = new Map();
const getEl = selector => {
  if (selector.startsWith('#')) {
    const id = selector.slice(1);
    if (!byId.has(id)) {
      const tag = id === 'imageShelf' ? 'dialog' : 'div';
      byId.set(id, new FakeElement(tag, id));
    }
    return byId.get(id);
  }
  return new FakeElement('div');
};

globalThis.document = {
  body: new FakeElement('body'),
  querySelector: getEl,
  querySelectorAll: () => [],
  createElement: tag => new FakeElement(tag),
  addEventListener() {},
};
globalThis.window = globalThis;
globalThis.innerWidth = 1200;
globalThis.innerHeight = 800;
globalThis.requestAnimationFrame = cb => { cb(); return 1; };

const clipboardCalls = [];
globalThis.Blob = class FakeBlob {
  constructor(parts, opts) {
    this.textContent = parts.join('');
    this.type = opts?.type || '';
  }
};
globalThis.ClipboardItem = class FakeClipboardItem {
  constructor(data) {
    this.data = data;
  }
};
Object.defineProperty(globalThis, 'navigator', {
  value: {
    clipboard: {
      writeText: async text => { clipboardCalls.push({ kind: 'text', text }); },
      write: async items => { clipboardCalls.push({ kind: 'rich', items }); },
    },
  },
  configurable: true,
});
globalThis.CodeMirror = {
  fromTextArea() {
    return {
      on() {},
      getValue() { return getEl('#targetEditor').value; },
      setValue(v) { getEl('#targetEditor').value = v; },
      clearHistory() {},
      getWrapperElement() { return new FakeElement('div'); },
      refresh() {},
      listSelections() { return []; },
      markText() { return { clear() {} }; },
    };
  },
};

const toasts = [];
const state = {
  project: 'Demo',
  current: 'v1_c1_s1.md',
  chapters: [{ name: 'v1_c1_s1.md' }, { name: 'v1_c2_s1.md' }],
  currentImages: [],
  imageUrls: {},
};

const editorFeature = createEditorFeature({
  api: async () => ({}),
  escapeHtml: escapeAttr,
  positionPopover: () => {},
  saveChapter: async () => {},
  state,
  toast: msg => toasts.push(msg),
});
// Attach runtime editor view value accessor
editorFeature.views.target = {
  getValue() { return getEl('#targetEditor').value; },
};

let uploadCalled = 0;
const initialItems = [
  {
    name: 'v1_c1_s1_img_1.png',
    url: '/api/image/v1_c1_s1_img_1.png?project=Demo',
    markup: '![v1_c1_s1_img_1](../image/v1_c1_s1_img_1.png)',
    remote_url: '',
    chapters: ['v1_c1_s1'],
  },
  {
    name: 'v1_c2_s1_img_1.webp',
    url: '/api/image/v1_c2_s1_img_1.webp?project=Demo',
    markup: '![v1_c2_s1_img_1](../image/v1_c2_s1_img_1.webp)',
    remote_url: 'https://cdn.example/novel/Demo/v1_c2_s1_img_1.webp',
    chapters: ['v1_c2_s1'],
  },
];

bindImageShelf({
  api: async (url, opts) => {
    if (url.startsWith('/api/image-shelf/upload-r2') && opts?.method === 'POST') {
      uploadCalled++;
      const uploadedItems = initialItems.map(item => ({
        ...item,
        remote_url: `https://cdn.example/novel/Demo/${item.name}`,
      }));
      return {
        ok: true,
        total: 2,
        uploaded: 1,
        cached: 1,
        items: uploadedItems,
        image_urls: {
          'v1_c1_s1_img_1.png': 'https://cdn.example/novel/Demo/v1_c1_s1_img_1.png',
          'v1_c2_s1_img_1.webp': 'https://cdn.example/novel/Demo/v1_c2_s1_img_1.webp',
        },
      };
    }
    if (url.startsWith('/api/image-shelf?')) {
      return {
        items: initialItems,
        image_urls: { 'v1_c2_s1_img_1.webp': 'https://cdn.example/novel/Demo/v1_c2_s1_img_1.webp' },
      };
    }
    return {};
  },
  state,
  toast: msg => toasts.push(msg),
  openChapter: async () => true,
  editorFeature,
  showView: () => {},
});

// 1. Open image shelf -> verify card 1 has plain button, card 2 has dropdown with Markdown & BBCode
getEl('#imageShelfButton').onclick();
await new Promise(resolve => setTimeout(resolve, 10));

const cards = getEl('#imageShelfItems').children;
assert.equal(cards.length, 2);
const card1Btn = cards[0].querySelector('button.shelf-copy');
assert.ok(card1Btn, 'Unuploaded card should render single button');
await card1Btn.onclick();
assert.equal(clipboardCalls.at(-1).text, '![v1_c1_s1_img_1](../image/v1_c1_s1_img_1.png)');

const card2Menu = cards[1].querySelector('details.shelf-copy-menu');
assert.ok(card2Menu, 'Uploaded card should render compact dropdown menu');
const menuButtons = card2Menu.querySelectorAll('.shelf-copy-popover button');
assert.equal(menuButtons.length, 4);
await menuButtons[0].onclick();
assert.equal(clipboardCalls.at(-1).text, '![v1_c2_s1_img_1](https://cdn.example/novel/Demo/v1_c2_s1_img_1.webp)');
await menuButtons[1].onclick();
assert.equal(clipboardCalls.at(-1).text, '[img]https://cdn.example/novel/Demo/v1_c2_s1_img_1.webp[/img]');

// 2. Click Upload all -> updates state.imageUrls & converts card 1 to dropdown
await getEl('#imageShelfUploadAll').onclick();
assert.equal(uploadCalled, 1);
assert.equal(state.imageUrls['v1_c1_s1_img_1.png'], 'https://cdn.example/novel/Demo/v1_c1_s1_img_1.png');
const updatedCards = getEl('#imageShelfItems').children;
assert.ok(updatedCards[0].querySelector('details.shelf-copy-menu'), 'Card 1 should now show R2 dropdown');
assert.match(toasts.at(-1), /Đã upload 1 ảnh mới lên R2/);

// 3. Test Editor copyTargetPreview with R2 URLs present
getEl('#targetEditor').value = '# Chương 1\n\nĐoạn mở đầu.\n\n![minh hoa](../image/v1_c1_s1_img_1.png)\n\nĐoạn kết.';
editorFeature.bind();
await getEl('#copyTargetPreview').onclick();
const richCall = clipboardCalls.at(-1);
assert.equal(richCall.kind, 'rich');
const copiedHtml = richCall.items[0].data['text/html'].textContent;
const copiedPlain = richCall.items[0].data['text/plain'].textContent;
assert.ok(copiedHtml.includes('<img src="https://cdn.example/novel/Demo/v1_c1_s1_img_1.png"'), copiedHtml);
assert.ok(!copiedHtml.includes('/api/image/'), copiedHtml);
assert.ok(!copiedHtml.includes('image-caption'), copiedHtml);
assert.ok(copiedPlain.includes('[img]https://cdn.example/novel/Demo/v1_c1_s1_img_1.png[/img]'), copiedPlain);
assert.ok(copiedPlain.includes('Chương 1') && copiedPlain.includes('Đoạn mở đầu.') && copiedPlain.includes('Đoạn kết.'));
assert.equal(toasts.at(-1), 'Đã sao chép kèm định dạng và link ảnh R2');

// 4. Test Editor copyTargetPreview when local image has not been uploaded yet
delete state.imageUrls['v1_c1_s1_img_1.png'];
await getEl('#copyTargetPreview').onclick();
const warnCall = clipboardCalls.at(-1);
assert.ok(warnCall.items[0].data['text/plain'].textContent.includes('![minh hoa](../image/v1_c1_s1_img_1.png)'));
assert.match(toasts.at(-1), /còn 1 ảnh chưa lên R2/);

console.log('image-shelf-r2-check-ok');
