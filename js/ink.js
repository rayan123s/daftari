// محرّك الحبر: ترميز النقاط، رسم الأقلام، الورق، الأشكال، والممحاة.
import { uid } from './util.js';
export const FONT = '"Readex Pro",system-ui,sans-serif';
export const INK = '#1f1a3d';
const Q = 20;                                   // دقة 1/20 من النقطة

export function encode(pts) {
  const out = []; let px = 0, py = 0;
  const v = n => { n = n < 0 ? -n * 2 - 1 : n * 2; while (n > 127) { out.push(n & 127 | 128); n = Math.floor(n / 128); } out.push(n); };
  for (let i = 0; i < pts.length; i += 3) {
    const x = Math.round(pts[i] * Q), y = Math.round(pts[i + 1] * Q);
    v(x - px); v(y - py); out.push(Math.round(Math.min(1, Math.max(0, pts[i + 2])) * 255)); px = x; py = y;
  }
  let s = ''; for (let i = 0; i < out.length; i += 8192) s += String.fromCharCode(...out.slice(i, i + 8192));
  return btoa(s);
}
export function decode(d) {
  const s = atob(d), out = []; let i = 0, x = 0, y = 0;
  const v = () => { let n = 0, m = 1, b; do { b = s.charCodeAt(i++); n += (b & 127) * m; m *= 128; } while (b & 128); return n & 1 ? -(n + 1) / 2 : n / 2; };
  while (i < s.length) { x += v(); y += v(); out.push(x / Q, y / Q, s.charCodeAt(i++) / 255); }
  return out;
}

const cache = new WeakMap();
const C = o => { let c = cache.get(o); if (!c) cache.set(o, c = {}); return c; };
export const points = o => { const c = C(o); return c.pts ||= decode(o.d); };
export function mkStroke(k, c, w, pts, extra) { const o = { i: uid(), k, c, w, d: encode(pts), ...extra }; C(o).pts = decode(o.d); return o; }

