// Analisi armonica: riconosce l'accordo suonato in ogni battuta (o in ogni parte di battuta,
// se l'armonia cambia) a partire dalle note dello spartito, con nome italiano, tipo, rivolto
// e funzione di ogni nota.
//
// Metodo: per ogni "finestra" di tempo si pesano le note che suonano (quanto durano dentro la
// finestra, se attaccano lì o arrivano tenute da prima) e si confrontano le classi di altezza
// con un catalogo di accordi in tutte le 12 tonalità. La battuta si divide nei tempi del metro e
// una programmazione dinamica sceglie la divisione migliore (meno cambi possibile a parità di
// aderenza). Il basso (nota più grave) decide il rivolto e, a parità, la fondamentale.

const LETTERS = ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Si'];
const NAT = [0, 2, 4, 5, 7, 9, 11];
const ACC = { 0: '', 1: '♯', 2: '𝄪', '-1': '♭', '-2': '𝄫' };
const PC_FLAT = ['Do', 'Re♭', 'Re', 'Mi♭', 'Mi', 'Fa', 'Sol♭', 'Sol', 'La♭', 'La', 'Si♭', 'Si'];
const PC_SHARP = ['Do', 'Do♯', 'Re', 'Re♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'];

// Funzione di ogni intervallo dalla fondamentale: [nome, sigla breve, distanza in lettere]
const ROLE = {
  0: ['fondamentale', '1', 0],
  1: ['nona minore', '♭9', 1],
  2: ['nona', '9', 1],
  3: ['terza minore', '3', 2],
  4: ['terza maggiore', '3', 2],
  5: ['quarta', '4', 3],
  6: ['quinta diminuita', '♭5', 4],
  7: ['quinta', '5', 4],
  8: ['quinta aumentata', '♯5', 4],
  9: ['sesta', '6', 5],
  10: ['settima minore', '7', 6],
  11: ['settima maggiore', '7', 6],
};

// Catalogo. iv: intervalli; opt: intervalli che si possono omettere (la quinta giusta, come si fa
// spesso); cx: complessità (a parità di note si preferisce l'accordo più semplice).
const TYPES = [
  { id: 'maj', iv: [0, 4, 7], opt: [7], name: 'maggiore', sym: '', cx: 0 },
  { id: 'min', iv: [0, 3, 7], opt: [7], name: 'minore', sym: 'm', cx: 0 },
  { id: 'dim', iv: [0, 3, 6], name: 'diminuito', sym: 'dim', cx: 0.03 },
  { id: 'aug', iv: [0, 4, 8], name: 'aumentato', sym: 'aum', cx: 0.05 },
  { id: 'sus4', iv: [0, 5, 7], name: 'sospeso di quarta', sym: 'sus4', cx: 0.1 },
  { id: 'sus2', iv: [0, 2, 7], name: 'sospeso di seconda', sym: 'sus2', cx: 0.12, roles: { 2: ['seconda', '2', 1] } },
  { id: '7', iv: [0, 4, 7, 10], opt: [7], name: 'settima di dominante', sym: '7', cx: 0.04 },
  { id: 'maj7', iv: [0, 4, 7, 11], opt: [7], name: 'settima maggiore', sym: 'maj7', cx: 0.05 },
  { id: 'm7', iv: [0, 3, 7, 10], opt: [7], name: 'minore settima', sym: 'm7', cx: 0.04 },
  { id: 'mmaj7', iv: [0, 3, 7, 11], opt: [7], name: 'minore con settima maggiore', sym: 'm(maj7)', cx: 0.09 },
  { id: 'm7b5', iv: [0, 3, 6, 10], name: 'semidiminuito (minore settima con quinta diminuita)', sym: 'm7(♭5)', cx: 0.05 },
  { id: 'dim7', iv: [0, 3, 6, 9], name: 'settima diminuita', sym: 'dim7', cx: 0.05, roles: { 9: ['settima diminuita', '7', 6] } },
  { id: '6', iv: [0, 4, 7, 9], opt: [7], name: 'sesta', sym: '6', cx: 0.07 },
  { id: 'm6', iv: [0, 3, 7, 9], opt: [7], name: 'minore sesta', sym: 'm6', cx: 0.08 },
  { id: '7sus4', iv: [0, 5, 7, 10], opt: [7], name: 'settima sospesa di quarta', sym: '7sus4', cx: 0.08 },
  { id: 'aug7', iv: [0, 4, 8, 10], name: 'settima aumentata', sym: '7(♯5)', cx: 0.1 },
  { id: 'add9', iv: [0, 4, 7, 2], opt: [7], name: 'maggiore con nona aggiunta', sym: 'add9', cx: 0.09 },
  { id: 'madd9', iv: [0, 3, 7, 2], opt: [7], name: 'minore con nona aggiunta', sym: 'm(add9)', cx: 0.1 },
  { id: '9', iv: [0, 4, 7, 10, 2], opt: [7], name: 'nona di dominante', sym: '9', cx: 0.12 },
  { id: 'maj9', iv: [0, 4, 7, 11, 2], opt: [7], name: 'nona maggiore', sym: 'maj9', cx: 0.14 },
  { id: 'm9', iv: [0, 3, 7, 10, 2], opt: [7], name: 'minore nona', sym: 'm9', cx: 0.13 },
  { id: '7b9', iv: [0, 4, 7, 10, 1], opt: [7], name: 'settima con nona minore', sym: '7(♭9)', cx: 0.13 },
  { id: '69', iv: [0, 4, 7, 9, 2], opt: [7], name: 'sesta e nona', sym: '6(9)', cx: 0.13 },
  { id: '5', iv: [0, 7], name: 'bicordo di quinta (senza terza)', sym: '5', cx: 0.2 },
];

