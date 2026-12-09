// Diteggiatura automatica in stile Parncutt (1997): programmazione dinamica
// (Viterbi) su un modello a costi basato sulle distanze tra coppie di dita.

// Tabella di estensione per la mano destra, in semitoni:
// [MinPrat, MinComodo, MinRilassato, MaxRilassato, MaxComodo, MaxPrat]
const SPAN = {
  '1-2': [-5, -3, 1, 5, 8, 10],
  '1-3': [-4, -2, 3, 7, 10, 12],
  '1-4': [-3, -1, 5, 9, 12, 14],
  '1-5': [-1, 1, 7, 10, 13, 15],
  '2-3': [1, 1, 1, 2, 3, 5],
  '2-4': [1, 1, 3, 4, 5, 7],
  '2-5': [2, 2, 5, 6, 8, 10],
  '3-4': [1, 1, 1, 2, 2, 4],
  '3-5': [1, 1, 3, 4, 5, 7],
  '4-5': [1, 1, 1, 2, 3, 5],
};

export const isBlack = (m) => [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);

/**
 * Costo per due dita/note. `sequential` = note consecutive (melodia),
 * altrimenti note simultanee (accordo).
 */
function pairCost(f1, n1, f2, n2, hand, sequential) {
  if (f1 === f2) {
    if (n1 === n2) return 0; // nota ribattuta con lo stesso dito
    return sequential ? 8 + Math.abs(n1 - n2) : 1000;
  }
  let a = f1, na = n1, b = f2, nb = n2;
  if (a > b) { [a, b] = [b, a]; [na, nb] = [nb, na]; }
  let d = nb - na;
  if (hand === 'L') d = -d; // la sinistra è lo specchio della destra
  const [minP, minC, minR, maxR, maxC, maxP] = SPAN[`${a}-${b}`];
  const thumb = a === 1;
  let c = 0;
  // Regola 1 (stretch): oltre l'estensione comoda
  if (d < minC) c += 2 * (minC - d);
  if (d > maxC) c += 2 * (d - maxC);
  // Regole 2-3 (small/large span): fuori dall'estensione rilassata
  if (d < minR) c += (thumb ? 1 : 2) * (minR - d);
  if (d > maxR) c += (thumb ? 1 : 2) * (d - maxR);
  // Estensione impraticabile
  if (d < minP || d > maxP) c += 10 + 3 * (d < minP ? minP - d : d - maxP);
  if (sequential) {
    // Regola 4 (cambio di posizione): salto oltre l'estensione comoda
    if (d > maxC || d < minC) c += 1;
    // Regole 6-7 (3-4): sequenza 3-4 poco agile
    if (a === 3 && b === 4) c += 1;
    // Regola 8: 4 su tasto nero dopo/prima del 3 su bianco
    if (a === 3 && b === 4 && isBlack(nb) && !isBlack(na)) c += 1;
    // Regola 12 (passaggio del pollice): passaggio sotto/sopra
    if (thumb && d < 0) {
      c += 2;
      if (isBlack(na) && !isBlack(nb)) c += 2; // pollice su nero, altro su bianco
    }
    // Regola 10: pollice su nero vicino a una nota bianca
    if (a === 1 && isBlack(na) && !isBlack(nb)) c += 1;
    if (b === 5 && isBlack(nb) && !isBlack(na)) c += 1; // Regola 11: 5 su nero
  }
  return c;
}

// Costi del singolo dito (regole 5, 9, 10, 11)
function unaryCost(f, n) {
  let c = 0;
  if (f === 4 || f === 5) c += 0.5; // dita deboli
  if (f === 1 && isBlack(n)) c += 1; // pollice su tasto nero
  if (f === 5 && isBlack(n)) c += 0.5;
  return c;
}

function combinations(k) {
  const res = [];
  const rec = (start, acc) => {
    if (acc.length === k) { res.push(acc.slice()); return; }
    for (let f = start; f <= 5; f++) { acc.push(f); rec(f + 1, acc); acc.pop(); }
  };
  rec(1, []);
  return res;
}
const COMBOS = [null, 1, 2, 3, 4, 5].map((k) => (k ? combinations(k) : []));

