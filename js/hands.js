// Mani del pianista disegnate sopra la tastiera (vista 2D), ricavate dall'illustrazione
// img/mano.webp (mano destra vista dal dorso; la sinistra è la stessa immagine specchiata).
// L'immagine è scomposta in dorso + 5 dita: ogni dito ruota attorno alla sua nocca e si
// accorcia (dito curvo visto dall'alto) per appoggiare il polpastrello sul tasto indicato
// dalla diteggiatura.

const IMG = { src: 'img/mano.webp', w: 500, h: 597 };
// Geometria delle dita nell'immagine (px): punta, nocca, mezza larghezza in punta e alla base
const FING = {
  1: { tip: [35, 318], base: [215, 440], ht: 36, hb: 42 },
  2: { tip: [145, 72], base: [208, 305], ht: 31, hb: 34 },
  3: { tip: [255, 15], base: [270, 262], ht: 31, hb: 31 },
  4: { tip: [342, 42], base: [335, 268], ht: 30, hb: 29 },
  5: { tip: [442, 128], base: [392, 292], ht: 27, hb: 27 },
};
const KN_X = (208 + 270 + 335 + 392) / 4; // centro delle nocche 2-5 nell'immagine
const KN_Y = 290;
const KN_GAP = (392 - 208) / 3; // distanza tra le nocche nell'immagine

// Posizione naturale dei polpastrelli rispetto al pollice, in larghezze di tasto bianco
const OFF = [0, 0, 1.15, 2.1, 3.0, 3.85];
// Accorciamento naturale delle dita viste dall'alto (dito appena curvo sul tasto)
const NAT_K = 0.88;

// Snellimento: le dita sono più sottili dell'illustrazione,
// così ogni dito resta sul suo tasto senza coprire quelli vicini
const FING_W = 0.8;
const geo = {};
for (let f = 1; f <= 5; f++) {
  const { tip, base, ht, hb } = FING[f];
  const L = Math.hypot(tip[0] - base[0], tip[1] - base[1]);
  const ux = (tip[0] - base[0]) / L, uy = (tip[1] - base[1]) / L;
  const px = -uy, py = ux;
  const t2 = [tip[0] + ux * 22, tip[1] + uy * 22]; // un po' oltre la punta
  const b2 = [base[0] - ux * 14, base[1] - uy * 14]; // un po' dentro il dorso (copre la giunzione)
  geo[f] = {
    L,
    head: heading(ux, uy),
    poly: [
      [t2[0] + px * ht, t2[1] + py * ht], [t2[0] - px * ht, t2[1] - py * ht],
      [b2[0] - px * hb, b2[1] - py * hb], [b2[0] + px * hb, b2[1] + py * hb],
    ],
    // taglio del dorso alla larghezza del dito assottigliato (il pollice resta largo)
    cut: ((w) => [[base[0] + px * w, base[1] + py * w], [base[0] - px * w, base[1] - py * w]].sort((a, b) => a[0] - b[0]))(f === 1 ? hb : hb * FING_W),
  };
}
// dorso: tutta l'immagine tranne le dita (taglio lungo le basi)
const PALM = [
  [0, IMG.h], geo[1].cut[0], geo[1].cut[1],
  geo[2].cut[0], geo[2].cut[1], geo[3].cut[0], geo[3].cut[1],
  geo[4].cut[0], geo[4].cut[1], geo[5].cut[0], geo[5].cut[1],
  [428, 345], [IMG.w, 345], [IMG.w, IMG.h], // bordo esterno sotto il mignolo
];
const clip = (pts) => `polygon(${pts.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(',')})`;
/** Sfumatura lungo l'asse del dito: trasparente sotto la nocca, piena subito sopra. */
function baseFade(f) {
  const a = geo[f].head, r = (a * Math.PI) / 180;
  const dx = Math.sin(r), dy = -Math.cos(r);
  const len = Math.abs(IMG.w * dx) + Math.abs(IMG.h * dy);
  const [bx, by] = FING[f].base;
  const t = (bx - IMG.w / 2) * dx + (by - IMG.h / 2) * dy + len / 2;
  return `linear-gradient(${a.toFixed(2)}deg, transparent ${(t - 13).toFixed(1)}px, #000 ${(t + 1).toFixed(1)}px)`;
}
/** Direzione di un vettore in gradi, in senso orario a partire dall'alto (come CSS rotate). */
function heading(x, y) { return (Math.atan2(x, -y) * 180) / Math.PI; }

