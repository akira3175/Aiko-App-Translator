// Sakuga VFX micro-interactions for Aiko App Translator.
// Spring physics and 2-tone cel-shaded particle primitives adapted from
// finktheartist/sakuga-vfx (MIT License: https://github.com/finktheartist/sakuga-vfx),
// tailored with Aiko vector motifs (stars & quill feathers) and strict editor isolation.

const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const out = (t) => 1 - (1 - t) ** 3;
const inn = (t) => t * t * t;
const back = (t) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;

const EXCLUDED_SELECTOR =
  '.editor-shell, .CodeMirror, textarea, .markdown-preview, [contenteditable="true"], .find-bar, .editor-actions, .punctuation-popover, input:not([type="checkbox"]):not([type="radio"]):not([type="range"])';
const BUTTON_SELECTOR =
  'button.primary, button.secondary, .nav-item, .segmented button, .settings-tabs button, .pipeline-tabs button, .context-tabs button, .help-topics button, .theme-option';
const TAB_NAV_SELECTOR =
  '.nav-item, .segmented button, .settings-tabs button, .pipeline-tabs button, .context-tabs button, .help-topics button, .theme-option';
const MILESTONE_SELECTOR =
  '#saveButton, #saveSourceButton, #confirmRetranslate, #confirmTask, #confirmBookExport, #confirmNewProject, #confirmChapterImport, #saveCharacters, #saveGlossaryButton, #saveContextEdit, #savePronounEdit, #createShare, #savePythonSettings, #saveR19, [data-run]';
const COMPLETION_TOAST_RE = /^(Đã lưu|Đã tạo|Đã xuất|Đã cập nhật|Hoàn tất|Đã nhập)/i;

const canRender = () =>
  typeof window !== 'undefined' &&
  typeof document !== 'undefined' &&
  typeof Path2D !== 'undefined' &&
  typeof getComputedStyle === 'function';