// شكل كل قلم: كم يتأثر العرض بالضغط، والعرض الأساسي، وهل الأطراف مدببة
const OPT = { f: { thin: .1, f: .85 }, b: { thin: .12, f: .8 }, r: { thin: .85, f: 1.9, tip: 1 }, p: { thin: .35, f: .95 }, h: { thin: 0, f: 1 } };
// Safari القديم يقرّب مكان القلم لأقرب بكسل، فيطلع الخط من بعيد مثل الدرج. هنا نرجّع أنعم مسار يمر قرب النقاط.
// px: حجم البكسل بوحدة الصفحة. النعومة قوية بالأجزاء الهادية، وتخف لحالها وين ما ابتعد المسار عن القلم، فالحروف الصغيرة والزوايا تبقى.
// يشتغل والقلم نازل: الجزء القديم من الخط يثبت، وآخره فقط ينحسب من جديد، فالخط الطويل بنفس سرعة القصير.
export class Calm {
  constructor(px, look = 100) { Object.assign(this, { px, look, X: [], Y: [], P: [], W: [], f: 0, zx: [], zy: [], head: [], c: 0, l: 0, at: 0, last: null, next: null }); }
  add(x, y, p) { if (!this.last) { this.last = [x, y, p]; this.push(x, y, p, 30); return; } if (this.next) this.walk(); this.next = [x, y, p]; while (this.X.length - this.f > 200) this.settle(); }
  fix(x, y) { if (this.next) { this.next[0] = x; this.next[1] = y; } }
  push(x, y, p, w) { this.X.push(x); this.Y.push(y); this.P.push(p); this.W.push(w); }
  walk() {                                              // نقاط بمسافات متساوية، والنقطة الحقيقية وزنها كامل
    const { px } = this, [a, b, q] = this.last, [c, d, e] = this.next, dx = c - a, dy = d - b, l = Math.hypot(dx, dy); let t = px - this.at;
    for (; t <= l; t += px) { const u = t / l; this.push(a + dx * u, b + dy * u, q + (e - q) * u, Math.min(t, l - t) < px * .75 ? 1 : .03); } this.at = l - (t - px); this.last = this.next;
  }
  // الجزء الثابت يدخل بوزن عالي حتى يكمل الباقي منه بنفس الاتجاه
  window(to) { const { f } = this, s = Math.max(0, f - 8), X = this.X.slice(s, to), Y = this.Y.slice(s, to), W = this.W.slice(s, to); for (let i = s; i < f; i++) { X[i - s] = this.zx[i]; Y[i - s] = this.zy[i]; W[i - s] = 30; } return [s, ...relax(X, Y, W, this.px, f - s)]; }
  settle() { const to = Math.min(this.X.length, this.f + 200), [s, x, y] = this.window(to), e = this.f + 100; for (let i = this.f; i < e; i++) { this.zx[i] = x[i - s]; this.zy[i] = y[i - s]; } this.thin(this.zx, this.zy, 0, Math.max(1, this.f - 1), e - 1, this, this.head); this.f = e; }
  // نحفظ النقاط اللي لها لزوم فقط
  thin(x, y, s, i, e, st, o) {
    const { px } = this; if (!o.length && i === 1 && st === this) o.push(this.X[0], this.Y[0], this.P[0]);
    for (; i < e; i++) { const j = i - s, a = x[j] - x[j - 1], b = y[j] - y[j - 1]; st.l += Math.hypot(a, b); st.c += Math.abs(turn(a, b, x[j + 1] - x[j], y[j + 1] - y[j])); if (st.l >= px * 4 || (st.c > .12 && st.l > px * .8)) { o.push(x[j], y[j], this.P[i]); st.l = st.c = 0; } }
  }
  // آخر الخط بعد الجزء الثابت. more: نقاط متوقعة قدّام القلم، تعطي الانحناء اتجاهه الصحيح من أول مرة.
  // وكل اللي وراء القلم بـ look بكسل يثبت هنا وما يتحرك بعدها، مثل الحبر على الورق.
  tail(more = []) {
    const keep = [this.X.length, this.at, this.last], o = []; if (this.next) this.walk(); const N0 = this.X.length, n = this.last;
    this.push(...n, more.length ? 3 : 30); for (const [x, y] of more) { this.next = [x, y, n[2]]; this.walk(); } for (let i = N0 + 1; i < this.X.length; i++) this.W[i] = .05;
    const N = this.X.length, e = this.look < 100 ? Math.min(keep[0], N0 - this.look) : 0; let st = { l: this.l, c: this.c };
    if (N > 1) {
      const [s, x, y] = this.window(N);
      if (e > this.f) { for (let i = this.f; i < e; i++) { this.zx[i] = x[i - s]; this.zy[i] = y[i - s]; } this.thin(x, y, s, Math.max(1, this.f - 1), e - 1, this, this.head); this.f = e; st = { l: this.l, c: this.c }; }
      if (!this.f) o.push(x[0], y[0], this.P[0]); this.thin(x, y, s, Math.max(1, this.f - 1), N - 1, st, o); o.push(x[N - 1 - s], y[N - 1 - s], this.P[N - 1]);
    } else o.push(this.X[0], this.Y[0], this.P[0]);
    for (const k of 'XYPW') this[k].length = keep[0]; this.at = keep[1]; this.last = keep[2]; this.next = keep[3] || (n !== keep[2] ? n : null); return o;
  }
  all(more) { const t = this.tail(more); return this.head.concat(t); }
}
export function calm(pts, px) { const c = new Calm(px); for (let i = 0; i < pts.length; i += 3) c.add(pts[i], pts[i + 1], pts[i + 2]); return c.all(); }
function relax(X, Y, W, px, from) {
  const N = X.length; if (N < 5) return [X, Y];
  const L = new Float64Array(N).fill(4000), D = new Float64Array(N), E = new Float64Array(N), F = new Float64Array(N); let x = X, y = Y;
  const solve = V => {                                  // معادلة خماسية الأقطار، تنحل بمرور واحد
    const z = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const g = i > 1 ? L[i - 1] : 0, h = i && i < N - 1 ? L[i] : 0, k = i < N - 2 ? L[i + 1] : 0;
      let d = W[i] + g + 4 * h + k, e = -2 * (h + k), q = W[i] * V[i]; const f = k;
      if (i) { d -= D[i - 1] * E[i - 1] * E[i - 1]; e -= D[i - 1] * E[i - 1] * F[i - 1]; q -= E[i - 1] * z[i - 1]; } if (i > 1) { d -= D[i - 2] * F[i - 2] * F[i - 2]; q -= F[i - 2] * z[i - 2]; }
      D[i] = d; E[i] = e / d; F[i] = f / d; z[i] = q;
    }
    for (let i = N - 1; i >= 0; i--) z[i] = z[i] / D[i] - (i < N - 1 ? E[i] * z[i + 1] : 0) - (i < N - 2 ? F[i] * z[i + 2] : 0); return z;
  };
  for (let k = 0; k < 12; k++) {                       // فرق نقطة وحدة غالبًا تقريب، وفرق مستمر على عدة نقاط يعني المسار ابتعد فعلًا
    x = solve(X); y = solve(Y); let bad = false; const M = new Uint8Array(N);
    for (let i = Math.max(1, from); i < N - 1; i++) {
      let a = 0, b = 0, c = 0; for (let j = Math.max(0, i - 2); j <= i + 2 && j < N; j++) if (W[j] >= 1) { a += x[j] - X[j]; b += y[j] - Y[j]; c++; }
      if (c && (Math.hypot(a, b) / c > px * .6 || (W[i] >= 1 && Math.hypot(x[i] - X[i], y[i] - Y[i]) > px))) { bad = true; for (let j = Math.max(0, i - 7); j <= Math.min(N - 1, i + 7); j++) M[j] = 1; }
    }
    if (!bad) break; for (let i = 0; i < N; i++) if (M[i]) L[i] *= .35;
  }
  return [x, y];
}
// الشاشة تتأخر لحظة عن القلم، فنتوقع وين بيكون بعد H مللي ونرسم له. للعرض فقط وما ينحفظ.
// m: آخر حركات [وقت، س، ص] بالبكسل. التوقع يلف مع اللفة، ويقصر أو يختفي إذا القلم بطيء أو غيّر اتجاهه.
export function ahead(m, H) {
  const n = m.length; if (n < 4) return []; const e = m[n - 1], back = (i, ms) => { let j = i; while (j > 0 && m[i][0] - m[j][0] < ms) j--; return j; };
  const a = back(n - 1, 24), b = back(a, 24); if (a === b || a === n - 1) return []; const v = (i, j) => { const d = m[i][0] - m[j][0] || 1; return [(m[i][1] - m[j][1]) / d, (m[i][2] - m[j][2]) / d]; };
  const p = v(n - 1, a), q = v(a, b), s1 = Math.hypot(...p), s0 = Math.hypot(...q); if (s1 < .06 || !s0) return [];
  const turn = Math.atan2(q[0] * p[1] - q[1] * p[0], q[0] * p[0] + q[1] * p[1]), gap = (m[n - 1][0] - m[b][0]) / 2 || 1, w = Math.max(-.03, Math.min(.03, turn / gap));
  const sure = Math.max(0, 1 - Math.abs(turn) / 1.6) * Math.min(1, (s1 - .06) / .15), slow = Math.min(1, s1 / s0), T = H * sure, o = [];
  let th = Math.atan2(p[1], p[0]) + w * gap * .5, x = e[1], y = e[2], sp = s1 * (.4 + .6 * slow), K = 5; for (let i = 0; i < K; i++) { th += w * T / K; x += Math.cos(th) * sp * T / K; y += Math.sin(th) * sp * T / K; o.push([x, y]); } return o;
}
// يراقب توقعه: يقارنه بمكان القلم الفعلي في الحركة اللي بعدها. إذا أصاب يمتد قدّام، وإذا غلط (مثل الحروف) يختفي، فما يتلوّى رأس الخط.
export class Lead {
  constructor() { this.m = []; this.trust = .2; this.was = null; }
  add(t, x, y) {
    const { m, was } = this, l = m.at(-1); if (l && t <= l[0]) { l[1] = x; l[2] = y; return; }
    if (l && was) { const k = Math.min(1.6, (t - l[0]) / 16), d = Math.hypot(x - l[1], y - l[2]), e = Math.hypot(l[1] + (was[0] - l[1]) * k - x, l[2] + (was[1] - l[2]) * k - y), ok = Math.max(0, 1 - 3.2 * e / Math.max(5, d)); this.trust += (ok - this.trust) * (ok < this.trust ? .7 : .25); }
    m.push([t, x, y]); if (m.length > 24) m.shift(); this.was = ahead(m, 16).at(-1) || null;
  }
  stop() { this.m.length = 0; this.was = null; }
  tip(H = 22, most = 60) { const q = this.trust < .15 ? [] : ahead(this.m, H * this.trust); if (!q.length) return q; const [, a, b] = this.m.at(-1), d = Math.hypot(q.at(-1)[0] - a, q.at(-1)[1] - b), k = Math.min(1, most / d); return q.map(([x, y]) => [a + (x - a) * k, b + (y - b) * k]); }
}
// الكتابة القديمة محفوظة مثل ما هي، فنعرف حجم البكسل من فروق النقاط. صفر يعني مو مقرّبة
function grid(pts) {
  const d = []; for (let i = 3; i < pts.length; i++) if (i % 3 < 2) { const v = Math.abs(pts[i] - pts[i - 3]); if (v > .06) d.push(v); } if (d.length < 8) return 0; d.sort((a, b) => a - b);
  let g = d[d.length * .05 | 0]; if (g < .25) return 0; const q = d.filter(v => v < g * 1.3); g = q.reduce((a, b) => a + b) / q.length; const t = d.filter(v => v < g * 4.5);
  return t.filter(v => Math.abs(v / g - Math.round(v / g)) * g < .08).length > t.length * .92 ? g : 0;
}
const ready = o => { const p = points(o), g = grid(p); return g ? calm(p, g) : p; };