/** Stati possibili per un evento (note in ordine crescente). */
function statesFor(notes, hand) {
  const k = notes.length;
  return COMBOS[k].map((combo) => {
    // destra: nota più grave -> dito più basso; sinistra: al contrario
    const fingers = hand === 'R' ? combo : combo.slice().reverse();
    let cost = 0;
    for (let i = 0; i < k; i++) {
      cost += unaryCost(fingers[i], notes[i]);
      for (let j = i + 1; j < k; j++) cost += 0.5 * pairCost(fingers[i], notes[i], fingers[j], notes[j], hand, false);
    }
    // accordi ampi (dalla quinta in su): posizione naturale con pollice e mignolo
    if (k >= 2 && notes[k - 1] - notes[0] >= 7) {
      const outer = [fingers[0], fingers[k - 1]].sort().join('');
      if (outer !== '15') cost += 1.5;
    }
    return { fingers, cost };
  });
}

function transitionCost(prevNotes, prevF, nextNotes, nextF, hand) {
  if (prevNotes.length === 1 && nextNotes.length === 1) {
    return pairCost(prevF[0], prevNotes[0], nextF[0], nextNotes[0], hand, true);
  }
  // Con accordi la mano si sposta in blocco: si confronta la "posizione"
  // della mano (dove cadrebbe il pollice) implicita in ciascuna diteggiatura.
  const a = anchor(prevNotes, prevF, hand);
  const b = anchor(nextNotes, nextF, hand);
  let same = 0;
  for (let i = 0; i < prevNotes.length; i++) {
    for (let j = 0; j < nextNotes.length; j++) {
      const dist = Math.abs(prevNotes[i] - nextNotes[j]);
      if (prevF[i] === nextF[j] && dist > 2) same += 0.3 * (dist - 2);
    }
  }
  const move = Math.abs(a - b);
  return 0.4 * move + (move > 7 ? 1 : 0) + same;
}

// Distanza naturale (in semitoni) di ogni dito dal pollice in posizione di riposo
const POS = { 1: 0, 2: 2, 3: 4, 4: 5, 5: 7 };
function anchor(notes, fingers, hand) {
  let s = 0;
  for (let i = 0; i < notes.length; i++) s += hand === 'R' ? notes[i] - POS[fingers[i]] : notes[i] + POS[fingers[i]];
  return s / notes.length;
}

/**
 * Calcola la diteggiatura per una sequenza di eventi di una mano.
 * events: array di array di oggetti nota {midi, ...}. Imposta nota.finger.
 */
export function assignFingering(events, hand) {
  // Spezza la sequenza nei punti di pausa lunga non serve: Viterbi globale.
  const evs = events
    .map((ns) => {
      let sorted = ns.slice().sort((a, b) => a.midi - b.midi);
      // rimuove doppioni della stessa altezza
      sorted = sorted.filter((n, i) => i === 0 || n.midi !== sorted[i - 1].midi);
      if (sorted.length > 5) {
        // tieni le note esterne e quelle centrali più vicine
        sorted = [sorted[0], ...sorted.slice(1, 4), sorted[sorted.length - 1]];
      }
      return sorted;
    })
    .filter((ns) => ns.length);
  if (!evs.length) return;

  const layers = evs.map((ns) => statesFor(ns.map((n) => n.midi), hand));
  const best = layers.map((l) => new Float64Array(l.length));
  const back = layers.map((l) => new Int16Array(l.length));
  layers[0].forEach((s, i) => (best[0][i] = s.cost));
  for (let t = 1; t < layers.length; t++) {
    const prevNotes = evs[t - 1].map((n) => n.midi);
    const nextNotes = evs[t].map((n) => n.midi);
    layers[t].forEach((s, j) => {
      let bv = Infinity, bi = 0;
      layers[t - 1].forEach((p, i) => {
        const v = best[t - 1][i] + transitionCost(prevNotes, p.fingers, nextNotes, s.fingers, hand);
        if (v < bv) { bv = v; bi = i; }
      });
      best[t][j] = bv + s.cost;
      back[t][j] = bi;
    });
  }
  // ricostruzione del percorso migliore
  const last = layers.length - 1;
  let idx = 0;
  best[last].forEach((v, i) => { if (v < best[last][idx]) idx = i; });
  for (let t = last; t >= 0; t--) {
    const st = layers[t][idx];
    evs[t].forEach((n, i) => (n.finger = st.fingers[i]));
    idx = back[t][idx];
  }
  // le note escluse (doppioni / >5) ereditano il dito della nota uguale
  events.forEach((ns) => ns.forEach((n) => {
    if (n.finger == null) {
      const twin = ns.find((m) => m !== n && m.midi === n.midi && m.finger != null);
      n.finger = twin ? twin.finger : null;
    }
  }));
}
