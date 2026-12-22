// Espressione scritta nello spartito: dinamiche (pp, p, mf, f…), forcelle (crescendo/diminuendo)
// e pedale di risonanza. Letti dal MusicXML, poi usati dall'ascolto per l'intensità e la durata delle note.

const LEVEL = { pppp: 0.2, ppp: 0.26, pp: 0.33, p: 0.42, mp: 0.52, mf: 0.62, f: 0.74, ff: 0.86, fff: 0.94, ffff: 1 };
// segni d'attacco: accento sulla nota, poi eventuale nuovo livello
const ACCENT = { sf: null, sfz: null, sffz: null, fz: null, rf: null, rfz: null, sfp: 'p', sfpp: 'pp', fp: 'p', sfzp: 'p' };
const DEFAULT = 0.62; // mf

const txt = (el, sel) => el.querySelector(sel)?.textContent.trim() ?? '';

/**
 * Restituisce gli eventi in posizione {measure, offset (semibrevi dall'inizio della battuta)}:
 *  dyn: [{measure, offset, level}], acc: [{measure, offset}], wedge: [{measure, offset, type}],
 *  pedal: [{measure, offset, down: true|false}]
 */
export function readExpression(xml) {
  const out = { dyn: [], acc: [], wedge: [], pedal: [], tempo: [] };
  if (!xml) return out;
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) return out;
  const part = doc.querySelector('part');
  if (!part) return out;
  let div = 1;
  [...part.children].filter((e) => e.tagName === 'measure').forEach((m, mi) => {
    let pos = 0;
    const at = (el) => ({ measure: mi, offset: Math.max(0, pos + (+txt(el, ':scope > offset') || 0)) / div / 4 });
    const dynamics = (dEl, where) => {
      for (const d of dEl.children) {
        const k = d.tagName.toLowerCase();
        if (LEVEL[k] != null) out.dyn.push({ ...where, level: LEVEL[k] });
        else if (k in ACCENT) {
          out.acc.push({ ...where });
          if (ACCENT[k]) out.dyn.push({ ...where, level: LEVEL[ACCENT[k]] });
          else if (k === 'fp') out.dyn.push({ ...where, level: LEVEL.p });
        }
      }
    };
    for (const el of m.children) {
      const tag = el.tagName;
      if (tag === 'attributes') {
        const d = txt(el, 'divisions');
        if (d) div = +d || div;
      } else if (tag === 'note') {
        const nd = el.querySelector('notations > dynamics');
        if (nd) dynamics(nd, { measure: mi, offset: pos / div / 4 });
        const isChord = !!el.querySelector(':scope > chord');
        const isGrace = !!el.querySelector(':scope > grace');
        if (!isChord && !isGrace) pos += +txt(el, ':scope > duration') || 0;
      } else if (tag === 'backup') pos -= +txt(el, 'duration') || 0;
      else if (tag === 'forward') pos += +txt(el, 'duration') || 0;
      else if (tag === 'direction') {
        const where = at(el);
        el.querySelectorAll('direction-type > dynamics').forEach((d) => dynamics(d, where));
        el.querySelectorAll('direction-type > wedge').forEach((w) => {
          const t = w.getAttribute('type');
          if (t === 'crescendo' || t === 'diminuendo' || t === 'stop') out.wedge.push({ ...where, type: t });
        });
        el.querySelectorAll('direction-type > pedal').forEach((p) => {
          const t = p.getAttribute('type');
          if (t === 'start' || t === 'resume') out.pedal.push({ ...where, down: true });
          else if (t === 'stop' || t === 'discontinue') out.pedal.push({ ...where, down: false });
          else if (t === 'change') { out.pedal.push({ ...where, down: false }); out.pedal.push({ ...where, down: true }); }
        });
        // tempo: indicazione metronomica stampata (♩ = 69) oppure tempo di riproduzione nascosto
        const met = el.querySelector('direction-type > metronome');
        const mb = met && metronomeBpm(met);
        if (mb) out.tempo.push({ ...where, bpm: mb, printed: true });
        // <sound> senza segni grafici
        const s = el.querySelector(':scope > sound');
        if (s && s.hasAttribute('tempo') && +s.getAttribute('tempo') > 10) out.tempo.push({ ...where, bpm: +s.getAttribute('tempo'), printed: false });
        if (s) {
          if (!el.querySelector('direction-type > dynamics') && s.hasAttribute('dynamics')) {
            const v = +s.getAttribute('dynamics');
            if (v > 0) out.dyn.push({ ...where, level: Math.min(1, (v / 100) * 0.74) });
          }
          const dp = s.getAttribute('damper-pedal');
          if (dp && !el.querySelector('direction-type > pedal')) out.pedal.push({ ...where, down: dp === 'yes' || +dp > 0 });
        }
      }
    }
  });
  return out;
}