// محرك الحبر: خط وسط ناعم، وحوله شريط مقسوم عند المنعطفات الحادة وفيها دائرة. كل القطع بنفس اتجاه الدوران، فما يطلع فيها فراغ أو عقدة.
function trace(out, k, w, pts, sim) {
  const o = OPT[k], W = w * o.f, step = Math.min(.6, Math.max(.3, w * .22)); let X = [], Y = [], P = [], n = pts.length / 3;
  const pr = i => sim || !o.thin ? .5 : Math.pow(pts[i * 3 + 2], .7), rad = p => Math.max(.05, W * (.5 - o.thin * (.5 - p)));
  // نجمع النقاط المتلاصقة بمتوسطها، فتروح رجفة الشاشة. البداية والنهاية مكانهم بالضبط.
  let sx = 0, sy = 0, sp = 0, c = 0, lx = pts[0], ly = pts[1]; X.push(lx); Y.push(ly); P.push(pr(0));
  for (let i = 1; i < n; i++) {
    const x = pts[i * 3], y = pts[i * 3 + 1]; sx += x; sy += y; sp += pr(i); c++;
    if (i === n - 1 ? Math.hypot(x - lx, y - ly) > 1e-3 || X.length > 1 : Math.hypot(x - lx, y - ly) >= step) { const e = i === n - 1; X.push(e ? x : sx / c); Y.push(e ? y : sy / c); P.push(sp / c); lx = x; ly = y; sx = sy = sp = c = 0; }
  }
  n = X.length; let len = 0; for (let i = 1; i < n; i++) len += Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]);
  if (n < 2 || len < W * .25) return out.disc((X[0] + X[n - 1]) / 2, (Y[0] + Y[n - 1]) / 2, rad(Math.max(.55, ...P)) * (o.thin ? 1.12 : 1));      // نقطة
  if (o.thin && len < W * 3) { const m = .55 * (1 - len / W / 3); P = P.map(p => Math.max(p, m)); }      // النقطة الخفيفة تبان كاملة
  // الضغط يتغيّر بهدوء على طول الخط، ولو جت قراءة غلط ما تخصّر الخط
  const L = W * 1.3, D = [0]; for (let i = 1; i < n; i++) D[i] = D[i - 1] + Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]);
  const mean = (i, d) => { let s = 0, m = 0; for (const a = D[i]; i >= 0 && i < n && Math.abs(D[i] - a) <= L * 1.5; i += d) { s += P[i]; m++; } return s / m; };
  const p0 = mean(0, 1), p1 = mean(n - 1, -1); let q = p1;
  for (let i = n - 1; i >= 0; i--) { if (i < n - 1) q += (P[i] - q) * (1 - Math.exp((D[i] - D[i + 1]) / L)); P[i] = q; } q = p0;
  for (let i = 0; i < n; i++) { if (i) q += (P[i] - q) * (1 - Math.exp((D[i - 1] - D[i]) / L)); P[i] = q; }
  // تنعيم على الأجزاء الهادية فقط، والزوايا وأسنان الحروف تبقى مثل ما انكتبت
  for (let z = 0; z < 3; z++) {
    const a = [...X], b = [...Y];
    for (let i = 1; i < n - 1; i++) { const t = Math.abs(turn(X[i] - X[i - 1], Y[i] - Y[i - 1], X[i + 1] - X[i], Y[i + 1] - Y[i])), m = .25 * Math.min(1, Math.max(0, (.7 - t) / .4)) * Math.min(1, (step * 1.4 / Math.max(D[i + 1] - D[i], D[i] - D[i - 1])) ** 2); a[i] += m * (X[i - 1] + X[i + 1] - 2 * X[i]); b[i] += m * (Y[i - 1] + Y[i + 1] - 2 * Y[i]); }
    X = a; Y = b;
  }
  const tip = o.tip ? i => { const a = Math.min(1, D[i] / (w * 4)), b = Math.min(1, (D[n - 1] - D[i]) / (w * 6)); return Math.sin(Math.min(a, b) * Math.PI / 2); } : () => 1, R = P.map((p, i) => Math.max(.05, rad(p) * tip(i)));
  // منحنى ناعم يمر بين النقاط، وتفاصيله أكثر وقت اللفة
  const x = [X[0]], y = [Y[0]], r = [R[0]], add = (a, b, d) => { const m = x.length - 1; if (Math.hypot(a - x[m], b - y[m]) > .02) { x.push(a); y.push(b); r.push(d); } };
  for (let i = 1; i < n - 1; i++) {
    const ax = i === 1 ? X[0] : (X[i - 1] + X[i]) / 2, ay = i === 1 ? Y[0] : (Y[i - 1] + Y[i]) / 2, ar = i === 1 ? R[0] : (R[i - 1] + R[i]) / 2, e = i === n - 2, bx = e ? X[n - 1] : (X[i] + X[i + 1]) / 2, by = e ? Y[n - 1] : (Y[i] + Y[i + 1]) / 2, br = e ? R[n - 1] : (R[i] + R[i + 1]) / 2;
    const t = Math.abs(turn(X[i] - ax, Y[i] - ay, bx - X[i], by - Y[i])), m = t < .1 ? 1 : t < .4 ? 2 : t < 1 ? 4 : 8;
    for (let j = 1; j <= m; j++) { const u = j / m, v = 1 - u; add(v * v * ax + 2 * u * v * X[i] + u * u * bx, v * v * ay + 2 * u * v * Y[i] + u * u * by, v * v * ar + 2 * u * v * R[i] + u * u * br); }
  }
  if (n === 2) add(X[1], Y[1], R[1]);
  const N = x.length; if (N < 2) return out.disc(x[0], y[0], r[0]);
  const ux = [], uy = [], l = []; for (let i = 0; i < N - 1; i++) { const d = l[i] = Math.hypot(x[i + 1] - x[i], y[i + 1] - y[i]); ux[i] = (x[i + 1] - x[i]) / d; uy[i] = (y[i + 1] - y[i]) / d; }
  out.disc(x[0], y[0], r[0]); let A = [x[0] + uy[0] * r[0], y[0] - ux[0] * r[0]], B = [x[0] - uy[0] * r[0], y[0] + ux[0] * r[0]];
  const put = (i, a, b) => { A.push(x[i] + b * r[i], y[i] - a * r[i]); B.push(x[i] - b * r[i], y[i] + a * r[i]); };
  for (let i = 1; i < N - 1; i++) {
    const t = Math.abs(turn(ux[i - 1], uy[i - 1], ux[i], uy[i]));
    if (t > .5 || r[i] * t > .75 * Math.min(l[i - 1], l[i])) { put(i, ux[i - 1], uy[i - 1]); out.band(A, B); out.disc(x[i], y[i], r[i]); A = []; B = []; put(i, ux[i], uy[i]); }
    else { const a = ux[i - 1] + ux[i], b = uy[i - 1] + uy[i], h = Math.hypot(a, b); put(i, a / h, b / h); }
  }
  put(N - 1, ux[N - 2], uy[N - 2]); out.band(A, B); out.disc(x[N - 1], y[N - 1], r[N - 1]);
}
const turn = (a, b, c, d) => Math.atan2(a * d - b * c, a * c + b * d);
// جانب الشريط كمنحنى يبدأ وينتهي في مكانه بالضبط
function side(q, line, quad) {
  const n = q.length; for (let i = 2; i < n - 2; i += 2) { const e = i === n - 4; quad(q[i], q[i + 1], e ? q[n - 2] : (q[i] + q[i + 2]) / 2, e ? q[n - 1] : (q[i + 1] + q[i + 3]) / 2); } if (n === 4) line(q[2], q[3]);
}
const back = q => { const o = []; for (let i = q.length - 2; i >= 0; i -= 2) o.push(q[i], q[i + 1]); return o; };
export function inkPath(k, w, pts, sim) {
  const p = new Path2D(), line = (a, b) => p.lineTo(a, b), quad = (a, b, c, d) => p.quadraticCurveTo(a, b, c, d);
  trace({ disc(x, y, r) { p.moveTo(x + r, y); p.arc(x, y, r, 0, 2 * Math.PI); p.closePath(); }, band(A, B) { const C = back(B); p.moveTo(A[0], A[1]); side(A, line, quad); p.lineTo(C[0], C[1]); side(C, line, quad); p.closePath(); } }, k, w, pts, sim); return p;
}
const n = v => Math.round(v * 100) / 100;
function inkSvg(k, w, pts, sim) {
  let s = ''; const line = (a, b) => { s += `L${n(a)} ${n(b)}`; }, quad = (a, b, c, d) => { s += `Q${n(a)} ${n(b)} ${n(c)} ${n(d)}`; };
  trace({ disc(x, y, r) { s += `M${n(x + r)} ${n(y)}A${n(r)} ${n(r)} 0 0 1 ${n(x - r)} ${n(y)}A${n(r)} ${n(r)} 0 0 1 ${n(x + r)} ${n(y)}Z`; }, band(A, B) { const C = back(B); s += `M${n(A[0])} ${n(A[1])}`; side(A, line, quad); line(C[0], C[1]); side(C, line, quad); s += 'Z'; } }, k, w, pts, sim); return s;
}
// الأشكال والخطوط المستقيمة ترسم كخط، والباقي حبر
export const isLine = o => o.k === 'l' || (o.k === 'h' && !!o.g);
function lineSvg(pts, closed) { let s = `M${n(pts[0])} ${n(pts[1])}`; if (pts.length === 3) return s + `L${n(pts[0] + .1)} ${n(pts[1])}`; for (let i = 3; i < pts.length; i += 3) s += `L${n(pts[i])} ${n(pts[i + 1])}`; return s + (closed ? 'Z' : ''); }
export function svgOf(o) { const p = points(o); return isLine(o) ? lineSvg(p, o.z) : inkSvg(o.k, o.w, ready(o), o.s); }
export function linePath(q, closed) {
  const p = new Path2D(), n = q.length; p.moveTo(q[0], q[1]); if (n === 3) { p.lineTo(q[0] + .1, q[1]); return p; }
  for (let i = 3; i < n; i += 3) p.lineTo(q[i], q[i + 1]); if (closed) p.closePath(); return p;
}
const pathOf = o => { const c = C(o); return c.path ||= isLine(o) ? linePath(points(o), o.z) : inkPath(o.k, o.w, ready(o), o.s); };