export class Hands {
  constructor(kb) {
    this.kb = kb;
    this.root = null;
    this.enabled = true;
    this.nums = true;
    this.cur = [];
    this.show = { R: true, L: true };
    this.reset();
  }

  /** Dimentica l'ultima posizione (nuovo spartito, cambio mani). */
  reset() {
    this.last = { R: null, L: null };
    this.lastAcc = { R: false, L: false };
    this.cur = [];
    if (this.root) this.root.querySelectorAll('.hand').forEach((h) => (h.hidden = true));
  }

  ensure() {
    const inner = this.kb.inner;
    if (this.root && this.root.parentNode === inner) return;
    this.root = document.createElement('div');
    this.root.className = 'hand-layer';
    this.hands = {};
    const mk = (cls, parent) => {
      const d = document.createElement('div');
      d.className = cls;
      parent.appendChild(d);
      return d;
    };
    for (const h of ['R', 'L']) {
      const el = mk(`hand hand-${h}`, this.root);
      el.hidden = true;
      el.style.width = `${IMG.w}px`;
      el.style.height = `${IMG.h}px`;
      const palm = mk('palm', el);
      palm.style.clipPath = clip(PALM);
      const fingers = [];
      for (let f = 1; f <= 5; f++) {
        const d = mk(`fing f${f}`, el);
        d.style.clipPath = clip(geo[f].poly);
        // la base del dito sfuma nel dorso: niente linea di taglio visibile
        const fade = baseFade(f);
        d.style.webkitMaskImage = fade;
        d.style.maskImage = fade;
        d.style.transformOrigin = `${FING[f].base[0]}px ${FING[f].base[1]}px`;
        d.addEventListener('animationend', () => d.classList.remove('tap'));
        fingers[f] = d;
      }
      const nums = [];
      for (let f = 1; f <= 5; f++) {
        const n = mk('num', this.root);
        n.textContent = f;
        n.dataset.hand = h;
        n.addEventListener('animationend', () => n.classList.remove('tap'));
        nums[f] = n;
      }
      this.hands[h] = { el, palm, fingers, nums };
    }
    inner.appendChild(this.root);
  }

  /**
   * notes: [{ midi, finger, hand: 'R'|'L', held, accomp }]
   * opts: { dur (ms fino alla nota successiva), nums (mostra i numeri), show: {R, L} }
   */
  update(notes, opts = {}) {
    this.cur = notes;
    if (opts.show) this.show = opts.show;
    if (opts.nums !== undefined) this.nums = opts.nums;
    this.dur = opts.dur;
    this.render(true);
  }

  /** Ridisegna (fresh = nuovo step: anima i tasti premuti di nuovo). */
  render(fresh = false) {
    if (!this.kb.inner) return;
    this.ensure();
    this.root.classList.toggle('nonum', !this.nums);
    const t = this.dur ? Math.max(50, Math.min(170, this.dur * 0.4)) : 130;
    this.root.style.setProperty('--ht', `${t}ms`);
    const tap = this.dur ? Math.max(140, Math.min(320, this.dur * 0.7)) : 260;
    this.root.style.setProperty('--tap', `${tap}ms`);
    const H = this.kb.inner.clientHeight;
    const Z = Math.max(0, this.root.clientHeight - H);
    const wk = this.kb.wk || 40;
    for (const h of ['R', 'L']) this.renderHand(h, H, Z, wk, fresh);
  }

  keyX(m) {
    const k = this.kb.keys.get(m);
    if (!k) return null;
    return k.offsetLeft + k.offsetWidth / 2;
  }

