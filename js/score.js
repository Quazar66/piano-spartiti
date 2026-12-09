// Estrazione degli eventi musicali ("step") dallo spartito renderizzato da OSMD.
import { assignFingering } from './fingering.js';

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
export function extractSteps(osmd) {
  const cursor = osmd.cursor;
  cursor.reset();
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
        notes.push({ midi, name: pitchName(n.Pitch, midi), staffId, hand: null, dur, tieCont, finger: null, gnote: gmap.get(n) || null, grace: !!ve.IsGrace });
      }
    }
    steps.push({ ts, notes });
    cursor.next();
  }
  cursor.reset();

  // Righe: la prima (più alta) è la mano destra, la seconda la sinistra
  const ordered = [...staffIds].sort((a, b) => a - b);
  const handOf = new Map();
  if (ordered[0] !== undefined) handOf.set(ordered[0], 'R');
  if (ordered[1] !== undefined) handOf.set(ordered[1], 'L');
  steps.forEach((s) => s.notes.forEach((n) => (n.hand = handOf.get(n.staffId) || null)));

  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const next = steps[i + 1];
    const maxDur = Math.max(0.25, ...s.notes.map((n) => n.dur));
    s.dt = next ? Math.max(0, next.ts - s.ts) : maxDur;
    if (!next) s.dt = maxDur;
  }

  // Diteggiatura per ogni mano
  for (const hand of ['R', 'L']) {
    const events = steps
      .map((s) => s.notes.filter((n) => n.hand === hand && !n.tieCont && !n.grace))
      .filter((ns) => ns.length);
    assignFingering(events, hand);
  }
  // Le note legate di continuazione ereditano il dito della nota iniziale
  const lastFinger = new Map();
  steps.forEach((s) => s.notes.forEach((n) => {
    const key = n.hand + n.midi;
    if (!n.tieCont) lastFinger.set(key, n.finger);
    else n.finger = lastFinger.get(key) ?? null;
  }));

  return { steps, staffCount: ordered.length };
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
