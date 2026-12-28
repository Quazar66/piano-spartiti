// Estrazione degli eventi musicali ("step") dallo spartito renderizzato da OSMD.
import { assignFingering } from './fingering.js';
import { voiceChord } from './chords.js';

const NAMES = ['Do', 'Do♯', 'Re', 'Mi♭', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'Si♭', 'Si'];
const FUND = { 0: 'Do', 2: 'Re', 4: 'Mi', 5: 'Fa', 7: 'Sol', 9: 'La', 11: 'Si' };
const ACC = { 1: '♯', '-1': '♭', 2: '𝄪', '-2': '𝄫', 0: '' };

export const midiName = (m) => NAMES[((m % 12) + 12) % 12];
export const midiOctave = (m) => Math.floor(m / 12) - 1;

function accHalfTones(p) {
  if (typeof p.AccidentalHalfTones === 'number') return p.AccidentalHalfTones;
  return 0;
}

function pitchToMidi(p) {
  // OSMD: getHalfTone() vale 48 per il Do centrale; in MIDI il Do centrale (C4) è 60
  if (typeof p.getHalfTone === 'function') return p.getHalfTone() + 12;
  return (p.Octave + 4) * 12 + p.FundamentalNote + accHalfTones(p);
}

function pitchName(p, midi) {
  const base = FUND[p.FundamentalNote];
  if (base === undefined) return midiName(midi);
  const acc = ACC[Math.round(accHalfTones(p))] ?? '';
  return base + acc;
}

/**
 * Scorre lo spartito con il cursore OSMD e restituisce:
 *  steps: [{ ts, dt, notes: [{midi, name, hand, dur, tieCont, finger, gnote}] }]
 */
export function extractSteps(osmd, chordEvents = null) {
  const cursor = osmd.cursor;
  try { cursor.reset(); } catch (e) { /* il disegno del cursore può fallire: l'iteratore è comunque all'inizio */ }
  const it = cursor.Iterator;
  const steps = [];
  const staffIds = new Set();
  let guard = 0;
  while (!it.EndReached && guard++ < 50000) {
    const ts = it.currentTimeStamp.RealValue;
    const gmap = new Map();
    try {
      for (const g of cursor.GNotesUnderCursor()) gmap.set(g.sourceNote, g);
    } catch (e) { /* ignora */ }
    const notes = [];
    for (const ve of it.CurrentVoiceEntries || []) {
      const staffId = ve.ParentSourceStaffEntry?.ParentStaff?.idInMusicSheet ?? 0;
      const voice = ve.ParentVoice?.VoiceId ?? null;
      // articolazioni: accento (0-5), staccato/staccatissimo/spiccato (6-8)
      const arts = (ve.Articulations || []).map((a) => a?.articulationEnum);
      const accent = arts.some((a) => a >= 0 && a <= 5);
      const stacc = arts.some((a) => a >= 6 && a <= 8);
      for (const n of ve.Notes) {
        if (!n.Pitch || (n.isRest && n.isRest())) continue;
        staffIds.add(staffId);
        let dur = n.Length.RealValue;
        let tieCont = false;
        if (n.NoteTie) {
          if (n.NoteTie.StartNote !== n) tieCont = true;
          else if (n.NoteTie.Duration) dur = n.NoteTie.Duration.RealValue;
        }
        const midi = pitchToMidi(n.Pitch);
        notes.push({ midi, name: pitchName(n.Pitch, midi), staffId, hand: null, dur, tieCont, finger: null, gnote: gmap.get(n) || null, grace: !!ve.IsGrace, accent, stacc, voice });
      }
    }
    const mi = typeof it.CurrentMeasureIndex === 'number' ? it.CurrentMeasureIndex : null;
    steps.push({ ts, notes, ci: steps.length, m: mi });
    // next() sposta l'iteratore e poi ridisegna il cursore: un errore nel disegno non deve fermare la lettura
    try { cursor.next(); } catch (e) { if (!it.EndReached && it.currentTimeStamp.RealValue === ts) it.moveToNext(); }
  }
  try { cursor.reset(); } catch (e) { /* ignora */ }

  // Righe: la prima (più alta) è la mano destra, la seconda la sinistra
  const ordered = [...staffIds].sort((a, b) => a - b);
  const handOf = new Map();
  if (ordered[0] !== undefined) handOf.set(ordered[0], 'R');
  if (ordered[1] !== undefined) handOf.set(ordered[1], 'L');
  steps.forEach((s) => s.notes.forEach((n) => (n.hand = handOf.get(n.staffId) || null)));
  crossStaffHands(steps, ordered);

  // Sigle degli accordi -> note della mano sinistra
  let chordCount = 0;
  if (chordEvents && chordEvents.length) chordCount = addChords(osmd, steps, chordEvents);

  // battuta di ogni step (anche di quelli aggiunti per le sigle)
  steps.forEach((s) => { if (s.m == null) s.m = measureIndexAt(osmd, s.ts); });
  computeDt(steps);
  return finish(steps, ordered, chordCount);
}

/**
 * Note scritte "a cavallo" dei due righi (cross-staff): una voce della mano destra può scendere
 * sul rigo di sotto (es. le terzine del Chiaro di luna) e viceversa. In questi casi la mano la dice
 * la voce, non il rigo. Si usa la convenzione di MuseScore e di molti programmi: voci 1-4 nel rigo
 * superiore, 5-8 in quello inferiore, applicata solo se lo spartito la segue davvero.
 */