  renderHand(h, H, Z, wk, fresh) {
    const hd = this.hands[h];
    const hideNums = () => hd.nums.forEach((n) => n && n.classList.remove('on'));
    const now = this.cur.filter((n) => n.hand === h && n.finger >= 1 && n.finger <= 5);
    if (!this.show[h]) { hd.el.hidden = true; hideNums(); return; }
    if (now.length) {
      this.last[h] = now.map((n) => ({ midi: n.midi, finger: n.finger }));
      this.lastAcc[h] = now.every((n) => n.accomp);
    }
    const ref = this.last[h];
    if (!ref) { hd.el.hidden = true; hideNums(); return; }

    // posizione orizzontale dei polpastrelli
    const known = new Map();
    for (const n of ref) {
      const x = this.keyX(n.midi);
      if (x != null && !known.has(n.finger)) known.set(n.finger, x);
    }
    if (!known.size) { hd.el.hidden = true; hideNums(); return; }
    hd.el.hidden = false;
    hd.el.classList.toggle('acc', this.lastAcc[h]);
    hd.el.classList.toggle('idle', !now.length);

    const dir = h === 'R' ? 1 : -1; // mano sinistra: pollice a destra (immagine specchiata)
    const xs = [];
    for (let f = 1; f <= 5; f++) {
      if (known.has(f)) { xs[f] = known.get(f); continue; }
      let lo = null, hi = null;
      for (let g = f - 1; g >= 1; g--) if (known.has(g)) { lo = g; break; }
      for (let g = f + 1; g <= 5; g++) if (known.has(g)) { hi = g; break; }
      if (lo && hi) {
        const a = known.get(lo), b = known.get(hi);
        xs[f] = a + (b - a) * (OFF[f] - OFF[lo]) / (OFF[hi] - OFF[lo]);
      } else if (lo) {
        xs[f] = known.get(lo) + dir * (OFF[f] - OFF[lo]) * wk;
      } else {
        xs[f] = known.get(hi) - dir * (OFF[hi] - OFF[f]) * wk;
      }
    }

    const down = new Map();
    now.forEach((n) => { if (!down.has(n.finger)) down.set(n.finger, n); });

    // scala e posizione della mano: nocche centrate sotto le dita 2-5, appena sotto la tastiera
    const s = (wk * 0.98) / KN_GAP;
    const sx = dir * s;
    const cx = (xs[2] + xs[3] + xs[4] + xs[5]) / 4;
    const K = H + Z * 0.04;
    const tx = cx - sx * KN_X;
    const ty = K - s * KN_Y;
    hd.el.style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) scale(${sx.toFixed(4)}, ${s.toFixed(4)})`;

    for (let f = 1; f <= 5; f++) {
      const el = hd.fingers[f];
      const thumb = f === 1;
      const n = down.get(f);
      const black = n ? this.kb.isBlackKey(n.midi) : false;
      // punta del dito (estremità) sullo schermo
      let tip;
      if (thumb) {
        // il pollice parte dal fondo del palmo: suona la parte bassa del tasto
        tip = n ? (black ? H * 0.4 : H * 0.74) : H * 0.82;
      } else {
        // le altre dita mantengono le proporzioni dell'illustrazione: la punta cade dove
        // arriva il dito appena curvo, quindi le dita lunghe suonano più in alto sul tasto
        const bxs = tx + sx * FING[f].base[0], bys = ty + s * FING[f].base[1];
        const reach = geo[f].L * s * (n ? NAT_K : NAT_K - 0.1);
        const dx = xs[f] - bxs;
        tip = bys - Math.sqrt(Math.max(0, reach * reach - dx * dx));
        const [lo, hi] = n ? (black ? [0.07, 0.55] : [0.08, 0.9]) : [0.2, 0.86];
        tip = Math.max(H * lo, Math.min(H * hi, tip));
      }
      // nelle coordinate dell'immagine
      const nx = (xs[f] - tx) / sx;
      const ny = (tip - ty) / s;
      const [bx, by] = FING[f].base;
      const vx = nx - bx, vy = ny - by;
      const k = Math.max(0.3, Math.min(thumb ? 1.5 : 1.2, Math.hypot(vx, vy) / geo[f].L));
      const a1 = heading(vx, vy);
      el.style.transform = `rotate(${a1.toFixed(2)}deg) scale(${thumb ? 1 : FING_W}, ${k.toFixed(3)}) rotate(${(-geo[f].head).toFixed(2)}deg)`;
      el.classList.toggle('down', !!n);
      if (n && fresh && !n.held) {
        el.classList.remove('tap');
        void el.offsetWidth;
        el.classList.add('tap');
      }
      // numero del dito sul tasto, davanti al polpastrello
      const num = hd.nums[f];
      num.classList.toggle('on', !!n);
      if (n && fresh && !n.held) {
        num.classList.remove('tap');
        void num.offsetWidth;
        num.classList.add('tap');
      }
      num.classList.toggle('acc', this.lastAcc[h]);
      num.style.left = `${xs[f]}px`;
      num.style.top = `${Math.max(23, tip - 4)}px`; // sempre dentro la tastiera
    }
  }
}