export function bbox(o) {
  const c = C(o); if (c.bb) return c.bb;
  if (o.k === 'i' || o.k === 'm' || o.k === 's') return c.bb = [o.x, o.y, o.x + o.w, o.y + o.h];
  if (o.k === 't') { const q = o.bg ? 6 : 0; return c.bb = [o.x - q, o.y - q / 3, o.x + o.w + q, o.y + textLayout(o).h + q / 3]; }
  const p = points(o); let a = 1e9, b = 1e9, d = -1e9, e = -1e9;
  for (let i = 0; i < p.length; i += 3) { a = Math.min(a, p[i]); b = Math.min(b, p[i + 1]); d = Math.max(d, p[i]); e = Math.max(e, p[i + 1]); }
  const m = o.w * (o.k === 'r' ? 1.6 : 1) + 1;
  return c.bb = [a - m, b - m, d + m, e + m];
}
export const ptsBB = o => { const p = points(o), X = p.filter((_, i) => i % 3 === 0), Y = p.filter((_, i) => i % 3 === 1); return [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)]; };
export const hitBB = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
export const joinBB = l => l.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], [1e9, 1e9, -1e9, -1e9]);

// ——— النص ———
const mctx = document.createElement('canvas').getContext('2d');
export const textWidth = (v, fs) => { mctx.font = `${fs}px ${FONT}`; return Math.max(...v.split('\n').map(l => mctx.measureText(l).width)); };
export const isRtl = s => /^[^A-Za-z\u0590-\u08ff]*[\u0590-\u08ff]/.test(s);
export function textLayout(o) {
  const c = C(o); if (c.tl) return c.tl;
  mctx.font = `${o.fs}px ${FONT}`;
  const lines = [];
  for (const para of o.v.split('\n')) {
    const rtl = isRtl(para); let cur = '';
    for (let word of para.split(/(?<=\s)/)) {
      if (cur && mctx.measureText((cur + word).trimEnd()).width > o.w) { lines.push([cur, rtl]); cur = ''; }
      while (mctx.measureText(word.trimEnd()).width > o.w && word.length > 1) {
        let j = word.length - 1; while (j > 1 && mctx.measureText(word.slice(0, j)).width > o.w) j--;
        lines.push([word.slice(0, j), rtl]); word = word.slice(j);
      }
      cur += word;
    }
    lines.push([cur, rtl]);
  }
  return c.tl = { lines, h: lines.length * o.fs * 1.5 };
}
export const clearTextCache = objs => { for (const o of objs) if (o.k === 't') cache.delete(o); };

