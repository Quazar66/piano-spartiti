// Sigle degli accordi (es. "Am7", "E7(#5)", "Bm7(b5)", "C²", "Mim7", "Sol7/Si")
// lette dallo spartito MusicXML e tradotte in note per la mano sinistra.
//  - <harmony> (sigle strutturate di MusicXML)
//  - <direction><words> il cui testo è una sigla completa (notazione anglosassone o italiana)

const LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SOLFEGE = { do: 0, re: 2, mi: 4, fa: 5, sol: 7, la: 9, si: 11 };
const PC_NAMES = ['Do', 'Do♯', 'Re', 'Mi♭', 'Mi', 'Fa', 'Fa♯', 'Sol', 'La♭', 'La', 'Si♭', 'Si'];

// ---------------------------------------------------------------------------
// Lettura della sigla scritta
// ---------------------------------------------------------------------------
const ROOT_SOL = /^(do|re|mi|fa|sol|la|si)(##|#|♯|bb|b|♭|x)?/i;
const ROOT_LET = /^([A-G])(##|#|♯|bb|b|♭|x)?/i;

function readRoot(s, letterOnly) {
  const m = (!letterOnly && s.match(ROOT_SOL)) || s.match(ROOT_LET);
  if (!m) return null;
  const r = m[1];
  // una sola lettera minuscola (es. "a") non è una sigla
  if (r.length === 1 && r !== r.toUpperCase()) return null;
  // sillabe: prima lettera maiuscola o tutto maiuscolo (Do, DO)
  if (r.length > 1 && r[0] !== r[0].toUpperCase()) return null;
  let pc = r.length === 1 ? LETTER[r.toUpperCase()] : SOLFEGE[r.toLowerCase()];
  const acc = m[2] || '';
  if (acc === '#' || acc === '♯') pc += 1;
  else if (acc === '##' || acc === 'x') pc += 2;
  else if (acc === 'b' || acc === '♭') pc -= 1;
  else if (acc === 'bb') pc -= 2;
  return { pc: (pc + 12) % 12, len: m[0].length };
}

const SUP = { '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '¹': '1', '⁰': '0' };

/**
 * Interpreta una sigla. Restituisce {root, bass, iv: [intervalli in semitoni], name} oppure null
 * se il testo non è (interamente) una sigla d'accordo.
 */
export function parseChordName(text) {
  // "Fa…" può essere il Fa italiano o la F inglese seguita da altro (es. "Faug"): prova entrambe
  return parseWith(text, false) || parseWith(text, true);
}

function parseWith(text, letterOnly) {
  if (!text) return null;
  let t = String(text).trim();
  if (!t || t.length > 24) return null;
  if (/^(n\.?\s?c\.?|nc)$/i.test(t)) return null;
  t = t.replace(/[²³⁴⁵⁶⁷⁸⁹¹⁰]/g, (c) => SUP[c]).replace(/[–−]/g, '-').replace(/\s+/g, '');
  const r = readRoot(t, letterOnly);
  if (!r) return null;
  let s = t.slice(r.len);
  // basso: "/E", "/Mi", "/Si♭"
  let bass = null;
  const sl = s.lastIndexOf('/');
  if (sl >= 0) {
    const b = readRoot(s.slice(sl + 1));
    if (b && b.len === s.length - sl - 1) { bass = b.pc; s = s.slice(0, sl); }
  }
  s = s.replace(/[()[\],]/g, '');

  let third = 4, fifth = 7, seventh = null, sus = null, power = false;
  const add = new Set();
  const take = (re) => { const m = s.match(re); if (m) { s = s.slice(m[0].length); return m; } return null; };
  let maj = false, min = false, dim = false, aug = false, half = false;
  if (take(/^(maj|Maj|MAJ|ma|Ma|MA|Δ|M(?![a-z]))/)) maj = true;
  else if (take(/^(min|mi(?!n)|m(?!aj)|-)/)) min = true;
  else if (take(/^(dim|°|o(?=7))/)) dim = true;
  else if (take(/^(aug|\+)/)) aug = true;
  else if (take(/^ø/)) half = true;
  // "mMaj7", "m(maj7)", "-Δ7"
  if (min && take(/^(maj|Maj|MAJ|Δ|M)/)) maj = true;
  const num = take(/^(6\/9|69|13|11|9|7|6|5|4|2)/);
  let n = num ? num[1] : '';
  if (dim) { third = 3; fifth = 6; }
  if (aug) fifth = 8;
  if (min) third = 3;
  if (half) { third = 3; fifth = 6; seventh = 10; }
  const sev = () => (maj ? 11 : dim ? 9 : 10);
  switch (n) {
    case '5': power = true; break;
    case '2': add.add(2); break;
    case '4': sus = 5; break;
    case '6': add.add(9); break;
    case '6/9': case '69': add.add(9); add.add(14); break;
    case '7': seventh = sev(); break;
    case '9': seventh = sev(); add.add(14); break;
    case '11': seventh = sev(); add.add(14); add.add(17); break;
    case '13': seventh = sev(); add.add(14); add.add(21); break;
    default: if (maj && !min) { /* "Cmaj" = maggiore */ }
  }
  // modificatori successivi, in qualsiasi ordine
  let guard = 0;
  while (s && guard++ < 10) {
    let m;
    if ((m = take(/^(b|♭|-)(5|9|13)/))) {
      const v = m[2];
      if (v === '5') fifth = 6; else if (v === '9') add.add(13); else add.add(20);
      if (!seventh && v !== '5') seventh = 10;
    } else if ((m = take(/^(#|♯|\+)(5|9|11)/))) {
      const v = m[2];
      if (v === '5') fifth = 8; else if (v === '9') add.add(15); else add.add(18);
      if (!seventh && v !== '5') seventh = 10;
    } else if ((m = take(/^(add|agg)(2|4|9|11|13)/i))) {
      add.add({ 2: 2, 4: 5, 9: 14, 11: 17, 13: 21 }[m[2]]);
    } else if ((m = take(/^sus(2|4)?/i))) {
      sus = m[1] === '2' ? 2 : 5;
    } else if (take(/^alt/i)) {
      seventh = 10; fifth = 8; add.add(13); add.add(15);
    } else if ((m = take(/^(omit|no)(3|5)/i))) {
      if (m[2] === '3') third = null; else fifth = null;
    } else if ((m = take(/^(maj|Δ|M)7/))) {
      seventh = 11;
    } else if ((m = take(/^(13|11|9|7|6)/))) {
      const v = m[1];
      if (v === '7') seventh = seventh ?? 10;
      else if (v === '6') add.add(9);
      else add.add({ 9: 14, 11: 17, 13: 21 }[v]);
    } else break;
  }
  if (s) return null; // testo non riconosciuto: non è una sigla
  const iv = [0];
  if (!power) {
    if (sus != null) iv.push(sus); else if (third != null) iv.push(third);
  }
  if (fifth != null) iv.push(fifth);
  if (seventh != null) iv.push(seventh);
  add.forEach((a) => iv.push(a));
  return { root: r.pc, bass, iv, name: String(text).trim() };
}

// ---------------------------------------------------------------------------
// <harmony> di MusicXML
// ---------------------------------------------------------------------------
const KIND = {
  major: [0, 4, 7], minor: [0, 3, 7], augmented: [0, 4, 8], diminished: [0, 3, 6],
  dominant: [0, 4, 7, 10], 'major-seventh': [0, 4, 7, 11], 'minor-seventh': [0, 3, 7, 10],
  'diminished-seventh': [0, 3, 6, 9], 'augmented-seventh': [0, 4, 8, 10], 'half-diminished': [0, 3, 6, 10],
  'major-minor': [0, 3, 7, 11], 'major-sixth': [0, 4, 7, 9], 'minor-sixth': [0, 3, 7, 9],
  'dominant-ninth': [0, 4, 7, 10, 14], 'major-ninth': [0, 4, 7, 11, 14], 'minor-ninth': [0, 3, 7, 10, 14],
  'dominant-11th': [0, 4, 7, 10, 14, 17], 'major-11th': [0, 4, 7, 11, 14, 17], 'minor-11th': [0, 3, 7, 10, 14, 17],
  'dominant-13th': [0, 4, 7, 10, 14, 21], 'major-13th': [0, 4, 7, 11, 14, 21], 'minor-13th': [0, 3, 7, 10, 14, 21],
  'suspended-second': [0, 2, 7], 'suspended-fourth': [0, 5, 7], power: [0, 7],
  neapolitan: [0, 4, 7], italian: [0, 4, 10], french: [0, 4, 6, 10], german: [0, 4, 7, 10], pedal: [0], tristan: [0, 3, 6, 10],
};
const DEG = { 1: 0, 2: 2, 3: 4, 4: 5, 5: 7, 6: 9, 7: 10, 9: 14, 11: 17, 13: 21 };

const txt = (el, sel) => el.querySelector(sel)?.textContent.trim() ?? '';
const stepPc = (step, alter) => (LETTER[step.toUpperCase()] + Math.round(+alter || 0) + 120) % 12;

function harmonyChord(h) {
  const kindEl = h.querySelector('kind');
  const kind = kindEl?.textContent.trim() || 'major';
  const kText = kindEl?.getAttribute('text') ?? '';
  let root = null, rootName = '';
  const rs = txt(h, 'root > root-step');
  if (rs) { root = stepPc(rs, txt(h, 'root > root-alter')); rootName = rs + accTxt(txt(h, 'root > root-alter')); }
  else return null; // senza fondamentale (N.C., numeri romani, funzioni): non suonata
  if (kind === 'none') return null;
  // se il nome mostrato è una sigla leggibile, la usiamo (più fedele: es. "m7(b5)")
  if (kind === 'other' && kText) {
    const p = parseChordName(rootName + kText);
    if (p) return p;
  }
  const base = KIND[kind] ? KIND[kind].slice() : [0, 4, 7];
  let iv = base;
  h.querySelectorAll('degree').forEach((d) => {
    const v = +txt(d, 'degree-value');
    const a = Math.round(+txt(d, 'degree-alter') || 0);
    const type = txt(d, 'degree-type');
    const semi = (DEG[v] ?? 0) + a;
    const sameDeg = (x) => DEG[v] != null && x % 12 === DEG[v] % 12;
    if (type === 'add') iv.push(semi);
    else if (type === 'alter') { iv = iv.filter((x) => !sameDeg(x)); iv.push(semi); }
    else if (type === 'subtract') iv = iv.filter((x) => !sameDeg(x));
  });
  let bass = null;
  const bs = txt(h, 'bass > bass-step');
  if (bs) bass = stepPc(bs, txt(h, 'bass > bass-alter'));
  const name = rootName + (kText || kindLabel(kind)) + (bs ? '/' + bs + accTxt(txt(h, 'bass > bass-alter')) : '');
  return { root, bass, iv: [...new Set(iv)], name };
}
const accTxt = (a) => ({ 1: '♯', '-1': '♭', 2: '𝄪', '-2': '𝄫' }[Math.round(+a || 0)] || '');
function kindLabel(k) {
  return ({ major: '', minor: 'm', dominant: '7', 'major-seventh': 'maj7', 'minor-seventh': 'm7', diminished: 'dim',
    augmented: '+', 'half-diminished': 'm7♭5', 'diminished-seventh': 'dim7', 'major-sixth': '6', 'minor-sixth': 'm6',
    'dominant-ninth': '9', 'suspended-fourth': 'sus4', 'suspended-second': 'sus2' })[k] ?? '';
}

// ---------------------------------------------------------------------------
// Lettura del file: eventi {measure, offset (in semibrevi dall'inizio della battuta), chord}
// ---------------------------------------------------------------------------
/** Testo MusicXML del file (anche da .mxl compresso), oppure null. */
export async function readScoreXml(content) {
  try {
    if (typeof content === 'string' && /^\s*(\uFEFF)?\s*(<\?xml|<!DOCTYPE|<score)/i.test(content)) return content;
    if (typeof content === 'string' && content.startsWith('PK')) return await unzipMxl(binToBytes(content));
    if (content instanceof ArrayBuffer) return await unzipMxl(new Uint8Array(content));
  } catch (e) { console.warn('file non leggibile', e); }
  return null;
}

/**
 * Toglie le sigle che OpenSheetMusicDisplay non sa gestire (senza fondamentale, es. "N.C."
 * o sigle con numeri romani/funzioni): altrimenti lo spartito non si apre
 * ("can't access property RootPitch"). Con all=true toglie tutte le sigle.
 * Restituisce il nuovo XML, o null se non c'era nulla da togliere.
 */
export function stripBadHarmony(xml, all = false) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) return null;
  let n = 0;
  doc.querySelectorAll('harmony').forEach((h) => {
    const step = h.querySelector('root > root-step')?.textContent.trim() || '';
    const kind = h.querySelector('kind')?.textContent.trim() || '';
    const bass = h.querySelector('bass');
    const bad = !/^[A-G]$/.test(step) || !kind || (bass && !/^[A-G]$/.test(bass.querySelector('bass-step')?.textContent.trim() || ''));
    if (all || bad) { h.remove(); n++; }
  });
  return n ? new XMLSerializer().serializeToString(doc) : null;
}

/**
 * Toglie le indicazioni di ottava (8va / 8vb): in MusicXML le note sono già scritte all'altezza
 * reale, quindi suono e note non cambiano; si disegnano solo con i tagli addizionali.
 * Alcuni convertitori da PDF le mettono in punti che la libreria grafica non sa gestire.
 */
export function stripOctaveShifts(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) return null;
  let n = 0;
  doc.querySelectorAll('direction-type > octave-shift').forEach((o) => {
    const dir = o.closest('direction');
    const dt = o.parentElement;
    dt.remove();
    if (dir && !dir.querySelector('direction-type')) dir.remove();
    n++;
  });
  return n ? new XMLSerializer().serializeToString(doc) : null;
}

/**
 * Versione "solo note" dello spartito, per quando la libreria grafica non riesce a disegnarlo
 * (succede con alcuni file prodotti dai convertitori da PDF): toglie sigle, indicazioni (8va,
 * pedale, forcelle, testi), legature di frase, abbellimenti grafici e testo del canto.
 * Note, durate, legature di valore e ritornelli restano. Suono e dinamiche si leggono
 * comunque dal file originale.
 */
export function simplifyForDisplay(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) return null;
  const drop = ['harmony', 'direction', 'lyric', 'slur', 'ornaments', 'fermata', 'arpeggiate', 'non-arpeggiate',
    'glissando', 'slide', 'technical', 'tuplet', 'beam', 'figured-bass', 'print'];
  drop.forEach((t) => doc.querySelectorAll(t).forEach((e) => e.remove()));
  // contenitori rimasti vuoti
  doc.querySelectorAll('notations').forEach((n) => { if (!n.children.length) n.remove(); });
  // il titolo scritto solo in testa alla pagina si perderebbe: lo si mette come titolo dell'opera
  const root = doc.documentElement;
  if (!doc.querySelector('work > work-title') && !doc.querySelector('movement-title')) {
    const cred = [...doc.querySelectorAll('credit')].find((c) => c.querySelector('credit-type')?.textContent.trim() === 'title');
    const t = cred?.querySelector('credit-words')?.textContent.trim();
    if (t) {
      const mt = doc.createElement('movement-title');
      mt.textContent = t;
      const before = [...root.children].find((e) => !['work', 'movement-number'].includes(e.tagName));
      root.insertBefore(mt, before || null);
    }
  }
  return new XMLSerializer().serializeToString(doc);
}

export async function extractChordEvents(content) {
  const xml = await readScoreXml(content);
  if (!xml) return [];
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) return [];
  const events = [];
  // testi del canto: servono per non scambiare una sillaba (es. "A") per una sigla
  events.lyrics = new Set([...doc.querySelectorAll('lyric > text')].map((t) => t.textContent.trim()));
  for (const part of doc.querySelectorAll('part')) {
    let div = 1;
    const measures = [...part.children].filter((e) => e.tagName === 'measure');
    measures.forEach((m, mi) => {
      let pos = 0;
      for (const el of m.children) {
        const tag = el.tagName;
        if (tag === 'attributes') {
          const d = txt(el, 'divisions');
          if (d) div = +d || div;
        } else if (tag === 'note') {
          const isChord = !!el.querySelector(':scope > chord');
          const isGrace = !!el.querySelector(':scope > grace');
          if (!isChord && !isGrace) pos += +txt(el, ':scope > duration') || 0;
        } else if (tag === 'backup') pos -= +txt(el, 'duration') || 0;
        else if (tag === 'forward') pos += +txt(el, 'duration') || 0;
        else if (tag === 'harmony') {
          const c = harmonyChord(el);
          const off = +txt(el, ':scope > offset') || 0;
          if (c) events.push({ measure: mi, offset: Math.max(0, pos + off) / div / 4, chord: c, src: 'harmony' });
        } else if (tag === 'direction') {
          const words = [...el.querySelectorAll('direction-type > words')].map((w) => w.textContent).join('').trim();
          const c = words && parseChordName(words);
          const off = +txt(el, ':scope > offset') || 0;
          if (c) events.push({ measure: mi, offset: Math.max(0, pos + off) / div / 4, chord: c, src: 'words' });
        }
      }
    });
    if (events.length) break; // le sigle stanno normalmente in una sola parte
  }
  // stessa posizione: una sola sigla (preferisce <harmony>)
  events.sort((a, b) => a.measure - b.measure || a.offset - b.offset || (a.src === 'harmony' ? -1 : 1));
  const lyr = events.lyrics;
  const out = events.filter((e, i) => i === 0 || e.measure !== events[i - 1].measure || Math.abs(e.offset - events[i - 1].offset) > 1e-6);
  out.lyrics = lyr;
  return out;
}

/** Note dell'accordo per la mano sinistra, in posizione stretta (al massimo 5 note). */
export function voiceChord(c) {
  const bottomPc = c.bass ?? c.root;
  const bottom = 41 + ((bottomPc - 41) % 12 + 12) % 12; // Fa2..Mi3
  let pcs = [...new Set(c.iv.map((i) => (c.root + i) % 12))].filter((p) => p !== bottomPc);
  // troppe note: prima si toglie la quinta giusta, poi la fondamentale (se c'è un basso diverso)
  if (pcs.length > 4) pcs = pcs.filter((p) => p !== (c.root + 7) % 12 || !c.iv.includes(7));
  if (pcs.length > 4) pcs = pcs.filter((p) => p !== c.root);
  pcs = pcs.slice(0, 4);
  const up = pcs.map((p) => bottom + 1 + ((p - bottom - 1) % 12 + 12) % 12);
  return [bottom, ...up].sort((a, b) => a - b);
}

/**
 * Nome italiano di una sigla anglosassone: "Am7" -> "Lam7", "E7(#5)" -> "Mi7(♯5)", "G7/B" -> "Sol7/Si".
 * Restituisce null se la sigla è già in notazione italiana o non è riconosciuta.
 */
const IT = { C: 'Do', D: 'Re', E: 'Mi', F: 'Fa', G: 'Sol', A: 'La', B: 'Si' };
const ACC_IT = { '#': '♯', '♯': '♯', '##': '𝄪', x: '𝄪', b: '♭', '♭': '♭', bb: '𝄫' };
export function italianName(name) {
  const t = String(name || '').trim();
  if (!t || ROOT_SOL.test(t) && parseWith(t, false)) return null; // già italiana
  if (!parseChordName(t)) return null;
  const m = t.match(/^([A-G])(##|#|♯|bb|b|♭|x)?(.*)$/);
  if (!m) return null;
  let rest = m[3];
  let bass = '';
  const sl = rest.match(/\/([A-G])(##|#|♯|bb|b|♭|x)?$/);
  if (sl) { bass = '/' + IT[sl[1]] + (ACC_IT[sl[2]] || ''); rest = rest.slice(0, sl.index); }
  rest = rest.replace(/#/g, '♯').replace(/b(?=\d)/g, '♭');
  if (/^aug/.test(rest)) rest = ' ' + rest;
  return IT[m[1]] + (ACC_IT[m[2]] || '') + rest + bass;
}

export const pcName = (pc) => PC_NAMES[((pc % 12) + 12) % 12];

// ---------------------------------------------------------------------------
// .mxl (zip) senza librerie
// ---------------------------------------------------------------------------
function binToBytes(s) {
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255;
  return u;
}

async function unzipMxl(u) {
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
  let eocd = -1;
  for (let i = u.length - 22; i >= Math.max(0, u.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return null;
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = {};
  const dec = new TextDecoder();
  for (let k = 0; k < count && dv.getUint32(p, true) === 0x02014b50; k++) {
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const loc = dv.getUint32(p + 42, true);
    const name = dec.decode(u.subarray(p + 46, p + 46 + nlen));
    files[name] = { method, csize, loc };
    p += 46 + nlen + xlen + clen;
  }
  const read = async (name) => {
    const f = files[name];
    if (!f) return null;
    const ln = dv.getUint16(f.loc + 26, true), lx = dv.getUint16(f.loc + 28, true);
    const data = u.subarray(f.loc + 30 + ln + lx, f.loc + 30 + ln + lx + f.csize);
    if (f.method === 0) return dec.decode(data);
    if (f.method !== 8 || typeof DecompressionStream === 'undefined') return null;
    const ds = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return await new Response(ds).text();
  };
  let root = null;
  const cont = await read('META-INF/container.xml');
  if (cont) root = cont.match(/full-path="([^"]+)"/)?.[1];
  if (!root) root = Object.keys(files).find((n) => !n.startsWith('META-INF') && /\.(xml|musicxml)$/i.test(n));
  return root ? await read(root) : null;
}