const mod = (x) => ((x % 12) + 12) % 12;
const EPS = 1e-6;

function roleOf(type, iv) {
  return (type.roles && type.roles[iv]) || ROLE[iv];
}

/** "Si♭" -> { letter: 6, acc: -1 } */
function parseName(name) {
  const m = String(name || '').match(/^(Do|Re|Mi|Fa|Sol|La|Si)(.*)$/);
  if (!m) return null;
  const letter = LETTERS.indexOf(m[1]);
  const a = m[2];
  const acc = a === '♯' ? 1 : a === '♭' ? -1 : a === '𝄪' ? 2 : a === '𝄫' ? -2 : 0;
  return { letter, acc };
}

/** Nome della nota a distanza iv (semitoni) e k lettere dalla fondamentale scritta rootName. */
function spellFrom(rootName, rootPc, iv, k, flats) {
  const r = parseName(rootName);
  const pc = mod(rootPc + iv);
  if (!r) return (flats ? PC_FLAT : PC_SHARP)[pc];
  const L = (r.letter + k) % 7;
  let d = pc - NAT[L];
  if (d > 6) d -= 12;
  if (d < -6) d += 12;
  if (Math.abs(d) > 2) return (flats ? PC_FLAT : PC_SHARP)[pc];
  return LETTERS[L] + ACC[d];
}

/** Miglior accordo per un profilo di pesi (12 classi) e un basso (classe o -1). */
function bestChord(w, bassPc, names, flats) {
  let tot = 0;
  for (let i = 0; i < 12; i++) tot += w[i];
  if (tot < EPS) return null;
  const present = [];
  for (let i = 0; i < 12; i++) if (w[i] > EPS) present.push(i);
  if (present.length === 1) {
    const pc = present[0];
    return { single: true, root: pc, rootName: names[pc] || (flats ? PC_FLAT : PC_SHARP)[pc], fit: 0.35 };
  }
  let best = null;
  for (let r = 0; r < 12; r++) {
    if (w[r] < tot * 0.1) continue; // la fondamentale deve suonare e avere un certo peso
    for (const T of TYPES) {
      let cover = 0, missing = 0, misW = 0;
      for (const iv of T.iv) {
        const x = w[mod(r + iv)];
        cover += x;
        // le note "di colore" (nona, sesta aggiunta) devono pesare davvero: una nota di passaggio
        // breve non trasforma Do minore in Do minore con nona
        const ext = T.iv.length > 3 && (iv === 1 || iv === 2 || (iv === 9 && T.id !== 'dim7'));
        if (x < tot * (ext ? 0.12 : 0.04)) {
          if (T.opt && T.opt.includes(iv)) misW += 0.05;
          else { missing++; misW += 0.3; }
        }
      }
      if (missing) continue; // tutte le note caratteristiche devono suonare
      // bicordo "senza terza" solo se la terza davvero non c'è
      if (T.id === '5' && (w[mod(r + 3)] > 0 || w[mod(r + 4)] > 0)) continue;
      const outside = tot - cover;
      let s = (cover - 1.6 * outside) / tot - misW - T.cx;
      if (bassPc === r) s += 0.06;
      else if (bassPc >= 0 && !T.iv.some((iv) => mod(r + iv) === bassPc)) s -= 0.05; // basso estraneo
      if (!best || s > best.fit + EPS) best = { type: T, root: r, fit: s };
    }
  }
  if (!best) return null;
  best.rootName = names[best.root] || (flats ? PC_FLAT : PC_SHARP)[best.root];
  return best;
}