// ——— الرسم ———
const grain = {};
function pencilFill(ctx, color) {
  if (!grain[color]) {
    const c = document.createElement('canvas'); c.width = c.height = 96; const g = c.getContext('2d');
    g.fillStyle = color; g.fillRect(0, 0, 96, 96);
    const im = g.getImageData(0, 0, 96, 96); let s = 7;
    for (let i = 3; i < im.data.length; i += 4) { s = (s * 16807) % 2147483647; im.data[i] = 95 + (s % 160); }
    g.putImageData(im, 0, 0);
    const p = ctx.createPattern(c, 'repeat'); p.setTransform?.(new DOMMatrix().scale(.4)); grain[color] = p;
  }
  return grain[color];
}
// العناصر المربعة: صورة، نص، شريط، صوت أو مقطع
export const isBox = o => o.k === 'i' || o.k === 't' || o.k === 'm' || o.k === 's';
export const clock = ms => { const s = Math.max(0, Math.round(ms / 1000)), h = s / 3600 | 0; return (h ? h + ':' : '') + String((s / 60 | 0) % 60).padStart(h ? 2 : 1, '0') + ':' + String(s % 60).padStart(2, '0'); };
export const media = { on: null };               // الصوت الشغال الآن، حتى يظهر عليه زر الإيقاف
const rr = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); };
function drawMedia(g, o, img) {
  g.save(); g.translate(o.x, o.y);
  const knob = (x, y, r, bg, fg) => {
    g.fillStyle = bg; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.fillStyle = fg; g.beginPath();
    if (media.on === o.b) { g.rect(x - r * .36, y - r * .42, r * .25, r * .84); g.rect(x + r * .11, y - r * .42, r * .25, r * .84); } else { g.moveTo(x - r * .3, y - r * .46); g.lineTo(x + r * .5, y); g.lineTo(x - r * .3, y + r * .46); g.closePath(); }
    g.fill();
  };
  if (o.vid) {
    const u = Math.min(o.w, o.h) / 160, im = o.pb && img?.(o.pb); g.save(); rr(g, 0, 0, o.w, o.h, 10 * u); g.clip(); g.fillStyle = im ? '#2a1a12' : '#c98f6b'; g.fillRect(0, 0, o.w, o.h); if (im) g.drawImage(im, 0, 0, o.w, o.h); else { g.fillStyle = '#fff6e8'; for (let x = 6 * u; x < o.w; x += 22 * u) for (const y of [6 * u, o.h - 16 * u]) if (y < o.h / 2 || !o.d || x > 70 * u) { rr(g, x, y, 12 * u, 10 * u, 2 * u); g.fill(); } } g.restore();
    knob(o.w / 2, o.h / 2, 26 * u, '#fffaf2f0', '#9c3d2c');
    if (o.d) { g.font = `600 ${13 * u}px ${FONT}`; const t = clock(o.d), w = g.measureText(t).width + 14 * u; g.fillStyle = '#000000a6'; rr(g, 8 * u, o.h - 30 * u, w, 22 * u, 6 * u); g.fill(); g.fillStyle = '#fff'; g.direction = 'ltr'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(t, 15 * u, o.h - 18.5 * u); }
  } else {
    const u = o.h / 56, W = o.w / u; g.scale(u, u); g.fillStyle = '#fff6e8'; g.strokeStyle = o.c; g.lineWidth = 1.5; rr(g, .75, .75, W - 1.5, 54.5, 14); g.fill(); g.stroke();
    knob(W - 29, 28, 19, o.c, '#fff'); g.textAlign = 'right'; g.direction = 'rtl'; g.textBaseline = 'alphabetic';
    g.fillStyle = '#3b2016'; g.font = `600 14px ${FONT}`; let n = o.n || 'صوت'; const max = W - 74; if (g.measureText(n).width > max) { while (n && g.measureText(n + '…').width > max) n = n.slice(0, -1); n += '…'; } g.fillText(n, W - 58, 25);
    g.fillStyle = '#7d5f4d'; g.font = `400 12px ${FONT}`; g.fillText(media.on === o.b ? 'يشتغل الآن' : o.d ? clock(o.d) : 'اضغط للتشغيل', W - 58, 44);
  }
  g.restore();
}
// وضع الظلام: يقلب الإضاءة ويخلي اللون نفسه، فالأبيض أسود والأسود أبيض والأحمر يبقى أحمر فاتح
export function flip(c, tint = '#ffffff', up = .6) {
  const n = c[0] === '#' ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) : c.match(/\d+/g).slice(0, 3).map(Number), lum = v => .3 * v[0] + .59 * v[1] + .11 * v[2], L = lum(n.map(x => { const i = 1 - x / 255; return 255 * (i + up * i * (1 - i)); })), d = L - lum(n);
  const v = n.map(x => x + d), lo = Math.min(...v), hi = Math.max(...v), t = [1, 3, 5].map(i => parseInt(tint.slice(i, i + 2), 16) / 255);
  return `rgb(${v.map((x, i) => Math.round((lo < 0 ? L + (x - L) * L / (L - lo) : hi > 255 ? L + (x - L) * (255 - L) / (hi - L) : x) * t[i]))})`;
}
export function nightBg(c, tint) {               // نفس الحساب على صورة الصفحة كاملة، على كرت الشاشة
  const o = document.createElement('canvas'), g = c.getContext('2d'); o.width = c.width; o.height = c.height; o.getContext('2d').drawImage(c, 0, 0); g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'difference'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'screen'; g.globalAlpha = .6; const q = document.createElement('canvas'); q.width = c.width; q.height = c.height; q.getContext('2d').drawImage(c, 0, 0); g.drawImage(q, 0, 0); q.width = 0; g.globalAlpha = 1;      // يقوّي الحروف النحيفة
  g.globalCompositeOperation = 'color'; g.drawImage(o, 0, 0);
  g.globalCompositeOperation = 'multiply'; g.fillStyle = tint; g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = 'source-over'; o.width = 0; return c;
}
const dim = {}, isDim = c => dim[c] ??= /^#[\da-f]{6}$/i.test(c) && .3 * parseInt(c.slice(1, 3), 16) + .59 * parseInt(c.slice(3, 5), 16) + .11 * parseInt(c.slice(5, 7), 16) < 120;
export const showColor = (c, dark) => !dark ? c : c === INK ? '#ffffff' : dark === 2 && isDim(c) ? flip(c, '#ffffff', 0) : c;      // 2: وضع الظلام، والحبر الغامق يفتح
export function drawObj(ctx, o, dark, img, svgPath) {
  if (o.k === 'i') {
    const im = img?.(o.b);
    if (im) ctx.drawImage(im, o.x, o.y, o.w, o.h);
    else { ctx.fillStyle = '#8882'; ctx.fillRect(o.x, o.y, o.w, o.h); }
    return;
  }
  if (o.k === 's') return drawMedia(ctx, o, img);
  const col = showColor(o.c, dark);
  if (o.k === 't') {
    ctx.save(); if (o.bg) { ctx.fillStyle = dark ? '#262626' : o.bg; ctx.beginPath(); ctx.roundRect(o.x - 6, o.y - 2, o.w + 12, textLayout(o).h + 4, 5); ctx.fill(); } ctx.font = `${o.fs}px ${FONT}`; ctx.fillStyle = col; ctx.textBaseline = 'alphabetic';
    textLayout(o).lines.forEach(([s, rtl], i) => { ctx.direction = rtl ? 'rtl' : 'ltr'; ctx.textAlign = rtl ? 'right' : 'left'; ctx.fillText(s.trimEnd(), rtl ? o.x + o.w : o.x, o.y + o.fs * (1.5 * i + 1.1)); });
    ctx.restore(); return;
  }
  if (o.k === 'm') {                            // شريط الإخفاء
    ctx.save(); ctx.beginPath(); ctx.rect(o.x, o.y, o.w, o.h);
    if (o.o) { ctx.globalAlpha = .13; ctx.fillStyle = col; ctx.fill(); ctx.globalAlpha = .8; ctx.setLineDash([5, 4]); ctx.lineWidth = 1; ctx.strokeStyle = col; ctx.stroke(); }
    else { ctx.fillStyle = col; ctx.fill(); ctx.clip(); ctx.strokeStyle = '#ffffff3d'; ctx.lineWidth = 5; ctx.beginPath(); for (let x = -o.h; x < o.w; x += 15) { ctx.moveTo(o.x + x, o.y + o.h); ctx.lineTo(o.x + x + o.h, o.y); } ctx.stroke(); }
    ctx.restore(); return;
  }
  const p = svgPath || pathOf(o);
  ctx.save(); if (o.k === 'h') { ctx.globalAlpha = dark ? .4 : .5; if (!dark && !o.live) ctx.globalCompositeOperation = 'multiply'; }
  if (isLine(o)) { ctx.strokeStyle = col; ctx.lineWidth = o.w; ctx.lineJoin = ctx.lineCap = 'round'; ctx.stroke(p); }
  else { ctx.fillStyle = o.k === 'p' ? pencilFill(ctx, col) : col; ctx.fill(p); }
  ctx.restore();
}