/** ♩ = 69, ♪ = 120, 𝅗𝅥. = 50… convertito in semiminime al minuto. */
function metronomeBpm(m) {
  const unit = m.querySelector('beat-unit')?.textContent.trim();
  const pm = parseFloat(m.querySelector('per-minute')?.textContent);
  const UNIT = { whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25, breve: 8 };
  if (!unit || !(pm > 0) || !UNIT[unit]) return null;
  const dots = m.querySelectorAll('beat-unit-dot').length;
  const bpm = pm * UNIT[unit] * (dots === 1 ? 1.5 : dots === 2 ? 1.75 : 1);
  return bpm > 10 && bpm < 500 ? bpm : null;
}

/**
 * Cambi di tempo nel corso del brano: [{t (semibrevi dall'inizio), bpm}].
 * Se lo spartito ha indicazioni metronomiche stampate valgono solo quelle: alcuni programmi
 * salvano tempi di riproduzione nascosti che non corrispondono a ciò che è scritto.
 */
export function tempoMap(e, mStart) {
  const list = e?.tempo || [];
  const printed = list.filter((x) => x.printed);
  const use = printed.length ? printed : list;
  return use.map((x) => ({ t: mStart(x.measure) + x.offset, bpm: x.bpm })).sort((a, b) => a.t - b.t);
}

export function hasExpression(e) {
  return !!e && (e.dyn.length + e.acc.length + e.wedge.length + e.pedal.length) > 0;
}

/**
 * Prepara le funzioni di consultazione nel tempo dello spartito (semibrevi dall'inizio).
 * mStart(m) = inizio della battuta m.
 */
export function buildExpression(e, mStart) {
  const T = (x) => mStart(x.measure) + x.offset;
  const dyn = e.dyn.map((x) => ({ t: T(x), level: x.level })).sort((a, b) => a.t - b.t);
  const acc = e.acc.map(T).sort((a, b) => a - b);
  const levelAt = (t) => {
    let l = null;
    for (const d of dyn) { if (d.t <= t + 1e-6) l = d.level; else break; }
    return l;
  };
  // forcelle: dal livello iniziale a quello della dinamica che segue (o ±1 gradino)
  const wedges = [];
  const ws = e.wedge.map((x) => ({ t: T(x), type: x.type })).sort((a, b) => a.t - b.t);
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    if (w.type === 'stop') continue;
    const stop = ws.slice(i + 1).find((x) => x.type === 'stop');
    const end = stop ? stop.t : w.t + 1;
    if (end <= w.t) continue;
    const from = levelAt(w.t) ?? DEFAULT;
    const next = dyn.find((d) => d.t >= end - 1e-6 && d.t <= end + 1);
    let to = next ? next.level : from + (w.type === 'crescendo' ? 0.12 : -0.12);
    if ((w.type === 'crescendo') !== (to > from)) to = from + (w.type === 'crescendo' ? 0.12 : -0.12);
    wedges.push({ a: w.t, b: end, from, to: Math.max(0.15, Math.min(1, to)) });
  }
  // pedale: intervalli in cui è abbassato
  const pedal = [];
  let down = null;
  e.pedal.map((x) => ({ t: T(x), down: x.down })).sort((a, b) => a.t - b.t || (a.down ? 1 : -1)).forEach((p) => {
    if (p.down && down == null) down = p.t;
    else if (!p.down && down != null) { if (p.t > down) pedal.push({ a: down, b: p.t }); down = null; }
  });
  if (down != null) pedal.push({ a: down, b: Infinity });
  const any = dyn.length || wedges.length || acc.length;
  return {
    hasDyn: !!any,
    hasPedal: pedal.length > 0,
    /** intensità (0..1) all'istante t */
    velocity(t) {
      for (const w of wedges) if (t >= w.a - 1e-6 && t < w.b - 1e-6) return w.from + (w.to - w.from) * ((t - w.a) / (w.b - w.a));
      let v = levelAt(t) ?? DEFAULT;
      if (acc.some((a) => Math.abs(a - t) < 1e-4)) v = Math.min(1, v + 0.16);
      return v;
    },
    /** nome della dinamica in vigore (per l'indicatore) */
    mark(t) {
      const l = levelAt(t);
      if (l == null) return '';
      return Object.keys(LEVEL).reduce((b, k) => (Math.abs(LEVEL[k] - l) < Math.abs(LEVEL[b] - l) ? k : b), 'mf');
    },
    /** fine del pedale abbassato all'istante t (null se il pedale è su) */
    pedalEnd(t) {
      for (const p of pedal) if (t >= p.a - 1e-6 && t < p.b - 1e-6) return p.b;
      return null;
    },
  };
}
