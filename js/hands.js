// Mani del pianista disegnate sopra la tastiera, viste dall'alto: dorso con le
// nocche, pollice laterale, dita affusolate con unghie e pieghe delle falangi.
// Ogni dito si appoggia sul tasto indicato dalla diteggiatura; le dita partono
// dalle nocche e si aprono a ventaglio quando la mano si allarga.

// Posizione naturale dei polpastrelli rispetto al pollice, in larghezze di tasto bianco
const OFF = [0, 0, 1.15, 2.1, 3.0, 3.85];
// Larghezza delle dita rispetto al tasto bianco (1 = pollice … 5 = mignolo)
const WID = [0, 0.68, 0.52, 0.54, 0.51, 0.45];
// Arretramento delle nocche (la nocca del medio è la più avanzata)
const KNUCKLE_FWD = [0, 0, 0.12, 0.18, 0.12, 0];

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
      const fingers = [];
      // le dita stanno sotto il dorso: le basi spariscono sotto le nocche
      for (let f = 1; f <= 5; f++) {
        const d = mk(`fing f${f}`, el);
        mk('fbody', d);
        fingers[f] = d;
      }
      const palm = mk('palm', el);
      const knuckles = [];
      for (let f = 2; f <= 5; f++) knuckles[f] = mk('kn', palm);
      const thenar = mk('thenar', el);
      const nums = [];
      for (let f = 1; f <= 5; f++) {
        const n = mk('num', this.root);
        n.textContent = f;
        n.dataset.hand = h;
        nums[f] = n;
      }
      this.hands[h] = { el, palm, thenar, fingers, knuckles, nums };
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

    const dir = h === 'R' ? 1 : -1; // mano sinistra: pollice a destra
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

    // dorso: le nocche restano compatte, centrate sotto le dita 2-5
    const kn = wk * 0.64; // distanza tra le nocche
    const cx = (xs[2] + xs[3] + xs[4] + xs[5]) / 4;
    const K = H + Z * 0.48; // linea delle nocche
    const kx = [], ky = [];
    for (let f = 2; f <= 5; f++) {
      kx[f] = cx + dir * (f - 3.5) * kn;
      ky[f] = K - KNUCKLE_FWD[f] * kn;
    }
    // attacco del pollice: in basso, sul lato esterno del dorso
    kx[1] = cx - dir * 2.05 * kn;
    ky[1] = K + Math.max(Z * 0.55, kn * 0.9);

    for (let f = 1; f <= 5; f++) {
      const el = hd.fingers[f];
      const thumb = f === 1;
      const w = wk * WID[f];
      const n = down.get(f);
      const black = n ? this.kb.isBlackKey(n.midi) : false;
      let tip;
      if (n) tip = black ? H * (thumb ? 0.46 : 0.4) : H * (thumb ? 0.8 : 0.72);
      else tip = H * (thumb ? 0.88 : 0.81); // dito sollevato, raccolto verso il palmo
      // il dito ruota attorno al polpastrello per raggiungere la sua nocca
      const ox = xs[f], oy = tip + w / 2;
      const dx = kx[f] - ox, dy = ky[f] - oy;
      const L = Math.max(w, Math.hypot(dx, dy));
      const ang = Math.atan2(-dx, dy);
      el.style.setProperty('--w', `${w}px`);
      el.style.left = `${ox - w / 2}px`;
      el.style.top = `${tip}px`;
      el.style.width = `${w}px`;
      el.style.height = `${L + w * (thumb ? 0.4 : 0.9)}px`;
      el.style.transform = `rotate(${ang}rad)`;
      el.classList.toggle('down', !!n);
      if (n && fresh && !n.held) {
        el.classList.remove('tap');
        void el.offsetWidth;
        el.classList.add('tap');
      }
      // numero del dito sul tasto, davanti al polpastrello
      const num = hd.nums[f];
      num.classList.toggle('on', !!n);
      num.classList.toggle('acc', this.lastAcc[h]);
      num.style.left = `${ox}px`;
      num.style.top = `${tip - 4}px`;
    }

    // dorso della mano
    const left = Math.min(kx[2], kx[5]) - kn * 0.62;
    const right = Math.max(kx[2], kx[5]) + kn * 0.62;
    const top = Math.min(ky[2], ky[3], ky[4], ky[5]) - kn * 0.42;
    const pw = right - left;
    hd.palm.style.left = `${left}px`;
    hd.palm.style.width = `${pw}px`;
    hd.palm.style.top = `${top}px`;
    hd.palm.style.height = `${H + Z - top + 80}px`;
    hd.palm.style.setProperty('--kn', `${kn}px`);
    for (let f = 2; f <= 5; f++) {
      const k = hd.knuckles[f];
      k.style.left = `${kx[f] - left - kn * 0.38}px`;
      k.style.top = `${ky[f] - top - kn * 0.2}px`;
      k.style.width = `${kn * 0.76}px`;
      k.style.height = `${kn * 0.5}px`;
    }
    // eminenza tenar: raccorda il pollice al dorso
    const tw = kn * 1.25;
    const tx = dir === 1 ? left - tw * 0.3 : right - tw * 0.7;
    hd.thenar.style.left = `${tx}px`;
    hd.thenar.style.width = `${tw}px`;
    hd.thenar.style.top = `${K + kn * 0.25}px`;
    hd.thenar.style.height = `${kn * 2.4}px`;
    hd.thenar.style.transform = `rotate(${-dir * 24}deg)`;
  }
}