/** Descrizione completa dell'accordo trovato. */
function describe(ch, bassPc, bassName, names, flats) {
  if (ch.single) {
    return { root: ch.root, name: ch.rootName, full: `${ch.rootName} (nota sola, senza accordo)`, sym: ch.rootName, single: true, tones: [{ pc: ch.root, name: ch.rootName, role: 'nota', short: '1' }] };
  }
  const T = ch.type;
  const tones = T.iv.map((iv) => {
    const [role, short, k] = roleOf(T, iv);
    const pc = mod(ch.root + iv);
    // il nome scritto sullo spartito se è coerente (es. Mi♭ e non Re♯ come terza di Do minore)
    const written = names[pc] && spellMatches(ch.rootName, iv, k, names[pc]) ? names[pc] : null;
    return { pc, iv, role, short, name: written || spellFrom(ch.rootName, ch.root, iv, k, flats) };
  });
  let inv = 'stato fondamentale', invN = 0, slash = '';
  if (bassPc >= 0 && bassPc !== ch.root) {
    const t = tones.find((x) => x.pc === bassPc);
    if (t) {
      if (t.iv === 3 || t.iv === 4) { inv = 'primo rivolto (terza al basso)'; invN = 1; }
      else if (t.iv >= 6 && t.iv <= 8) { inv = 'secondo rivolto (quinta al basso)'; invN = 2; }
      else if (t.iv === 10 || t.iv === 11 || (T.id === 'dim7' && t.iv === 9)) { inv = 'terzo rivolto (settima al basso)'; invN = 3; }
      else { inv = `con la ${t.role} al basso`; invN = 4; }
      slash = '/' + t.name;
    } else {
      inv = `con ${bassName} al basso (nota estranea all'accordo)`;
      slash = '/' + bassName;
    }
  }
  const name = ch.rootName + (T.id === 'maj' ? ' maggiore' : ' ' + T.name);
  return { root: ch.root, type: T.id, name, inv, invN, sym: ch.rootName + T.sym + slash, full: `${name}${invN || slash ? ', ' + inv : ''}`, tones, missing: [] };
}

function spellMatches(rootName, iv, k, name) {
  const r = parseName(rootName), n = parseName(name);
  return !!(r && n && (r.letter + k) % 7 === n.letter);
}

/**
 * Analizza lo spartito.
 * notes: [{ t, end, midi, name, hand }] (tempi in semibrevi, istanti dello spartito)
 * measures: [{ start, len, num, den }]
 * flats: true se l'armatura ha bemolli (per scrivere le note non presenti)
 * Restituisce i segmenti [{ m, t0, t1, chord, voicing, extra, arpeggio }]
 */
