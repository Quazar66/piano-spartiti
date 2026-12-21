// Tastiera di pianoforte disegnata in HTML, con evidenziazione e diteggiatura.
import { isBlack } from './fingering.js';

const WHITE_NAMES = { 0: 'Do', 2: 'Re', 4: 'Mi', 5: 'Fa', 7: 'Sol', 9: 'La', 11: 'Si' };

export class Keyboard {
  constructor(container, onPress, onRelease) {
    this.el = container;
    this.onPress = onPress;
    this.onRelease = onRelease;
    this.keys = new Map();
    this.lo = 48;
    this.hi = 84;
    this.showNames = true;
    this.wk = 40;
    this.onLayout = null;
    this.build();
    window.addEventListener('resize', () => this.layout());
  }

  setRange(lo, hi) {
    // estende a ottave intere, minimo 2 ottave
    lo = Math.max(21, Math.floor(lo / 12) * 12);
    hi = Math.min(108, Math.ceil((hi + 1) / 12) * 12);
    if (hi - lo < 24) { lo = Math.max(21, lo - 6); hi = Math.min(108, lo + 24); lo = Math.floor(lo / 12) * 12; }
    this.lo = lo; this.hi = hi;
    this.build();
  }

  build() {
    this.el.innerHTML = '';
    this.inner = document.createElement('div');
    this.inner.className = 'kb-inner';
    this.el.appendChild(this.inner);
    this.keys.clear();
    for (let m = this.lo; m <= this.hi; m++) {
      const k = document.createElement('div');
      const black = isBlack(m);
      k.className = 'key ' + (black ? 'black' : 'white');
      k.dataset.midi = m;
      if (!black) {
        const lab = document.createElement('span');
        lab.className = 'lab';
        const pc = m % 12;
        lab.innerHTML = WHITE_NAMES[pc] + (pc === 0 ? `<small>${Math.floor(m / 12) - 1}</small>` : '');
        k.appendChild(lab);
      }
      const badge = document.createElement('span');
      badge.className = 'finger';
      k.appendChild(badge);
      k.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        k.setPointerCapture?.(e.pointerId);
        k.classList.add('pressed');
        this.onPress?.(m);
      });
      const up = () => { if (k.classList.contains('pressed')) { k.classList.remove('pressed'); this.onRelease?.(m); } };
      k.addEventListener('pointerup', up);
      k.addEventListener('pointercancel', up);
      k.addEventListener('pointerleave', up);
      this.inner.appendChild(k);
      this.keys.set(m, k);
    }
    this.layout();
  }

  layout() {
    const whites = [...this.keys.keys()].filter((m) => !isBlack(m)).length;
    const avail = this.el.clientWidth || window.innerWidth;
    const wk = Math.max(30, avail / whites);
    const bk = wk * 0.62;
    this.wk = wk;
    this.inner.style.width = `${wk * whites}px`;
    let wi = 0;
    for (const [m, k] of this.keys) {
      if (isBlack(m)) {
        k.style.left = `${wi * wk - bk / 2}px`;
        k.style.width = `${bk}px`;
      } else {
        k.style.left = `${wi * wk}px`;
        k.style.width = `${wk}px`;
        wi++;
      }
    }
    this.onLayout?.();
  }

  isBlackKey(m) { return isBlack(m); }

  clear() {
    for (const k of this.keys.values()) {
      k.classList.remove('hl-R', 'hl-L', 'acc');
      k.querySelector('.finger').textContent = '';
    }
  }

  /** hand: 'R' | 'L'; accomp: suonata dall'app */
  highlight(midi, hand, finger, accomp = false) {
    const k = this.keys.get(midi);
    if (!k) return;
    k.classList.add(hand === 'L' ? 'hl-L' : 'hl-R');
    if (accomp) k.classList.add('acc');
    if (finger) k.querySelector('.finger').textContent = finger;
  }

  /** Pressione del tasto: breve abbassamento, visibile anche quando la nota si ripete. */
  strike(midi, ms = 200) {
    const k = this.keys.get(midi);
    if (!k) return;
    k.style.setProperty('--strike', `${ms}ms`);
    k.classList.remove('strike');
    void k.offsetWidth;
    k.classList.add('strike');
    clearTimeout(k._st);
    k._st = setTimeout(() => k.classList.remove('strike'), ms + 30);
  }

  /** Lampeggio di esito: 'ok' (verde) | 'bad' (rosso) | 'hit' (neutro) */
  flash(midi, kind) {
    const k = this.keys.get(midi);
    if (!k) return;
    const cls = 'flash-' + kind;
    k.classList.remove('flash-ok', 'flash-bad', 'flash-hit');
    void k.offsetWidth;
    k.classList.add(cls);
    clearTimeout(k._ft);
    k._ft = setTimeout(() => k.classList.remove(cls), kind === 'hit' ? 250 : 700);
  }

  /** Richiamo visivo sui tasti da suonare (dopo un errore). */
  pulse(midis) {
    midis.forEach((m) => {
      const k = this.keys.get(m);
      if (!k) return;
      k.classList.remove('pulse');
      void k.offsetWidth;
      k.classList.add('pulse');
      clearTimeout(k._pt);
      k._pt = setTimeout(() => k.classList.remove('pulse'), 1300);
    });
  }

  /** Scorre la tastiera per mostrare le note indicate. */
  reveal(midis) {
    if (!midis.length) return;
    const ks = midis.map((m) => this.keys.get(m)).filter(Boolean);
    if (!ks.length) return;
    const left = Math.min(...ks.map((k) => k.offsetLeft));
    const right = Math.max(...ks.map((k) => k.offsetLeft + k.offsetWidth));
    const view = this.el;
    if (left < view.scrollLeft || right > view.scrollLeft + view.clientWidth) {
      view.scrollTo({ left: Math.max(0, (left + right) / 2 - view.clientWidth / 2), behavior: 'smooth' });
    }
  }
}
