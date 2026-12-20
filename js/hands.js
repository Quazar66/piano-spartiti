// Mani del pianista disegnate sopra la tastiera: ogni dito si appoggia sul tasto
// che deve suonare secondo la diteggiatura, le altre dita restano sollevate
// nella posizione naturale della mano.

// Posizione naturale delle dita rispetto al pollice, in larghezze di tasto bianco
const OFF = [0, 0, 1.15, 2.1, 3.0, 3.85];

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
    for (const h of ['R', 'L']) {
      const el = document.createElement('div');
      el.className = `hand hand-${h}`;
      el.hidden = true;
      const palm = document.createElement('div');
      palm.className = 'palm';
      el.appendChild(palm);
      const fingers = [];
      for (let f = 1; f <= 5; f++) {
        const d = document.createElement('div');
        d.className = `fing f${f}`;
        const nail = document.createElement('span');
        nail.className = 'nail';
        nail.textContent = f;
        d.appendChild(nail);
        el.appendChild(d);
        fingers[f] = d;
      }
      this.root.appendChild(el);
      this.hands[h] = { el, palm, fingers };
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
    const t = this.dur ? Math.max(50, Math.min(160, this.dur * 0.4)) : 120;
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
    const now = this.cur.filter((n) => n.hand === h && n.finger >= 1 && n.finger <= 5);
    if (!this.show[h]) { hd.el.hidden = true; return; }
    if (now.length) {
      this.last[h] = now.map((n) => ({ midi: n.midi, finger: n.finger }));
      this.lastAcc[h] = now.every((n) => n.accomp);
    }
    const ref = this.last[h];
    if (!ref) { hd.el.hidden = true; return; }
    hd.el.hidden = false;
    hd.el.classList.toggle('acc', this.lastAcc[h]);
    hd.el.classList.toggle('idle', !now.length);

    // posizione delle dita che suonano
    const known = new Map();
    for (const n of ref) {
      const x = this.keyX(n.midi);
      if (x != null && !known.has(n.finger)) known.set(n.finger, { x, midi: n.midi });
    }
    if (!known.size) { hd.el.hidden = true; return; }
    const dir = h === 'R' ? 1 : -1; // mano sinistra: pollice a destra
    const xs = [];
    for (let f = 1; f <= 5; f++) {
      if (known.has(f)) { xs[f] = known.get(f).x; continue; }
      let lo = null, hi = null;
      for (let g = f - 1; g >= 1; g--) if (known.has(g)) { lo = g; break; }
      for (let g = f + 1; g <= 5; g++) if (known.has(g)) { hi = g; break; }
      if (lo && hi) {
        const a = known.get(lo).x, b = known.get(hi).x;
        xs[f] = a + (b - a) * (OFF[f] - OFF[lo]) / (OFF[hi] - OFF[lo]);
      } else if (lo) {
        xs[f] = known.get(lo).x + dir * (OFF[f] - OFF[lo]) * wk;
      } else {
        xs[f] = known.get(hi).x - dir * (OFF[hi] - OFF[f]) * wk;
      }
    }

    const down = new Map();
    now.forEach((n) => { if (!down.has(n.finger)) down.set(n.finger, n); });
    const knuckle = H + Z * 0.22;

    for (let f = 1; f <= 5; f++) {
      const el = hd.fingers[f];
      const thumb = f === 1;
      const w = wk * (thumb ? 0.7 : 0.6);
      const n = down.get(f);
      const black = n ? this.kb.isBlackKey(n.midi) : false;
      let tip;
      if (n) tip = black ? H * (thumb ? 0.47 : 0.4) : H * (thumb ? 0.8 : 0.72);
      else tip = H * (thumb ? 0.88 : 0.8); // dito sollevato, raccolto verso il palmo
      const base = thumb ? knuckle + Z * 0.45 : knuckle;
      el.style.left = `${xs[f] - w / 2}px`;
      el.style.width = `${w}px`;
      el.style.top = `${tip}px`;
      el.style.height = `${Math.max(w, base - tip + w * 0.6)}px`;
      el.classList.toggle('down', !!n);
      if (n) {
        // nuova pressione (non nota legata): piccolo colpo del dito
        if (fresh && !n.held) {
          el.classList.remove('tap');
          void el.offsetWidth;
          el.classList.add('tap');
        }
      }
    }

    // palmo sotto le dita
    const allX = xs.slice(1);
    const fw = wk * 0.6;
    const left = Math.min(...allX) - fw * 0.75;
    const right = Math.max(...allX) + fw * 0.75;
    const top = knuckle - fw * 0.4;
    hd.palm.style.left = `${left}px`;
    hd.palm.style.width = `${right - left}px`;
    hd.palm.style.top = `${top}px`;
    hd.palm.style.height = `${H + Z - top + 60}px`;
  }
}
