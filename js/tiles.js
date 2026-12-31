// العرض السلس: الصفحات مقسومة إلى مربعات محفوظة. التحريك يزيح المربعات فقط بدون إعادة رسم، والمربع الجديد ينرسم على دفعات قصيرة بين الإطارات.
export class Tiles {
  constructor(host, paint, extent) { Object.assign(this, { host, paint, extent, pool: [], cur: null, old: null, v: { s: 1, x: 0, y: 0 }, vw: 1, vh: 1, dpr: 2, dir: 1, raf: 0, fresh: true }); }
  size(vw, vh, dpr) {
    const T = dpr > 2.2 ? 384 : 512; this.vw = vw; this.vh = vh;
    if (dpr !== this.dpr || T !== this.T) { this.clear(); this.dpr = dpr; this.T = T; this.px = Math.round(T * dpr); this.k = this.px / T; for (const c of this.pool) c.width = 0; this.pool = []; }
  }
  clear() { for (const l of [this.cur, this.old]) if (l) this.drop(l); this.cur = this.old = null; }
  free() { this.clear(); for (const c of this.pool) c.width = 0; this.pool = []; }
  drop(l) { for (const t of l.t.values()) this.give(t); l.el.remove(); }
  give(t) { t.c.remove(); if (this.pool.length < 16) this.pool.push(t.c); else t.c.width = 0; }
  layer(s) { const el = document.createElement('div'); el.className = 'ly'; this.host.append(el); const l = { s, el, t: new Map(), ox: 0, oy: 0 }; this.base(l); return l; }
  base(l) { const T = this.T, r = this.v.s / l.s; l.ox = Math.round(-this.v.x / r / T) * T; l.oy = Math.round(-this.v.y / r / T) * T; for (const t of l.t.values()) this.pos(l, t); }
  pos(l, t) { t.c.style.left = t.x * this.T - l.ox + 'px'; t.c.style.top = t.y * this.T - l.oy + 'px'; }
  // يُستدعى مع كل حركة
  move(v) {
    if (v.y !== this.v.y) this.dir = v.y < this.v.y ? 1 : -1; this.v = { ...v }; this.t = performance.now(); if (!this.cur) this.cur = this.layer(v.s);
    const r = v.s / this.cur.s; if (r < .5 || r > 4) this.rest(v); else this.put(); this.wake();
  }
  put() {
    const { v, dpr } = this;
    for (const l of [this.old, this.cur]) if (l) {
      const r = v.s / l.s; let x = v.x + l.ox * r, y = v.y + l.oy * r; if (Math.abs(x) > 2e4 || Math.abs(y) > 2e4) { this.base(l); x = v.x + l.ox * r; y = v.y + l.oy * r; }
      if (Math.abs(r - 1) < 1e-6) { x = Math.round(x * dpr) / dpr; y = Math.round(y * dpr) / dpr; l.el.style.transform = `translate3d(${x}px,${y}px,0)`; } else l.el.style.transform = `translate3d(${x}px,${y}px,0) scale(${r})`;
    }
  }
  // وقفت الحركة: لو تغيّر التكبير نجهّز مربعات حادة فوق القديمة، والقديمة تبقى إلى أن تكتمل
  rest(v) {
    this.v = { ...v };
    if (!this.cur) this.cur = this.layer(v.s);
    else if (Math.abs(this.cur.s / v.s - 1) > 1e-6) { if (this.full(this.cur, true) || !this.old) { if (this.old) this.drop(this.old); this.old = this.cur; } else this.drop(this.cur); this.cur = this.layer(v.s); }
    this.put(); this.wake();
  }
  span(l, up, down) {                             // المربعات المطلوبة
    const { v, vw, vh, T } = this, [a, b, c, d] = this.extent(), k = l.s / T, f = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
    const X0 = Math.floor(a * k), X1 = Math.floor(c * k), Y0 = Math.floor(b * k), Y1 = Math.floor(d * k);
    return [f(Math.floor(-v.x / v.s * k), X0, X1), f(Math.floor((-v.y - up) / v.s * k), Y0, Y1), f(Math.floor((vw - v.x) / v.s * k), X0, X1), f(Math.floor((vh - v.y + down) / v.s * k), Y0, Y1)];
  }
  full(l) { const [a, b, c, d] = this.span(l, 0, 0); for (let y = b; y <= d; y++) for (let x = a; x <= c; x++) { const t = l.t.get(x + ',' + y); if (!t || !t.ok) return false; } return true; }
  wake() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.pump(); }); }
  pump() {
    const l = this.cur; if (!l) return; const t0 = performance.now(), still = Math.abs(this.v.s / l.s - 1) < 1e-6, ahead = still && !this.busy ? this.vh * .7 : 0, back = still && !this.busy ? this.vh * .35 : 0;      // busy: القلم على الشاشة، نأجل كل شي ما ينشاف
    if (this.old && t0 - (this.t || 0) < 90 && this.full(this.old)) return this.wake();      // الأصابع تتحرك والصورة القديمة تغطي الشاشة، فالرسم الحاد ينتظر
    const [a, b, c, d] = this.span(l, this.dir < 0 ? ahead : back, this.dir > 0 ? ahead : back), [, vb, , vd] = this.span(l, 0, 0), todo = [], mid = (b + d) / 2;
    for (let y = b; y <= d; y++) for (let x = a; x <= c; x++) { const t = l.t.get(x + ',' + y); if (!t || t.d) { const inn = y >= vb && y <= vd; todo.push([inn ? (t?.ok ? 1 : 0) : 2 + Math.abs(y - mid), x, y, t]); } }
    todo.sort((p, q) => p[0] - q[0]); let n = 0; const most = todo.length && todo[0][0] < 1 ? 3 : this.busy || performance.now() - (this.t || 0) < 90 ? 1 : 2;      // وقت الحركة مربع واحد في كل إطار
    const cap = (c - a + 1) * (d - b + 1) + 8; if (l.t.size > cap) for (const [k, t] of l.t) if (t.y < b || t.y > d || t.x < a || t.x > c) { l.t.delete(k); this.give(t); if (l.t.size <= cap) break; }
    for (const [, x, y, t] of todo) { if (n >= most || (n && performance.now() - t0 > 6)) break; this.fill(l, t || this.make(l, x, y)); n++; }
    if (n < todo.length) this.wake(); else if (this.old) { this.drop(this.old); this.old = null; }
    if (this.old && todo.every(q => q[0] >= 1) && this.full(l)) { this.drop(this.old); this.old = null; }
  }
  make(l, x, y) {
    const c = this.pool.pop() || document.createElement('canvas'), n = this.px + Math.ceil(this.dpr); if (c.width !== n) { c.width = c.height = n; c.style.width = c.style.height = n / this.k + 'px'; }
    const t = { c, g: c.getContext('2d'), x, y, ok: false, d: true }; l.t.set(x + ',' + y, t); this.pos(l, t); return t;
  }
  world(l, t) { const { T } = this, w = t.c.width / this.k; return [t.x * T / l.s, t.y * T / l.s, (t.x * T + w) / l.s, (t.y * T + w) / l.s]; }
  tf(l, t) { t.g.setTransform(l.s * this.k, 0, 0, l.s * this.k, -t.x * this.px, -t.y * this.px); }
  fill(l, t, rect) {
    const { g } = t, W = this.world(l, t), n = t.c.width, z = l.s * this.k; let a = 0, b = 0, c = n, d = n; if (!rect && Array.isArray(t.d)) rect = t.d;
    if (rect) { a = Math.max(0, Math.floor((rect[0] - W[0]) * z) - 2); b = Math.max(0, Math.floor((rect[1] - W[1]) * z) - 2); c = Math.min(n, Math.ceil((rect[2] - W[0]) * z) + 2); d = Math.min(n, Math.ceil((rect[3] - W[1]) * z) + 2); }
    if (c > a && d > b) {
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.beginPath(); g.rect(a, b, c - a, d - b); g.clip(); g.clearRect(a, b, c - a, d - b); this.tf(l, t);
      this.paint(g, [W[0] + a / z, W[1] + b / z, W[0] + c / z, W[1] + d / z]); g.restore();
    }
    if (!t.c.parentNode) l.el.append(t.c); t.ok = true; t.d = null;
  }
  hit(rect) { const l = this.cur, o = []; if (l) for (const t of l.t.values()) { const w = this.world(l, t); if (!rect || (w[0] < rect[2] && w[2] > rect[0] && w[1] < rect[3] && w[3] > rect[1])) o.push(t); } return o; }
  // تغيّر شي داخل مستطيل. now يعني الآن وليس على دفعات.
  dirty(rect, now) {
    const l = this.cur; if (!l) return;
    if (!rect) { const e = this.extent(); for (const [k, t] of l.t) { const w = this.world(l, t); if (w[0] >= e[2] || w[2] <= e[0] || w[1] >= e[3] || w[3] <= e[1]) { l.t.delete(k); this.give(t); } } }
    const [a, b, c, d] = now ? this.span(l, 0, 0) : [1, 1, 0, 0];
    for (const t of this.hit(rect)) if (now && !t.d && t.x >= a && t.x <= c && t.y >= b && t.y <= d) this.fill(l, t, rect);
      else t.d = !rect || t.d === true ? true : Array.isArray(t.d) ? [Math.min(t.d[0], rect[0]), Math.min(t.d[1], rect[1]), Math.max(t.d[2], rect[2]), Math.max(t.d[3], rect[3])] : [...rect];
    this.wake();
  }
  // رسم عنصر جديد فوق الموجود
  stamp(rect, f) { const l = this.cur; if (l) for (const t of this.hit(rect)) if (!t.d) { t.g.save(); this.tf(l, t); f(t.g); t.g.restore(); } }
}