export function analyzeHarmony(notes, measures, flats = false) {
  const sorted = notes.slice().sort((a, b) => a.t - b.t || a.midi - b.midi);
  const segs = [];
  let lo = 0;
  measures.forEach((M, m) => {
    const len = M.len;
    if (!(len > EPS)) return;
    // tempi del metro (6/8, 9/8, 12/8: a gruppi di tre crome)
    let beat = M.den ? 1 / M.den : 0.25;
    if (M.den === 8 && M.num % 3 === 0 && M.num > 3) beat = 3 / 8;
    let U = Math.max(1, Math.round(len / beat));
    if (U > 8) U = Math.ceil(U / 2);
    const u = len / U;
    const a0 = M.start, a1 = M.start + len;
    while (lo < sorted.length && sorted[lo].end <= a0 + EPS) lo++;
    const inM = [];
    for (let i = lo; i < sorted.length && sorted[i].t < a1 - EPS; i++) if (sorted[i].end > a0 + EPS) inM.push(sorted[i]);
    if (!inM.length) { segs.push({ m, t0: a0, t1: a1, chord: null, rest: true }); return; }
    const names = {};
    const win = (i, j) => {
      const a = a0 + i * u, b = a0 + j * u;
      const w = new Float64Array(12);
      let bass = null;
      // quante volte ogni nota attacca nella finestra: le figure ripetute (arpeggi, terzine
      // d'accompagnamento) sono accordo, non passaggio
      const reps = new Array(12).fill(0);
      for (const n of inM) if (n.t >= a - EPS && n.t < b - EPS) reps[mod(n.midi)]++;
      for (const n of inM) {
        const ov = Math.min(n.end, b) - Math.max(n.t, a);
        if (ov <= EPS) continue;
        const attacked = n.t >= a - EPS;
        // note brevi fuori dal tempo (passaggio, volta) pesano meno
        const short = (n.end - n.t) < u * 0.5 - EPS;
        const offBeat = Math.abs(((n.t - a0) / u) - Math.round((n.t - a0) / u)) > 0.01;
        // l'accompagnamento tenuto (sinistra) conta quasi come se fosse ribattuto; la melodia pesa
        // di più quando attacca sull'inizio della finestra (le altre spesso sono di passaggio)
        const L = n.hand === 'L';
        const held = attacked ? 1 : L ? 0.85 : 0.6;
        const metric = L || n.t <= a + EPS ? 1 : 0.8;
        const lone = reps[mod(n.midi)] < 2;
        w[mod(n.midi)] += ov * held * (L ? 1.15 : 1) * (lone ? metric * (short ? 0.5 : 1) * (offBeat ? 0.7 : 1) : 1);
        if (!names[mod(n.midi)]) names[mod(n.midi)] = n.name;
        // basso: la nota più grave che suona all'inizio della finestra (o che arriva per prima)
        const early = n.t <= a + u * 0.5 + EPS;
        if (early && (!bass || n.midi < bass.midi)) bass = n;
      }
      if (!bass) for (const n of inM) if (Math.min(n.end, b) - Math.max(n.t, a) > EPS && (!bass || n.midi < bass.midi)) bass = n;
      const bp = bass ? mod(bass.midi) : -1;
      const ch = bestChord(w, bp, names, flats);
      // poche note diverse (due suoni) dicono poco: meno fiducia, così non si spezza la battuta per un bicordo
      if (ch && !ch.single) {
        let k = 0;
        for (let p = 0; p < 12; p++) if (w[p] > 1e-9) k++;
        if (k < 3) ch.fit -= 0.2;
      }
      // il basso cambia dentro la finestra (nuova nota grave lunga): di solito cambia l'accordo
      if (ch && bass) {
        const later = inM.filter((n) => n.t > a + EPS && n.t < b - EPS && n.end - n.t >= u - EPS && n.midi < bass.midi + 5 && mod(n.midi) !== mod(bass.midi));
        if (later.length) ch.fit -= 0.15;
      }
      const heldBass = !!(bass && bass.t < a - EPS);
      return { a, b, ch, bass, heldBass };
    };
    // programmazione dinamica sulle unità della battuta
    const best = new Array(U + 1).fill(-Infinity), from = new Array(U + 1).fill(0), wins = {};
    best[0] = 0;
    for (let j = 1; j <= U; j++) {
      for (let i = 0; i < j; i++) {
        const key = i + ':' + j;
        const W = wins[key] || (wins[key] = win(i, j));
        const fit = W.ch ? W.ch.fit : -0.5;
        // ogni cambio d'accordo costa; di più se il basso è ancora quello di prima (nota tenuta)
        const v = best[i] + fit * (j - i) - 0.5 - (i > 0 && W.heldBass ? 0.3 : 0);
        if (v > best[j]) { best[j] = v; from[j] = i; }
      }
    }
    const parts = [];
    for (let j = U; j > 0; j = from[j]) parts.unshift([from[j], j]);
    // due parti consecutive con lo stesso accordo (stessa fondamentale e tipo): si uniscono
    const merged = [];
    for (const [i, j] of parts) {
      const W = wins[i + ':' + j];
      const prev = merged[merged.length - 1];
      if (prev && W.ch && prev.ch && W.ch.root === prev.ch.root && !W.ch.single && !prev.ch.single) {
        if (W.ch.type === prev.ch.type) { prev.j = j; continue; }
        // stesso accordo con una nota di colore in più (Do minore -> Do minore con nona): resta uno
        const simpler = colorOnly(prev.ch.type, W.ch.type) ? prev.ch : colorOnly(W.ch.type, prev.ch.type) ? W.ch : null;
        if (simpler) { prev.ch = simpler; prev.j = j; continue; }
      }
      merged.push({ i, j, ch: W.ch, bass: W.bass });
    }
    for (const p of merged) {
      const t0 = a0 + p.i * u, t1 = a0 + p.j * u;
      const inS = inM.filter((n) => Math.min(n.end, t1) - Math.max(n.t, t0) > EPS);
      if (!p.ch || p.ch.fit < -0.15) { segs.push({ m, t0, t1, chord: null, notes: inS }); continue; }
      const bassName = p.bass ? p.bass.name : '';
      const chord = describe(p.ch, p.bass ? mod(p.bass.midi) : -1, bassName, names, flats);
      const tonePcs = new Set(chord.tones.map((x) => x.pc));
      // note estranee (di passaggio, di volta, appoggiature...)
      const extra = [...new Set(inS.filter((n) => !tonePcs.has(mod(n.midi))).map((n) => n.name))];
      // come viene suonato: le note che suonano insieme all'attacco (o subito dopo)
      const att = inS.filter((n) => n.t <= t0 + EPS || n.t < t0 + (t1 - t0) * 0.26);
      const voicing = (att.length ? att : inS).slice().sort((a, b) => a.midi - b.midi)
        .filter((n, k, arr) => k === 0 || n.midi !== arr[k - 1].midi);
      // arpeggio: nessun istante con almeno 3 note dell'accordo attaccate insieme
      const byT = new Map();
      inS.forEach((n) => { if (tonePcs.has(mod(n.midi)) && n.t >= t0 - EPS) byT.set(n.t.toFixed(4), (byT.get(n.t.toFixed(4)) || 0) + 1); });
      const maxTog = Math.max(0, ...byT.values());
      const arpeggio = maxTog < 3 && inS.length >= 3 && !chord.single;
      // accordo arpeggiato: le note dell'accordo nell'ordine in cui arrivano
      const arp = arpeggio ? inS.filter((n) => tonePcs.has(mod(n.midi))).sort((a, b) => a.t - b.t || a.midi - b.midi)
        .filter((n, k, arr) => arr.findIndex((x) => x.midi === n.midi) === k) : null;
      segs.push({ m, t0, t1, chord, extra, voicing: arp || voicing, arpeggio, notes: inS });
    }
  });
  return segs;
}

/** true se B è A con in più solo note di colore (nona, sesta aggiunta). */
function colorOnly(A, B) {
  const a = new Set(A.iv), extra = B.iv.filter((x) => !a.has(x));
  return extra.length > 0 && A.iv.every((x) => B.iv.includes(x) || (A.opt || []).includes(x)) && extra.every((x) => x === 1 || x === 2 || x === 9);
}

/** Funzione (fondamentale, terza...) di una nota midi nell'accordo. */
export function roleInChord(chord, midi) {
  if (!chord) return null;
  return chord.tones.find((t) => t.pc === mod(midi)) || null;
}