// ——— الورق ———
export const PAPERS = { white: ['أبيض', '#ffffff'], cream: ['كريمي', '#fff6df'], pink: ['وردي', '#ffeef3'], blue: ['سماوي', '#e9f5ff'], dark: ['ليلي', '#221d3d'] };
export const TPLS = { blank: 'سادة', lines: 'مسطّر', grid: 'مربعات', dots: 'منقّط', cornell: 'كورنيل', todo: 'مهام', week: 'أسبوع', month: 'شهر', split: 'عمودان', music: 'نوتة' };
export const SIZES = { a4: ['A4 طولي', 620, 877], a4l: ['A4 عرضي', 877, 620], wide: ['شاشة 4:3', 860, 645], long: ['طويلة', 620, 1600] };
// يرجع خطوط القالب كبيانات حتى يستخدمها الرسم وتصدير PDF معًا
export function tplLines(t, w, h) {
  const L = [], D = [], B = [], T = [], g = 28, top = 76;
  if (t === 'lines' || t === 'cornell') for (let y = top; y < h - 24; y += g) L.push([t === 'cornell' ? 0 : 28, y, t === 'cornell' ? w : w - 28, y]);
  if (t === 'lines') L.push([w - 74, 0, w - 74, h, 1]);
  if (t === 'cornell') { L.push([w - 170, top - g, w - 170, h - 170, 1], [0, h - 170, w, h - 170, 1], [0, top - g, w, top - g, 1]); }
  if (t === 'grid') { const s = 22; for (let y = s; y < h; y += s) L.push([0, y, w, y]); for (let x = (w % s) / 2; x < w; x += s) L.push([x, 0, x, h]); }
  if (t === 'dots') { const s = 22; for (let y = s; y < h; y += s) for (let x = (w % s) / 2 || s; x < w; x += s) D.push([x, y]); }
  if (t === 'todo') for (let y = 92; y < h - 30; y += 38) { B.push([w - 56, y - 19, 19, 19]); L.push([32, y, w - 72, y]); }
  if (t === 'week') {
    const d = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت', 'ملاحظات'], c = (w - 60) / 2, r = (h - 100) / 4;
    d.forEach((s, i) => { const x = i % 2 ? 24 : 36 + c, y = 68 + (i >> 1) * (r + 6); B.push([x, y, c, r - 4]); T.push([s, x + c - 12, y + 24]); });
  }
  if (t === 'month') {
    const c = (w - 48) / 7, y0 = 104, r = (h - y0 - 24) / 6;
    ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'].forEach((s, i) => T.push([s, w - 24 - i * c - 8, y0 - 10]));
    for (let i = 0; i < 42; i++) B.push([24 + (i % 7) * c + 2, y0 + (i / 7 | 0) * r + 2, c - 4, r - 4]);
  }
  if (t === 'split') { for (let y = top; y < h - 24; y += g) L.push([24, y, w / 2 - 14, y], [w / 2 + 14, y, w - 24, y]); L.push([w / 2, 40, w / 2, h - 24, 1]); }
  if (t === 'music') for (let y = 80; y < h - 60; y += 92) for (let i = 0; i < 5; i++) L.push([28, y + i * 9, w - 28, y + i * 9]);
  return { L, D, B, T };
}
export function drawPaper(ctx, m, night) {
  const dark = night || m.c === 'dark';
  ctx.fillStyle = night ? '#000' : (PAPERS[m.c] || PAPERS.white)[1]; ctx.fillRect(0, 0, m.w, m.h);
  if (m.b || !m.t || m.t === 'blank') return;
  const { L, D, B, T } = tplLines(m.t, m.w, m.h);
  const line = dark ? '#ffffff26' : '#5b6fd63d', strong = dark ? '#e8917f99' : '#b8483699';
  for (const s of [0, 1]) {
    ctx.beginPath(); ctx.strokeStyle = s ? strong : line; ctx.lineWidth = s ? 1.1 : .8;
    for (const l of L) if (!!l[4] === !!s) { ctx.moveTo(l[0], l[1]); ctx.lineTo(l[2], l[3]); }
    ctx.stroke();
  }
  ctx.fillStyle = dark ? '#ffffff40' : '#5b6fd673'; ctx.beginPath();
  for (const [x, y] of D) { ctx.moveTo(x + 1, y); ctx.arc(x, y, 1, 0, 7); }
  ctx.fill();
  ctx.strokeStyle = dark ? '#ffffff59' : '#5b6fd680'; ctx.lineWidth = 1.2;
  for (const b of B) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(...b, 5) : ctx.rect(...b); ctx.stroke(); }
  ctx.font = `600 13px ${FONT}`; ctx.fillStyle = strong; ctx.textAlign = 'right'; ctx.direction = 'rtl';
  for (const [s, x, y] of T) ctx.fillText(s, x, y);
}

