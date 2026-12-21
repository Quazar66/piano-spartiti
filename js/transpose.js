// Trasposizione del brano: si riscrive il MusicXML (note, armatura di chiave, sigle degli accordi)
// così lo spartito viene ridisegnato nella nuova tonalità con la grafia corretta.

const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const NAT = [0, 2, 4, 5, 7, 9, 11];
const SOL = ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Si'];
const mod = (a, n) => ((a % n) + n) % n;

/**
 * Intervallo di trasposizione: n semitoni scritti come spostamento sul circolo delle quinte (f)
 * e numero di gradi (d). Si sceglie la grafia che dà l'armatura più semplice.
 */
export function transposeSpec(n, fifths = 0) {
  const f0 = mod(7 * n, 12); // 7 quinte = 1 semitono (mod 12)
  let best = null;
  for (const f of [f0 - 12, f0, f0 - 24, f0 + 12]) {
    const key = fifths + f;
    const score = Math.abs(key) * 10 + Math.abs(f);
    if (!best || score < best.score) best = { f, score };
  }
  const f = best.f;
  const d0 = mod(4 * f, 7); // una quinta sopra = 4 gradi
  const k = Math.round((n - NAT[d0]) / 12);
  return { n, f, d: d0 + 7 * k };
}

/** Sposta un'altezza (step 0..6, alter, ottava) dell'intervallo indicato. */
function movePitch(step, alter, octave, spec) {
  const di = octave * 7 + step + spec.d;
  const nStep = mod(di, 7);
  const nOct = Math.floor(di / 7);
  const midi = octave * 12 + NAT[step] + alter + spec.n;
  const nAlter = midi - (nOct * 12 + NAT[nStep]);
  return { step: nStep, alter: nAlter, octave: nOct };
}

const txt = (el, sel) => el.querySelector(sel)?.textContent.trim() ?? '';
function setChild(parent, tag, value, before) {
  let el = parent.querySelector(':scope > ' + tag);
  if (value === null) { el?.remove(); return; }
  if (!el) {
    el = parent.ownerDocument.createElementNS(parent.namespaceURI, tag);
    const ref = before ? parent.querySelector(':scope > ' + before) : null;
    parent.insertBefore(el, ref);
  }
  el.textContent = String(value);
}

/** Nome della sigla trasposto ("Am7/G" -> "Bm7/A", "Sol7" -> "La7"). */
const ROOT_RE = /^(Do|Re|Mi|Fa|Sol|La|Si|DO|RE|MI|FA|SOL|LA|SI|[A-G])(##|#|♯|bb|b|♭|x|𝄪|𝄫)?/;
const ACC_V = { '#': 1, '♯': 1, '##': 2, x: 2, '𝄪': 2, b: -1, '♭': -1, bb: -2, '𝄫': -2 };
function rootTrans(m, spec) {
  const r = m[1];
  const sol = r.length > 1;
  const step = sol ? SOL.findIndex((s) => s.toUpperCase() === r.toUpperCase()) : STEPS.indexOf(r);
  if (step < 0) return null;
  const p = movePitch(step, ACC_V[m[2]] || 0, 4, spec);
  let name = sol ? SOL[p.step] : STEPS[p.step];
  if (sol && r === r.toUpperCase()) name = name.toUpperCase();
  const accs = { 1: '#', 2: '##', '-1': 'b', '-2': 'bb', 0: '' };
  let acc = accs[p.alter] ?? '';
  if (m[2] && /[♯♭𝄪𝄫]/.test(m[2])) acc = acc.replace(/##/, '𝄪').replace(/#/, '♯').replace(/bb/, '𝄫').replace(/b/, '♭');
  return name + acc;
}
export function transposeChordText(text, spec) {
  const t = String(text);
  const lead = t.match(/^\s*/)[0];
  const m = t.slice(lead.length).match(ROOT_RE);
  if (!m) return null;
  const root = rootTrans(m, spec);
  if (root == null) return null;
  let rest = t.slice(lead.length + m[0].length);
  const sl = rest.lastIndexOf('/');
  if (sl >= 0) {
    const bm = rest.slice(sl + 1).match(ROOT_RE);
    if (bm && bm[0].length === rest.length - sl - 1) {
      const b = rootTrans(bm, spec);
      if (b != null) rest = rest.slice(0, sl + 1) + b;
    }
  }
  return lead + root + rest;
}

/**
 * Traspone il MusicXML di n semitoni. isChord(text) dice se un testo <words> è una sigla.
 * Restituisce { xml, spec } oppure null se il file non si può leggere.
 */
export function transposeXml(xml, n, isChord = () => false) {
  if (!n) return { xml, spec: null };
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) return null;
  const firstKey = doc.querySelector('key > fifths');
  const spec = transposeSpec(n, firstKey ? +firstKey.textContent || 0 : 0);
  // armature: sul circolo delle quinte, riportate tra -7 e +7
  doc.querySelectorAll('key').forEach((k) => {
    const fe = k.querySelector(':scope > fifths');
    if (!fe) return;
    let v = (+fe.textContent || 0) + spec.f;
    while (v > 7) v -= 12;
    while (v < -7) v += 12;
    fe.textContent = String(v);
  });
  // note
  doc.querySelectorAll('note > pitch').forEach((p) => {
    const step = STEPS.indexOf(txt(p, 'step'));
    if (step < 0) return;
    const np = movePitch(step, Math.round(+txt(p, 'alter') || 0), Math.round(+txt(p, 'octave') || 4), spec);
    setChild(p, 'step', STEPS[np.step]);
    setChild(p, 'alter', np.alter ? np.alter : null, 'octave');
    setChild(p, 'octave', np.octave);
    // le alterazioni scritte non valgono più: le ricalcola il programma di disegno
    p.parentNode.querySelector(':scope > accidental')?.remove();
  });
  // sigle strutturate
  doc.querySelectorAll('harmony').forEach((h) => {
    for (const [box, st, al] of [['root', 'root-step', 'root-alter'], ['bass', 'bass-step', 'bass-alter']]) {
      const b = h.querySelector(':scope > ' + box);
      if (!b) continue;
      const step = STEPS.indexOf(txt(b, st));
      if (step < 0) continue;
      const np = movePitch(step, Math.round(+txt(b, al) || 0), 4, spec);
      setChild(b, st, STEPS[np.step]);
      setChild(b, al, np.alter ? np.alter : null);
    }
  });
  // sigle scritte come testo
  doc.querySelectorAll('direction-type > words').forEach((w) => {
    const t = w.textContent;
    if (!isChord(t.trim())) return;
    const nt = transposeChordText(t, spec);
    if (nt) w.textContent = nt;
  });
  return { xml: new XMLSerializer().serializeToString(doc), spec };
}

/** "+2 (un tono sopra)" */
export function transposeLabel(n) {
  if (!n) return 'tonalità originale';
  const names = ['', 'un semitono', 'un tono', 'una terza minore', 'una terza maggiore', 'una quarta', 'un tritono',
    'una quinta', 'una sesta minore', 'una sesta maggiore', 'una settima minore', 'una settima maggiore', "un'ottava"];
  return `${n > 0 ? '+' : '−'}${Math.abs(n)} · ${names[Math.abs(n)]} ${n > 0 ? 'sopra' : 'sotto'}`;
}