class Spring {
  constructor(x = 0, k = 300, d = 20) {
    this.x = x;
    this.v = 0;
    this.to = x;
    this.k = k;
    this.d = d;
  }
  step(dt) {
    if (!(dt > 0)) return this.x;
    for (let n = Math.ceil(dt / 0.008), h = dt / n; n--; ) {
      this.v += (-this.k * (this.x - this.to) - this.d * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}

export function createSakugaVfxFeature() {
  let bound = false;
  let calm = false;
  let g = null;
  let dpr = 1;
  let now = 0;
  let last = 0;
  let running = false;
  let scheduled = false;
  let steppingSync = false;
  let paletteKey = '';
  let palette = {
    fill: '#ffffff',
    shade: '#b8b3ff',
    line: '#5a4fd8',
    accent: '#ff5fa8',
    ink: '#1d1a4a',
    gold: '#f5b841',
    sky: '#73c7ec',
  };

  const front = { c: null, g: null, live: [], dirty: false };
  const frames = new Set();
  const timers = [];
  const springs = new WeakMap();
  const trackedEls = new Set();
  let lastPointerDown = null;

  function isEnabled() {
    return canRender() && !calm && document.documentElement?.dataset?.sakugaVfx !== 'off';
  }

  function getPalette() {
    if (!canRender()) return palette;
    const root = document.documentElement;
    const theme = root?.dataset?.theme || '';
    const animeUi = root?.dataset?.animeUi || '';
    const key = `${theme}|${animeUi}`;
    if (key === paletteKey) return palette;
    paletteKey = key;

    if (theme === 'sakuga-paper') {
      palette = {
        fill: '#ffffff',
        shade: '#b8b3ff',
        line: '#5a4fd8',
        accent: '#ff5fa8',
        ink: '#1d1a4a',
        gold: '#f5b841',
        sky: '#73c7ec',
      };
      return palette;
    }

    const styles = getComputedStyle(root);
    const accent = styles.getPropertyValue('--accent').trim();
    const gold = styles.getPropertyValue('--anime-gold').trim();
    const scheme = styles.getPropertyValue('color-scheme').trim();
    const isDark = scheme.includes('dark');

    palette = isDark
      ? {
          fill: '#f7fbff',
          shade: '#9ecbff',
          line: accent || '#55afd4',
          accent: accent || '#73c7ec',
          ink: '#0f172a',
          gold: gold || '#f5c451',
          sky: '#8fd3ff',
        }
      : {
          fill: '#ffffff',
          shade: '#cfe4ff',
          line: '#234078',
          accent: accent || '#4aa3ff',
          ink: '#1d2b4a',
          gold: gold || '#f5b841',
          sky: '#73c7ec',
        };
    return palette;
  }

  function size() {
    if (!canRender()) return;
    dpr = Math.min(2.5, window.devicePixelRatio || 1);
    if (front.c) {
      front.c.width = Math.round((window.innerWidth || 0) * dpr);
      front.c.height = Math.round((window.innerHeight || 0) * dpr);
    }
  }

  function ensureFront() {
    if (front.c) return Boolean(front.g);
    if (!canRender() || !document.body) return false;
    const c = document.createElement('canvas');
    c.className = 'sakuga-fx';
    c.setAttribute('aria-hidden', 'true');
    const ctx = c.getContext?.('2d');
    if (!ctx) return false;
    front.c = c;
    front.g = ctx;
    document.body.append(c);
    size();
    return true;
  }

  function scheduleLoop() {
    if (!running || scheduled || steppingSync) return;
    if (typeof requestAnimationFrame !== 'function') return;
    scheduled = true;
    let returned = false;
    requestAnimationFrame((ms) => {
      scheduled = false;
      if (!returned) {
        steppingSync = true;
        try {
          loop(ms);
        } finally {
          steppingSync = false;
          running = false;
        }
        return;
      }
      loop(ms);
    });
    returned = true;
  }

  function start() {
    if (running || !canRender()) return;
    running = true;
    last = typeof performance !== 'undefined' ? performance.now() : 0;
    scheduleLoop();
  }

  function later(ms, f) {
    timers.push({ at: now + ms / 1000, f });
    start();
  }

  function tick(dt) {
    if (!front.c || !front.g || (!front.live.length && !front.dirty)) return;
    const ox = window.scrollX || 0;
    const oy = window.scrollY || 0;
    g = front.g;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, front.c.width / dpr, front.c.height / dpr);
    g.translate(-ox, -oy);
    g.lineJoin = g.lineCap = 'round';
    front.live = front.live.filter((p) => !p.dead && (p.t += dt) < p.life);
    const P = getPalette();
    for (const p of front.live) {
      g.save();
      p.draw(p.t / p.life, p.t, dt, P);
      g.restore();
    }
    front.dirty = front.live.length > 0;
  }

  function advance(dt) {
    now += dt;
    const due = timers.filter((q) => q.at <= now).sort((a, b) => a.at - b.at);
    if (due.length) {
      for (const q of due) {
        const idx = timers.indexOf(q);
        if (idx >= 0) timers.splice(idx, 1);
      }
    }
    for (const q of due) q.f();
    for (const f of [...frames]) f(dt);
    tick(dt);
  }

  function loop(ms) {
    if (!running) return;
    const currentMs = typeof ms === 'number' ? ms : (typeof performance !== 'undefined' ? performance.now() : last + 16);
    const dt = clamp((currentMs - last) / 1000, 0, 0.034) || 0.016;
    last = currentMs;
    advance(dt);
    if (!frames.size && !timers.length && !front.live.length && !front.dirty) {
      running = false;
      return;
    }
    if (!steppingSync) scheduleLoop();
  }

  function add(life, draw) {
    const p = { t: 0, life, draw };
    if (!isEnabled() || !ensureFront()) return p;
    front.live.push(p);
    start();
    return p;
  }

  function blob(cs, lw = 1.5, _unused = false, { lx = -1, arcs = false, deep = 1 } = {}) {
    const P = getPalette();
    const u = new Path2D();
    for (const [x, y, r] of cs) {
      if (r > 0.3) {
        u.moveTo(x + r, y);
        u.arc(x, y, r, 0, TAU);
      }
    }
    g.save();
    g.lineWidth = lw * 2;
    g.strokeStyle = P.line;
    g.stroke(u);
    g.restore();

    g.save();
    g.clip(u);
    g.fillStyle = P.shade;
    g.fillRect(-1e4, -1e4, 2e4, 2e4);
    const r = cs[0] ? cs[0][2] : 8;
    g.save();
    g.translate(lx * r * 0.2 * deep, -r * 0.26 * deep);
    g.fillStyle = P.fill;
    g.fill(u);
    g.restore();
    if (arcs) {
      g.strokeStyle = P.line;
      g.lineWidth = lw * 0.75;
      g.beginPath();
      for (const [x, y, rr] of cs) {
        if (rr > 3) {
          g.moveTo(x + Math.cos(-2.7) * rr, y + Math.sin(-2.7) * rr);
          g.arc(x, y, rr, -2.7, -0.5);
        }
      }
      g.stroke();
    }
    g.restore();
  }

  function shape(path, lw = 1.5, off = 3, fill, shade) {
    const P = getPalette();
    g.save();
    g.lineWidth = lw * 2;
    g.strokeStyle = P.line;
    g.stroke(path);
    g.restore();

    g.save();
    g.clip(path);
    g.fillStyle = shade || P.shade;
    g.fillRect(-1e4, -1e4, 2e4, 2e4);
    g.translate(-off * 0.7, -off);
    g.fillStyle = fill || P.fill;
    g.fill(path);
    g.restore();
  }

  function puff(x, y, { n = 5, size = 13, vx = 0, vy = -18, life = 0.8, spread = 1 } = {}) {
    const lobes = Array.from({ length: n }, (_, i) => ({
      a: (i / n) * TAU + rnd(0.6),
      d: rnd(0.25, 0.9) * size * spread,
      r: rnd(0.55, 1) * size,
      ph: rnd(TAU),
      sp: rnd(0.6, 1.3),
    }));
    lobes.unshift({ a: 0, d: 0, r: size, ph: 0, sp: 1 });
    add(life, (k, t) => {
      const grow = back(clamp(t / 0.22));
      const die = 1 - inn(clamp((k - 0.55) / 0.45));
      const px = x + vx * out(k) * life;
      const py = y + vy * out(k) * life;
      blob(
        lobes.map((l) => [
          px + Math.cos(l.a + t * 0.9 * l.sp) * l.d * (0.5 + out(k) * 0.9),
          py + Math.sin(l.a + t * 0.9 * l.sp) * l.d * (0.5 + out(k) * 0.9) - out(k) * 5 * l.sp,
          l.r * grow * die * (1 + Math.sin(t * 9 + l.ph) * 0.05),
        ]),
        1.5,
        true,
        { lx: 0.5, arcs: size > 6.5, deep: 1.5 },
      );
    });
  }

  function burst(x, y, { r = 44, spikes = 13, life = 0.34 } = {}) {
    const j = Array.from({ length: spikes * 2 }, (_, i) => (i % 2 ? rnd(0.34, 0.5) : rnd(0.75, 1.15)));
    const rot = rnd(TAU);
    const pins = Array.from({ length: 8 }, (_, i) => ({
      a: (i / 8) * TAU + rnd(0.5),
      l: rnd(1.25, 1.75),
      w: rnd(0.03, 0.055),
    }));
    const star = (R, turn, inner = 1) => {
      const p = new Path2D();
      j.forEach((m, i) => {
        const a = rot + turn + (i / j.length) * TAU;
        const rr = R * (i % 2 ? m * inner : m);
        p[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      });
      p.closePath();
      return p;
    };
    add(life, (k, _t, _dt, P) => {
      const R = r * out(clamp(k / 0.3));
      const hollow = 1 + inn(clamp((k - 0.35) / 0.65)) * 1.3;
      const r0 = R * 0.6 * Math.min(1.9, hollow);
      g.save();
      g.fillStyle = P.accent;
      g.beginPath();
      for (const n of pins) {
        const l = R * n.l;
        if (l <= r0) continue;
        g.moveTo(x + Math.cos(n.a - n.w) * r0, y + Math.sin(n.a - n.w) * r0);
        g.lineTo(x + Math.cos(n.a) * l, y + Math.sin(n.a) * l);
        g.lineTo(x + Math.cos(n.a + n.w) * r0, y + Math.sin(n.a + n.w) * r0);
      }
      g.fill();
      g.restore();

      const big = star(R * 1.16, 0.19, hollow);
      g.save();
      g.fillStyle = P.shade;
      g.fill(big);
      g.strokeStyle = P.line;
      g.lineWidth = 1.2;
      g.stroke(big);
      g.restore();
      shape(star(R * 0.84, 0, hollow), 1.4, 3);
    });
  }

  function shards(x, y, { n = 7, speed = 190, size = 5, life = 0.75, dir = -Math.PI / 2, arc = Math.PI, grav = 420 } = {}) {
    for (let i = 0; i < n; i++) {
      const a = dir + rnd(-arc, arc) / 2;
      const v = speed * rnd(0.5, 1.15);
      const s = size * rnd(0.6, 1.4);
      const spin = rnd(-7, 7);
      const pts = [
        [-1.4, 0.1],
        [-0.6, -0.7],
        [1.2, -0.45],
        [1.5, 0.15],
        [0.4, 0.75],
      ].map(([px, py]) => [px * rnd(0.8, 1.2), py * rnd(0.8, 1.2)]);
      add(life * rnd(0.7, 1), (k, t, _dt, P) => {
        const px = x + Math.cos(a) * v * t;
        const py = y + Math.sin(a) * v * t + grav * t * t;
        const sc = s * (1 - inn(clamp((k - 0.6) / 0.4)));
        if (sc <= 0.2) return;
        g.translate(px, py);
        g.rotate(spin * t + a);
        const p = new Path2D();
        pts.forEach(([u, w], q) => p[q ? 'lineTo' : 'moveTo'](u * sc, w * sc));
        p.closePath();
        shape(p, 1.1, sc * 0.45, P.fill);
        if (sc > 2.5) {
          g.strokeStyle = P.line;
          g.lineWidth = 0.9;
          g.beginPath();
          g.moveTo(pts[1][0] * sc, pts[1][1] * sc);
          g.lineTo(pts[4][0] * sc, pts[4][1] * sc);
          g.stroke();
        }
      });
    }
  }

  function slash(x, y, { len = 110, ang = -0.5, life = 0.42, thick = 15, col } = {}) {
    const R = len * 0.9;
    const cx = x - Math.cos(ang - Math.PI / 2) * R * 0.86;
    const cy = y - Math.sin(ang - Math.PI / 2) * R * 0.86;
    const a0 = ang - Math.PI / 2 - 0.62;
    const sweep = 1.24;
    add(life, (k, _t, _dt, P) => {
      const c = col || P.accent;
      const head = out(clamp(k / 0.42));
      const tail = inn(clamp((k - 0.22) / 0.78));
      if (head - tail < 0.01) return;
      const cres = (T) => {
        const p = new Path2D();
        const N = 26;
        for (let i = 0; i <= N; i++) {
          const u = lerp(tail, head, i / N);
          const a = a0 + sweep * u;
          p[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * R, cy + Math.sin(a) * R);
        }
        for (let i = N; i >= 0; i--) {
          const q = i / N;
          const u = lerp(tail, head, q);
          const a = a0 + sweep * u;
          const rr = R - T * Math.sin(q * Math.PI) ** 0.7;
          p.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
        }
        p.closePath();
        return p;
      };
      g.save();
      g.fillStyle = c;
      g.fill(cres(thick));
      g.restore();
      g.fillStyle = P.fill;
      g.fill(cres(thick * 0.42));
      g.strokeStyle = P.line;
      g.lineWidth = 1.3;
      g.stroke(cres(thick));
    });
  }

  function lines(x, y, { n = 7, dir = Math.PI, len = 46, spread = 26, life = 0.3 } = {}) {
    for (let i = 0; i < n; i++) {
      const o = rnd(-spread, spread);
      const l = len * rnd(0.5, 1.3);
      const d = rnd(0, 0.25);
      const w = rnd(1, 2.6);
      add(life, (k, _t, _dt, P) => {
        const kk = clamp((k - d) / (1 - d));
        const a = out(kk);
        const b = inn(kk);
        const px = x - Math.sin(dir) * o;
        const py = y + Math.cos(dir) * o;
        g.strokeStyle = P.line;
        g.lineWidth = w * (1 - b);
        g.beginPath();
        g.moveTo(px + Math.cos(dir) * l * b * 1.4, py + Math.sin(dir) * l * b * 1.4);
        g.lineTo(px + Math.cos(dir) * l * (0.2 + a * 1.2), py + Math.sin(dir) * l * (0.2 + a * 1.2));
        if (kk > 0) g.stroke();
      });
    }
  }

  function ticks(x, y, { n = 3, r = 16, len = 9, dir = -0.9, life = 0.4, fan = 0.42 } = {}) {
    add(life, (k, _t, _dt, P) => {
      const a = out(clamp(k / 0.5));
      const b = inn(clamp((k - 0.4) / 0.6));
      g.save();
      g.fillStyle = P.accent;
      g.beginPath();
      for (let i = 0; i < n; i++) {
        const an = dir + (i - (n - 1) / 2) * fan;
        const r0 = r + len * b * 1.25;
        const r1 = r + len * a * 1.25;
        const hw = 0.07 + 2.2 / (r1 + 8);
        if (r1 - r0 < 0.6) continue;
        g.moveTo(x + Math.cos(an) * r0, y + Math.sin(an) * r0);
        g.lineTo(x + Math.cos(an - hw) * r1, y + Math.sin(an - hw) * r1);
        g.lineTo(x + Math.cos(an + hw) * r1, y + Math.sin(an + hw) * r1);
        g.closePath();
      }
      g.fill();
      g.restore();
    });
  }

  function wob(x, y, { dir = 1, r = 16, life = 0.45 } = {}) {
    add(life, (k, _t, _dt, P) => {
      g.strokeStyle = P.line;
      g.lineWidth = 2.2 * (1 - k);
      if (g.lineWidth < 0.2) return;
      g.beginPath();
      for (const d of [0, 7]) {
        const rr = r + d + out(k) * 8;
        const c = dir > 0 ? 0 : Math.PI;
        g.moveTo(x - dir * r + Math.cos(c - 0.45) * rr, y + Math.sin(c - 0.45) * rr);
        g.arc(x - dir * r, y, rr, c - 0.45, c + 0.45);
      }
      g.stroke();
    });
  }

  function kira(x, y, { r = 9, life = 0.6, col } = {}) {
    add(life, (k, t, _dt, P) => {
      const s = r * Math.sin(k * Math.PI) ** 0.6;
      const q = s * 0.16;
      if (s <= 0.2) return;
      const p = new Path2D();
      g.translate(x, y);
      g.rotate(Math.sin(t * 3) * 0.2);
      p.moveTo(0, -s);
      p.quadraticCurveTo(q, -q, s * 0.7, 0);
      p.quadraticCurveTo(q, q, 0, s);
      p.quadraticCurveTo(-q, q, -s * 0.7, 0);
      p.quadraticCurveTo(-q, -q, 0, -s);
      g.save();
      g.fillStyle = col || P.fill;
      g.fill(p);
      g.restore();
      g.strokeStyle = P.accent;
      g.lineWidth = 2;
      g.stroke(p);
    });
  }

  // Aiko motif 1: 5-pointed cel-shaded gold star charm popping out from the action
  function aikoStar(x, y, { count = 2, speed = 150, size = 7.5, life = 0.65 } = {}) {
    for (let i = 0; i < count; i++) {
      const ang = -Math.PI / 2 + rnd(-0.85, 0.85);
      const spd = speed * rnd(0.75, 1.15);
      const sz = size * rnd(0.85, 1.2);
      const spin = rnd(-4, 4);
      add(life * rnd(0.88, 1.12), (k, t, _dt, P) => {
        const px = x + Math.cos(ang) * spd * t * (1 - 0.35 * k);
        const py = y + Math.sin(ang) * spd * t + 190 * t * t;
        const sc = back(clamp(t / 0.14)) * (1 - inn(clamp((k - 0.68) / 0.32)));
        if (sc <= 0.05) return;
        const R = sz * sc;
        const rInner = R * 0.46;
        const p = new Path2D();
        for (let pt = 0; pt < 10; pt++) {
          const a = -Math.PI / 2 + (pt * Math.PI) / 5;
          const rr = pt % 2 === 0 ? R : rInner;
          p[pt ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr);
        }
        p.closePath();
        g.translate(px, py);
        g.rotate(spin * t);
        shape(p, 1.25, R * 0.25, P.gold, '#e59f28');
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.arc(-R * 0.18, -R * 0.22, Math.max(1, R * 0.18), 0, TAU);
        g.fill();
      });
    }
  }

  // Aiko motif 2: cel-shaded quill feather floating upward
  function aikoFeather(x, y, { count = 1, vx = 18, vy = -42, size = 13, life = 0.78 } = {}) {
    for (let i = 0; i < count; i++) {
      const dir = i % 2 === 0 ? 1 : -1;
      const vx0 = (vx + rnd(-10, 14)) * dir;
      const vy0 = vy * rnd(0.85, 1.15);
      const ph = rnd(TAU);
      const sz = size * rnd(0.9, 1.15);
      add(life * rnd(0.9, 1.12), (k, t, _dt, P) => {
        const px = x + vx0 * out(k) * life + Math.sin(t * 6 + ph) * 6;
        const py = y + vy0 * out(k) * life;
        const sc = back(clamp(t / 0.16)) * (1 - inn(clamp((k - 0.66) / 0.34)));
        if (sc <= 0.05) return;
        const L = sz * sc;
        const W = L * 0.42;
        const p = new Path2D();
        p.moveTo(-L * 0.65, L * 0.22);
        p.quadraticCurveTo(-L * 0.1, -W * 0.95, L * 0.62, -L * 0.18);
        p.quadraticCurveTo(L * 0.36, W * 0.32, L * 0.15, W * 0.22);
        p.lineTo(L * 0.26, W * 0.5);
        p.quadraticCurveTo(-L * 0.18, W * 0.78, -L * 0.65, L * 0.22);
        p.closePath();

        g.translate(px, py);
        g.rotate(-0.4 * dir + Math.sin(t * 5 + ph) * 0.22);
        shape(p, 1.15, L * 0.12, '#ffffff', P.sky);
        g.strokeStyle = P.line;
        g.lineWidth = 1.05;
        g.beginPath();
        g.moveTo(-L * 0.78, L * 0.32);
        g.quadraticCurveTo(-L * 0.05, 0, L * 0.56, -L * 0.15);
        g.stroke();
      });
    }
  }

  const at = (el, fx = 0.5, fy = 0.5) => {
    const b = el?.getBoundingClientRect?.() || { left: 0, top: 0, width: 0, height: 0 };
    return {
      x: (b.left || 0) + (window.scrollX || 0) + (b.width || 0) * fx,
      y: (b.top || 0) + (window.scrollY || 0) + (b.height || 0) * fy,
      w: b.width || 0,
      h: b.height || 0,
    };
  };

  function visualAnchor(el) {
    if (!el) return el;
    const r = el.getBoundingClientRect?.();
    if (r && r.width >= 2 && r.height >= 2) return el;
    return (
      el.closest?.('.switch, .r19-master, label')?.querySelector?.('i') ||
      el.closest?.('label') ||
      el
    );
  }

  function isExcluded(target) {
    return Boolean(target?.closest?.(EXCLUDED_SELECTOR));
  }

  function activateSpring(entry) {
    if (!entry.active) {
      entry.active = true;
      frames.add(entry.step);
      start();
    }
  }

  function ensureSpring(el, opts = {}) {
    let entry = springs.get(el);
    if (entry) return entry;
    const { k = 520, d = 15, wide = 0.16 } = opts;
    const s = new Spring(1, k, d);
    const pop = new Spring(1, 300, 12);
    const tilt = new Spring(0, 260, 10);
    entry = {
      el,
      s,
      pop,
      tilt,
      active: false,
      step(dt) {
        const y = s.step(dt);
        const p = pop.step(dt);
        const r = tilt.step(dt);
        const still =
          Math.abs(y - 1) < 0.001 &&
          Math.abs(s.v) < 0.01 &&
          Math.abs(p - 1) < 0.001 &&
          Math.abs(pop.v) < 0.01 &&
          Math.abs(r) < 0.02 &&
          Math.abs(tilt.v) < 0.05;
        if (still) {
          if (el.style) el.style.transform = '';
          frames.delete(entry.step);
          entry.active = false;
        } else if (el.style) {
          el.style.transform = `rotate(${r.toFixed(2)}deg) scale(${((1 + (1 - y) * wide) * p).toFixed(4)}, ${(y * p).toFixed(4)})`;
        }
      },
    };
    const release = () => {
      s.to = 1;
      activateSpring(entry);
    };
    el.addEventListener?.('pointerup', release);
    el.addEventListener?.('pointerleave', release);
    el.addEventListener?.('pointercancel', release);
    el.addEventListener?.('blur', release);
    springs.set(el, entry);
    trackedEls.add(el);
    return entry;
  }

  function syncState() {
    paletteKey = '';
    getPalette();
    for (const el of trackedEls) {
      if ('isConnected' in el && !el.isConnected) {
        const entry = springs.get(el);
        if (entry?.active) {
          frames.delete(entry.step);
          entry.active = false;
        }
        trackedEls.delete(el);
      }
    }
    if (!isEnabled()) {
      front.live = [];
      front.dirty = false;
      timers.length = 0;
      for (const f of [...frames]) frames.delete(f);
      if (front.g && front.c) {
        front.g.setTransform(1, 0, 0, 1, 0, 0);
        front.g.clearRect(0, 0, front.c.width, front.c.height);
      }
      if (typeof document !== 'undefined') {
        document.querySelectorAll?.('.sakuga-impact-frame')?.forEach?.((el) => {
          el.classList?.remove?.('sakuga-impact-frame');
        });
      }
      for (const el of trackedEls) {
        const entry = springs.get(el);
        if (entry) {
          entry.active = false;
          entry.s.x = entry.s.to = 1;
          entry.s.v = 0;
          entry.pop.x = entry.pop.to = 1;
          entry.pop.v = 0;
          entry.tilt.x = entry.tilt.to = 0;
          entry.tilt.v = 0;
        }
        if (el?.style) el.style.transform = '';
      }
      running = false;
    }
  }

  function celebrateToast(el, message) {
    if (!isEnabled() || !el || typeof requestAnimationFrame !== 'function') return;
    const text = String(message || '').trim();
    const isCompletion = COMPLETION_TOAST_RE.test(text);
    const run = () => {
      if (!isEnabled()) return;
      const c = at(el);
      if (c.w < 4 || c.h < 4) return;
      puff(c.x - c.w * 0.34, c.y + c.h * 0.35, { n: 4, size: 7, vx: -18, vy: -10, life: 0.5 });
      puff(c.x + c.w * 0.34, c.y + c.h * 0.35, { n: 4, size: 7, vx: 18, vy: -10, life: 0.5 });
      wob(c.x - c.w * 0.48, c.y, { dir: -1, r: 10, life: 0.34 });
      wob(c.x + c.w * 0.48, c.y, { dir: 1, r: 10, life: 0.34 });
      if (isCompletion) {
        aikoStar(c.x, c.y - c.h * 0.45, { count: 2, size: 7 });
        aikoFeather(c.x + c.w * 0.2, c.y - c.h * 0.4, { count: 1, size: 12 });
        kira(c.x - c.w * 0.32, c.y - c.h * 0.45, { r: 7.5, life: 0.5 });
      }
    };
    requestAnimationFrame(run);
  }

  function handlePointerDown(event) {
    if (!isEnabled()) return;
    if (typeof event.button === 'number' && event.button > 0) return;
    const target = event.target;
    if (isExcluded(target)) return;
    const btn = target?.closest?.(BUTTON_SELECTOR);
    if (!btn || btn.disabled) return;
    const primary = Boolean(btn.classList?.contains?.('primary'));
    lastPointerDown = { btn, at: Date.now() };
    const entry = ensureSpring(btn, primary ? { low: 0.85, wide: 0.24 } : { low: 0.91, wide: 0.16 });
    entry.s.to = primary ? 0.85 : 0.91;
    activateSpring(entry);
    if (primary) {
      const c = at(btn);
      if (c.w >= 4 && c.h >= 4) {
        ticks(c.x, c.y - c.h / 2 - 4, { dir: -Math.PI / 2, n: 3, r: 4, len: 11, life: 0.28 });
      }
    }
  }

  function handleClick(event) {
    if (!isEnabled()) return;
    const target = event.target;
    if (isExcluded(target)) return;
    const btn = target?.closest?.(BUTTON_SELECTOR);
    if (!btn || btn.disabled) return;
    const primary = Boolean(btn.classList?.contains?.('primary'));
    const entry = ensureSpring(btn, primary ? { low: 0.85, wide: 0.24 } : { low: 0.91, wide: 0.16 });
    entry.s.to = 1;

    const c = at(btn);
    if (primary) {
      const fromPointer = lastPointerDown && lastPointerDown.btn === btn && Date.now() - lastPointerDown.at < 1200;
      lastPointerDown = null;
      if (!fromPointer) entry.s.x = Math.min(entry.s.x, 0.88);
      entry.pop.v = 2.8;
      entry.tilt.v = (Math.random() < 0.5 ? -1 : 1) * 28;
      activateSpring(entry);

      btn.classList?.add?.('sakuga-impact-frame');
      later(45, () => btn.classList?.remove?.('sakuga-impact-frame'));

      if (c.w >= 4 && c.h >= 4) {
        burst(c.x, c.y, { r: Math.min(34, Math.max(24, c.w * 0.28)), spikes: 11, life: 0.3 });
        puff(c.x - c.w * 0.36, c.y + c.h * 0.32, { n: 4, size: 8, vx: -22, vy: -14, life: 0.58 });
        puff(c.x + c.w * 0.36, c.y + c.h * 0.32, { n: 4, size: 8, vx: 22, vy: -14, life: 0.58 });
        shards(c.x, c.y, { n: 4, size: 4, speed: 155, life: 0.6 });
        aikoStar(c.x, c.y - c.h * 0.3, { count: 2 });
        if (btn.matches?.(MILESTONE_SELECTOR)) {
          aikoFeather(c.x + rnd(-10, 10), c.y - c.h * 0.4, { count: 2 });
          kira(c.x + c.w * 0.32, c.y - c.h * 0.45, { r: 8 });
        }
      }
    } else {
      entry.s.x = Math.min(entry.s.x, 0.92);
      entry.s.v += 2.2;
      activateSpring(entry);
      const corner = at(btn, 1, 0);
      if (corner.w >= 4 && corner.h >= 4) {
        ticks(corner.x - 6, corner.y - 2, { dir: -1.05, n: 3, r: 4, len: 11, fan: 0.36, life: 0.34 });
        if (btn.matches?.(TAB_NAV_SELECTOR)) {
          kira(corner.x - 10, corner.y, { r: 6.5, life: 0.38 });
        }
      }
    }
  }

  function handleChange(event) {
    if (!isEnabled()) return;
    const input = event.target;
    if (!input || isExcluded(input)) return;
    const isCheckOrRadio =
      input.type === 'checkbox' ||
      input.type === 'radio' ||
      Boolean(input.matches?.('input[type="checkbox"], input[type="radio"]'));
    if (!isCheckOrRadio) return;

    const anchor = visualAnchor(input);
    const c = at(anchor);
    if (c.w < 2 || c.h < 2) return;
    if (input.checked) {
      slash(c.x, c.y, { len: 46, thick: 9, life: 0.36 });
      shards(c.x, c.y, { n: 3, size: 3.6, speed: 130, life: 0.5 });
      aikoStar(c.x, c.y - 6, { count: 1, size: 6.5 });
    } else {
      puff(c.x, c.y, { n: 4, size: 6.5, vy: -12, life: 0.45 });
      ticks(c.x, c.y, { n: 3, r: 6, len: 8, life: 0.3 });
    }
  }

  function bind() {
    if (bound) return;
    bound = true;

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
      calm = Boolean(reduce?.matches);
      reduce?.addEventListener?.('change', (e) => {
        calm = Boolean(e?.matches);
        if (calm) syncState();
      });
    }

    if (typeof window !== 'undefined') {
      window.addEventListener?.('resize', size);
      window.SakugaFX = {
        version: 1,
        isEnabled,
        syncState,
        celebrateToast,
        burst,
        puff,
        shards,
        slash,
        ticks,
        kira,
        aikoStar,
        aikoFeather,
        _debugState: () => ({
          liveCount: front.live.length,
          timerCount: timers.length,
          frameCount: frames.size,
          running,
          hasCanvas: Boolean(front.c),
        }),
      };
    }

    if (typeof document !== 'undefined') {
      document.addEventListener?.('pointerdown', handlePointerDown);
      document.addEventListener?.('click', handleClick);
      document.addEventListener?.('change', handleChange);
    }
  }

  return {
    bind,
    isEnabled,
    syncState,
    celebrateToast,
    burst,
    puff,
    shards,
    slash,
    ticks,
    kira,
    aikoStar,
    aikoFeather,
  };
}