// ——— الهندسة ———
export const segDist = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};
export function hits(o, x, y, r) {
  const b = bbox(o); if (x < b[0] - r || x > b[2] + r || y < b[1] - r || y > b[3] + r) return false;
  if (isBox(o)) return true;
  const p = points(o), R = r + o.w / 2, N = p.length;
  if (N === 3) return Math.hypot(p[0] - x, p[1] - y) < R;
  for (let i = 3; i < N; i += 3) if (segDist(x, y, p[i - 3], p[i - 2], p[i], p[i + 1]) < R) return true;
  return !!o.z && segDist(x, y, p[N - 3], p[N - 2], p[0], p[1]) < R;
}
// يقص الجزء الواقع تحت الممحاة ويرجع الأجزاء الباقية
export function split(o, x, y, r) {
  let p = points(o); const R = r + o.w * .3, step = Math.max(.8, r / 3), dense = [];
  if (o.z) p = [...p, p[0], p[1], p[2]];
  for (let i = 0; i < p.length; i += 3) {
    if (i) { const d = Math.hypot(p[i] - p[i - 3], p[i + 1] - p[i - 2]), k = Math.floor(d / step); for (let j = 1; j < k; j++) { const t = j / k; dense.push(p[i - 3] + (p[i] - p[i - 3]) * t, p[i - 2] + (p[i + 1] - p[i - 2]) * t, p[i - 1] + (p[i + 2] - p[i - 1]) * t); } }
    dense.push(p[i], p[i + 1], p[i + 2]);
  }
  const out = []; let cur = [], cut = false;
  for (let i = 0; i < dense.length; i += 3)
    if (Math.hypot(dense[i] - x, dense[i + 1] - y) < R) { cut = true; if (cur.length > 3) out.push(cur); cur = []; } else cur.push(dense[i], dense[i + 1], dense[i + 2]);
  if (!cut) return [o];
  if (cur.length > 3) out.push(cur);
  return out.map(q => mkStroke(o.k, o.c, o.w, q, { ...(o.s && { s: 1 }), ...(o.g && { g: 1 }), ...(o.r && { r: o.r, a: o.a }) }));
}
export function transform(o, s, ox, oy, dx, dy, keepId = true) {
  const id = keepId ? o.i : uid(), X = v => ox + (v - ox) * s + dx, Y = v => oy + (v - oy) * s + dy;
  if (o.k === 'i' || o.k === 'm' || o.k === 's') return { ...o, i: id, x: X(o.x), y: Y(o.y), w: o.w * s, h: o.h * s };
  if (o.k === 't') return { ...o, i: id, x: X(o.x), y: Y(o.y), w: o.w * s, fs: o.fs * s };
  const p = points(o), q = new Array(p.length);
  for (let i = 0; i < p.length; i += 3) { q[i] = X(p[i]); q[i + 1] = Y(p[i + 1]); q[i + 2] = p[i + 2]; }
  return { ...mkStroke(o.k, o.c, o.w * s, q), ...o, i: id, w: o.w * s, d: encode(q) };
}
export function inPoly(x, y, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i], [d, e] = poly[j]; if (b > y !== e > y && x < (d - a) * (y - b) / (e - b) + a) c = !c; }
  return c;
}
export function lassoed(o, poly) {
  if (isBox(o)) { const b = bbox(o); return inPoly((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, poly); }
  const p = points(o); let n = 0, t = 0; const st = 3 * Math.max(1, Math.floor(p.length / 90));
  for (let i = 0; i < p.length; i += st) { t++; if (inPoly(p[i], p[i + 1], poly)) n++; }
  return n / t > .55;
}

// ——— الأشكال ———
// القلب والنجمة داخل مربع من 0 إلى 1
const fit1 = a => { const X = a.map(q => q[0]), Y = a.map(q => q[1]), x = Math.min(...X), y = Math.min(...Y), w = Math.max(...X) - x, h = Math.max(...Y) - y; return a.map(q => [(q[0] - x) / w, (q[1] - y) / h]); };
const UNIT = { heart: fit1(Array.from({ length: 80 }, (_, i) => { const t = i / 40 * Math.PI; return [16 * Math.sin(t) ** 3, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]; })), star: fit1(Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? .4 : 1, t = i / 5 * Math.PI; return [r * Math.sin(t), -r * Math.cos(t)]; })) };
// متوسط بعد الرسمة عن شكل جاهز، بالاتجاهين
function away(p, shape) {
  const near = (a, b) => a.reduce((s, q) => { let m = 9; for (let i = 0; i < b.length; i++) { const c = b[i], d = b[(i + 1) % b.length]; m = Math.min(m, segDist(q[0], q[1], c[0], c[1], d[0], d[1])); } return s + m; }, 0) / a.length;
  return (near(p, shape) + near(shape.flatMap((c, i) => { const d = shape[(i + 1) % shape.length]; return [0, .33, .66].map(t => [c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t]); }), p)) / 2;
}
export function shapePts(kind, x0, y0, x1, y1) {
  const P = a => a.flatMap(([x, y]) => [x, y, .5]);
  if (kind === 'line') return P([[x0, y0], [x1, y1]]);
  if (kind === 'arrow') { const a = Math.atan2(y1 - y0, x1 - x0), l = Math.min(22, Math.hypot(x1 - x0, y1 - y0) * .35), h = s => [x1 - l * Math.cos(a + s), y1 - l * Math.sin(a + s)]; return P([[x0, y0], [x1, y1], h(.5), [x1, y1], h(-.5)]); }
  if (kind === 'rect') return P([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
  if (kind === 'tri') return P([[(x0 + x1) / 2, y0], [x1, y1], [x0, y1]]);
  if (UNIT[kind]) return P(UNIT[kind].map(([x, y]) => [x0 + (x1 - x0) * x, y0 + (y1 - y0) * y]));
  const a = []; for (let i = 0; i < 72; i++) { const t = i / 36 * Math.PI; a.push([(x0 + x1) / 2 + (x1 - x0) / 2 * Math.cos(t), (y0 + y1) / 2 + (y1 - y0) / 2 * Math.sin(t)]); }
  return P(a);
}
export const closedShape = k => k !== 'line' && k !== 'arrow';
function rdp(p, e) {
  if (p.length < 3) return p; let m = 0, k = 0; const a = p[0], b = p[p.length - 1];
  for (let i = 1; i < p.length - 1; i++) { const d = segDist(p[i][0], p[i][1], a[0], a[1], b[0], b[1]); if (d > m) { m = d; k = i; } }
  return m > e ? [...rdp(p.slice(0, k + 1), e).slice(0, -1), ...rdp(p.slice(k), e)] : [a, b];
}
// يتعرف على الشكل عند تثبيت القلم في آخر الرسمة
export function recognise(pts, least = 40) {
  const p = []; for (let i = 0; i < pts.length; i += 3) p.push([pts[i], pts[i + 1]]);
  let len = 0; for (let i = 1; i < p.length; i++) len += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  if (len < least) return null;
  const a = p[0], b = p[p.length - 1], gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (gap > len * .22) {
    const dev = Math.max(...p.map(q => segDist(q[0], q[1], ...a, ...b)));
    if (dev > gap * .09) return null;
    let [x1, y1] = b; if (Math.abs(y1 - a[1]) < gap * .05) y1 = a[1]; if (Math.abs(x1 - a[0]) < gap * .05) x1 = a[0];
    return { kind: 'line', pts: shapePts('line', ...a, x1, y1) };
  }
  const xs = p.map(q => q[0]), ys = p.map(q => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const dg = Math.hypot(x1 - x0, y1 - y0), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2 || 1, ry = (y1 - y0) / 2 || 1;
  const err = p.reduce((s, q) => s + Math.abs(Math.hypot((q[0] - cx) / rx, (q[1] - cy) / ry) - 1), 0) / p.length;
  if (err < .085) return { kind: 'ellipse', z: 1, pts: shapePts('ellipse', x0, y0, x1, y1) };
  if (p.length > 12) {
    const st = Math.max(1, Math.floor(p.length / 90)), u = fit1(p.filter((_, i) => i % st === 0)), h = away(u, UNIT.heart), s = away(u, UNIT.star), best = Math.min(h, s), box = away(u, [[0, 0], [1, 0], [1, 1], [0, 1]]), tri = Math.min(away(u, [[.5, 0], [1, 1], [0, 1]]), away(u, [[0, 0], [1, 0], [.5, 1]]));
    if (best < .055 && best < Math.min(box, tri) * .8) { const kind = h < s ? 'heart' : 'star'; return { kind, z: 1, pts: shapePts(kind, x0, y0, x1, y1) }; }
  }
  // نبدأ من أبعد نقطة عن المركز حتى تقع البداية على زاوية
  let k = 0, m = 0; p.forEach((q, i) => { const d = Math.hypot(q[0] - cx, q[1] - cy); if (d > m) { m = d; k = i; } });
  const loop = [...p.slice(k), ...p.slice(0, k), p[k]], c = rdp(loop, dg * .09).slice(0, -1);
  if (c.length === 3) return { kind: 'tri', z: 1, pts: c.flatMap(q => [...q, .5]) };
  if (c.length === 4) {
    const axis = c.every((q, i) => { const r = c[(i + 1) % 4], t = Math.abs(Math.atan2(r[1] - q[1], r[0] - q[0])) % (Math.PI / 2); return Math.min(t, Math.PI / 2 - t) < .24; });
    return { kind: 'rect', z: 1, pts: axis ? shapePts('rect', x0, y0, x1, y1) : c.flatMap(q => [...q, .5]) };
  }
  return err < .16 ? { kind: 'ellipse', z: 1, pts: shapePts('ellipse', x0, y0, x1, y1) } : null;
}
