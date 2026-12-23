// Suono: pianoforte campionato (Salamander Grand Piano via Tone.js) con
// sintetizzatore di riserva se i campioni non si caricano.

const SAMPLE_BASE = 'https://tonejs.github.io/audio/salamander/';
let synth = null;
let sampler = null;
let started = false;
let statusCb = () => {};
const recent = new Map(); // midi -> istante dell'ultima esecuzione (per filtrare il microfono)

export function onAudioStatus(cb) { statusCb = cb; }

function sampleUrls() {
  const urls = { A0: 'A0.mp3' };
  for (let o = 1; o <= 7; o++) {
    urls[`C${o}`] = `C${o}.mp3`;
    urls[`D#${o}`] = `Ds${o}.mp3`;
    urls[`F#${o}`] = `Fs${o}.mp3`;
    urls[`A${o}`] = `A${o}.mp3`;
  }
  urls.C8 = 'C8.mp3';
  return urls;
}

export async function initAudio() {
  if (started || !window.Tone) return;
  started = true;
  try { await Tone.start(); } catch (e) { /* il contesto partirà al prossimo tocco */ }
  synth = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'triangle8' },
    envelope: { attack: 0.005, decay: 0.4, sustain: 0.15, release: 0.8 },
  }).toDestination();
  synth.volume.value = -10;
  statusCb('synth');
  try {
    const s = new Tone.Sampler({
      urls: sampleUrls(),
      baseUrl: SAMPLE_BASE,
      release: 1.2,
      onload: () => { sampler = s; statusCb('piano'); },
      onerror: () => statusCb('synth'),
    }).toDestination();
  } catch (e) {
    statusCb('synth');
  }
}

export function isAudioReady() { return !!(sampler || synth); }

/** Suona una o più note MIDI per `dur` secondi. */
export function playNotes(midis, dur = 0.6, velocity = 0.8, delay = 0) {
  const inst = sampler || synth;
  if (!inst || !midis.length) return;
  if (Tone.context.state !== 'running') Tone.start();
  const names = midis.map((m) => Tone.Frequency(m, 'midi').toNote());
  const now = performance.now();
  midis.forEach((m) => recent.set(m, now + (delay + dur) * 1000));
  try {
    inst.triggerAttackRelease(names, Math.max(0.12, dur), Tone.now() + 0.01 + delay, velocity);
  } catch (e) { /* nota fuori estensione */ }
}

/** true se l'app ha appena suonato questa nota (eco nel microfono). */
export function recentlyPlayed(midi, marginMs = 400) {
  const t = recent.get(midi);
  return t !== undefined && performance.now() < t + marginMs;
}

export function stopAll() {
  try { (sampler || synth)?.releaseAll(); } catch (e) { /* niente */ }
}

// ---------- metronomo ----------
const clicks = new Set();
function rawCtx() {
  if (!window.Tone) return null;
  try { return Tone.getContext().rawContext; } catch (e) { return null; }
}
/** Clic del metronomo fra `delay` secondi (accent = primo tempo della battuta). */
export function metroClick(delay = 0, accent = false) {
  const ctx = rawCtx();
  if (!ctx) return;
  if (ctx.state !== 'running') { try { Tone.start(); } catch (e) { /* niente */ } }
  const t = ctx.currentTime + Math.max(0, delay) + 0.005;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'square';
  osc.frequency.value = accent ? 1760 : 1175;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(accent ? 0.32 : 0.2, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  osc.connect(g).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.06);
  clicks.add(osc);
  osc.onended = () => clicks.delete(osc);
}
/** Annulla i clic già programmati (pausa). */
export function stopClicks() {
  for (const o of clicks) { try { o.stop(); } catch (e) { /* già fermo */ } }
  clicks.clear();
}