function crossStaffHands(steps, ordered) {
  if (ordered.length !== 2) return;
  const [top, bot] = ordered;
  let ok = 0, cross = 0, other = 0;
  steps.forEach((s) => s.notes.forEach((n) => {
    if (n.voice == null || n.voice < 1 || n.voice > 8) { other++; return; }
    const home = n.voice <= 4 ? top : bot;
    if (n.staffId === home) ok++; else cross++;
  }));
  // la convenzione deve valere per quasi tutte le note: le eccezioni sono le note scavalcate
  if (!cross || other > ok * 0.05 || cross > (ok + cross) * 0.35) return;
  steps.forEach((s) => s.notes.forEach((n) => {
    if (n.voice >= 1 && n.voice <= 8) n.hand = n.voice <= 4 ? 'R' : 'L';
  }));
}

/** Battuta che contiene l'istante ts (in semibrevi). */
export function measureIndexAt(osmd, ts) {
  const ms = osmd.Sheet?.SourceMeasures || [];
  let lo = 0, hi = ms.length - 1, ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ms[mid].AbsoluteTimestamp.RealValue <= ts + 1e-6) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

/** Durata di ogni step fino al successivo. */
export function computeDt(steps) {
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const next = steps[i + 1];
    const maxDur = Math.max(0.25, ...s.notes.map((n) => n.dur));
    s.dt = next ? Math.max(0, next.ts - s.ts) : maxDur;
    if (!next) s.dt = maxDur;
  }
}

function finish(steps, ordered, chordCount) {

  // Diteggiatura per ogni mano
  for (const hand of ['R', 'L']) {
    const events = [], times = [];
    steps.forEach((s) => {
      const ns = s.notes.filter((n) => n.hand === hand && !n.tieCont && !n.grace);
      if (ns.length) { events.push(ns); times.push(s.ts); }
    });
    assignFingering(events, hand, times);
  }
  // Le note legate di continuazione ereditano il dito della nota iniziale
  const lastFinger = new Map();
  steps.forEach((s) => s.notes.forEach((n) => {
    const key = n.hand + n.midi;
    if (!n.tieCont) lastFinger.set(key, n.finger);
    else n.finger = lastFinger.get(key) ?? null;
  }));
  // abbellimenti (acciaccature, appoggiature): il dito accanto a quello della nota principale
  steps.forEach((s) => s.notes.forEach((g) => {
    if (!g.grace || !g.hand || g.finger) return;
    const mains = s.notes.filter((n) => !n.grace && !n.tieCont && n.hand === g.hand && n.finger);
    if (!mains.length) return;
    const m = mains.reduce((a, b) => (Math.abs(b.midi - g.midi) < Math.abs(a.midi - g.midi) ? b : a));
    const dir = Math.sign(g.midi - m.midi) * (g.hand === 'R' ? 1 : -1); // mano sinistra: verso l'acuto il dito scende
    g.finger = Math.max(1, Math.min(5, m.finger + dir));
  }));

  return { steps, staffCount: chordCount ? Math.max(2, ordered.length) : ordered.length, chordCount };
}

/**
 * Inserisce le note degli accordi delle sigle: ogni accordo inizia dove è scritta la sigla
 * e resta tenuto fino alla sigla seguente (o alla fine del brano), anche attraverso le stanghette.
 */
function addChords(osmd, steps, events) {
  const ms = osmd.Sheet?.SourceMeasures || [];
  const mStart = (i) => ms[i]?.AbsoluteTimestamp?.RealValue;
  const mLen = (i) => ms[i]?.Duration?.RealValue ?? 1;
  const last = steps.length ? steps[steps.length - 1] : null;
  const endTs = ms.length ? mStart(ms.length - 1) + mLen(ms.length - 1) : (last ? last.ts + 1 : 0);
  const evs = events
    .map((e) => ({ ...e, ts: (mStart(e.measure) ?? NaN) + e.offset }))
    .filter((e) => Number.isFinite(e.ts))
    .sort((a, b) => a.ts - b.ts);
  const segs = [];
  evs.forEach((e, k) => {
    const until = k + 1 < evs.length ? evs[k + 1].ts : endTs;
    if (until - e.ts > 1e-6) segs.push({ ts: e.ts, dur: until - e.ts, chord: e.chord });
  });
  const eq = (a, b) => Math.abs(a - b) < 1e-6;
  for (const g of segs) {
    let i = steps.findIndex((s) => s.ts > g.ts - 1e-6);
    let st;
    if (i >= 0 && eq(steps[i].ts, g.ts)) st = steps[i];
    else {
      // nessun evento del cursore in quel punto: nuovo step (il cursore resta sul precedente)
      const at = i < 0 ? steps.length : i;
      st = { ts: g.ts, notes: [], ci: at > 0 ? steps[at - 1].ci : 0, extra: true };
      steps.splice(at, 0, st);
    }
    for (const midi of voiceChord(g.chord)) {
      st.notes.push({ midi, name: midiName(midi), staffId: 'chord', hand: 'L', dur: g.dur, tieCont: false,
        finger: null, gnote: null, grace: false, chord: g.chord.name });
    }
  }
  return segs.length;
}

/** Tempo iniziale in BPM (semiminime al minuto). */
export function getBpm(osmd) {
  const sh = osmd.Sheet;
  const cands = [sh?.DefaultStartTempoInBpm, sh?.SourceMeasures?.[0]?.TempoInBPM, sh?.userStartTempoInBPM];
  for (const c of cands) if (c && c > 10 && c < 400) return c;
  return 90;
}

/** Colora una nota grafica (testa, gambo) nello SVG. color=null ripristina. */
export function colorGNote(gnote, color) {
  if (!gnote || typeof gnote.getSVGGElement !== 'function') return;
  const g = gnote.getSVGGElement();
  if (!g) return;
  g.querySelectorAll('path, rect, ellipse').forEach((el) => {
    el.style.fill = color || '';
    el.style.stroke = color || '';
  });
}
