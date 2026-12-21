// Ordine di esecuzione delle battute: ritornelli, finali di 1ª/2ª volta, D.C., D.S., Fine, Coda.
// Si legge dal MusicXML (prima parte) e si applica agli step estratti da OSMD, il cui cursore
// scorre invece lo spartito in modo lineare.

/** Analizza il MusicXML e restituisce le informazioni di ripetizione di ogni battuta. */
export function readRepeatMarks(xml) {
  let doc;
  try {
    doc = new DOMParser().parseFromString(xml, 'application/xml');
  } catch (e) { return null; }
  if (!doc || doc.querySelector('parsererror')) return null;
  const part = doc.querySelector('part');
  if (!part) return null;
  const marks = [];
  let openEnding = null;
  for (const m of part.children) {
    if (m.tagName !== 'measure') continue;
    const k = {
      forward: false, backward: false, times: 2, endings: null,
      segno: false, coda: false, codaTarget: false, toCoda: false, fine: false, dc: false, ds: false,
    };
    if (openEnding) k.endings = openEnding;
    for (const bl of m.querySelectorAll(':scope > barline')) {
      const rep = bl.querySelector('repeat');
      if (rep) {
        if (rep.getAttribute('direction') === 'forward') k.forward = true;
        if (rep.getAttribute('direction') === 'backward') {
          k.backward = true;
          const t = parseInt(rep.getAttribute('times'), 10);
          if (t > 1) k.times = t;
        }
      }
      const end = bl.querySelector('ending');
      if (end) {
        const type = end.getAttribute('type');
        const nums = (end.getAttribute('number') || '1').split(/[^0-9]+/).map(Number).filter((n) => n > 0);
        if (type === 'start') { openEnding = nums.length ? nums : [1]; k.endings = openEnding; }
        else if (type === 'stop' || type === 'discontinue') openEnding = null;
      }
      if (bl.querySelector('segno')) k.segno = true;
      if (bl.querySelector('coda')) k.coda = true;
    }
    // indicazioni testuali e attributi di <sound>
    for (const s of m.querySelectorAll('sound')) {
      if (s.getAttribute('dacapo') === 'yes') k.dc = true;
      if (s.hasAttribute('dalsegno')) k.ds = true;
      if (s.hasAttribute('segno')) k.segno = true;
      if (s.hasAttribute('tocoda')) k.toCoda = true;
      if (s.hasAttribute('coda')) k.codaTarget = true;
      if (s.hasAttribute('fine')) k.fine = true;
    }
    for (const d of m.querySelectorAll('direction-type')) {
      if (d.querySelector('segno')) k.segno = true;
      if (d.querySelector('coda')) k.coda = true;
    }
    for (const w of m.querySelectorAll('words')) {
      const t = w.textContent.trim().toLowerCase().replace(/\s+/g, ' ');
      if (/^(d\. ?c\.?|dc|da capo)(?![a-z])/.test(t)) k.dc = true;
      else if (/^(d\. ?s\.?|ds|dal segno)(?![a-z])/.test(t)) k.ds = true;
      else if (/^fine\.?$/.test(t)) k.fine = true;
      else if (/^(to coda|al coda|alla coda|vai alla coda)\b/.test(t)) k.toCoda = true;
    }
    marks.push(k);
  }
  // simboli di coda senza indicazioni esplicite: il primo è il "salta alla coda", l'ultimo è la coda
  if (!marks.some((k) => k.toCoda) || !marks.some((k) => k.codaTarget)) {
    const codas = marks.map((k, i) => (k.coda ? i : -1)).filter((i) => i >= 0);
    if (codas.length >= 2) {
      if (!marks.some((k) => k.toCoda)) marks[codas[0]].toCoda = true;
      if (!marks.some((k) => k.codaTarget)) marks[codas[codas.length - 1]].codaTarget = true;
    } else if (codas.length === 1 && marks.some((k) => k.toCoda) && !marks.some((k) => k.codaTarget)) {
      marks[codas[0]].codaTarget = true;
    }
  }
  return marks;
}

/** true se lo spartito contiene ripetizioni o salti. */
export function hasRepeats(marks) {
  return !!marks && marks.some((k) => k.backward || k.endings || k.dc || k.ds);
}

/** Sequenza delle battute nell'ordine in cui si suonano. */
export function playOrder(marks) {
  const N = marks.length;
  if (!N) return [];
  // finali: in ogni gruppo di battute con finali consecutive, il numero più alto
  const runMax = new Array(N).fill(0);
  for (let i = 0; i < N;) {
    if (!marks[i].endings) { i++; continue; }
    let j = i, mx = 0;
    while (j < N && marks[j].endings) { mx = Math.max(mx, ...marks[j].endings); j++; }
    for (let x = i; x < j; x++) runMax[x] = mx;
    i = j;
  }
  const segno = marks.findIndex((k) => k.segno);
  const coda = marks.findIndex((k) => k.codaTarget);
  const order = [];
  const done = new Map(); // ritornello -> volte già ripetute
  let i = 0, start = 0, pass = 1, jumped = false, guard = 0;
  while (i < N && guard++ < N * 12) {
    const k = marks[i];
    if (k.forward && !jumped) { if (start !== i) pass = 1; start = i; }
    if (k.endings) {
      const want = jumped ? runMax[i] : pass;
      if (!k.endings.includes(want)) { i++; continue; }
    }
    order.push(i);
    if (jumped && k.fine) break;
    if (jumped && k.toCoda && coda > i) { i = coda; continue; }
    if (k.backward && !jumped) {
      const n = done.get(i) || 0;
      if (n < k.times - 1) {
        done.set(i, n + 1);
        pass = n + 2;
        i = start;
        continue;
      }
      done.delete(i);
      pass = 1;
      start = i + 1;
    }
    if (!jumped && (k.dc || (k.ds && segno >= 0))) {
      jumped = true; // dopo il salto i ritornelli non si ripetono
      i = k.dc ? 0 : segno;
      continue;
    }
    i++;
  }
  return order;
}

/**
 * Ricostruisce gli step nell'ordine di esecuzione. Ogni step ha:
 *  m (battuta), mt (inizio della battuta nella linea del tempo eseguita), ts ricalcolato.
 */
export function expandSteps(steps, order, measureStart, measureLen) {
  const byM = new Map();
  for (const s of steps) {
    if (!byM.has(s.m)) byM.set(s.m, []);
    byM.get(s.m).push(s);
  }
  const out = [];
  let t = 0;
  const seen = new Map();
  for (const m of order) {
    const list = byM.get(m) || [];
    const ms = measureStart(m);
    const pass = (seen.get(m) || 0) + 1;
    seen.set(m, pass);
    for (const s of list) out.push({ ...s, ts: t + (s.ts - ms), mt: t, pass });
    t += measureLen(m);
  }
  return out;
}
