// Piano Spartiti — logica principale
import { extractSteps, getBpm, colorGNote, computeDt } from './score.js';
import { readRepeatMarks, hasRepeats, playOrder, expandSteps } from './repeats.js';
import { libGet, libPut, libAll, libDelete, pieceId } from './library.js';
import { initAudio, playNotes, onAudioStatus, recentlyPlayed, stopAll, metroClick, stopClicks } from './audio.js';
import { Keyboard } from './keyboard.js';
import { Hands } from './hands.js';
import { MidiInput, MicInput } from './input.js';
import { PdfView } from './pdf.js';
import { extractChordEvents, italianName, readScoreXml, stripBadHarmony, stripOctaveShifts, simplifyForDisplay, parseChordName } from './chords.js';
import { transposeXml, transposeLabel } from './transpose.js';
import { readExpression, buildExpression, tempoMap } from './expression.js';
import { analyzeHarmony, degreeOf, resolveKeys } from './harmony.js';

const $ = (s) => document.querySelector(s);
const COLORS = { R: '#1d6fe0', L: '#e2780a', ok: '#18a34a', bad: '#dc2626', time: '#d97706' };

const S = {
  osmd: null,
  steps: [],
  idx: 0,
  cursorIdx: 0,
  mode: 'listen', // 'listen' | 'practice'
  hands: 'both', // 'both' | 'R' | 'L'
  accomp: true,
  playing: false,
  timer: null,
  speed: 1,
  bpm: 100,
  staffCount: 0,
  zoom: window.innerWidth < 600 ? 0.6 : window.innerWidth < 1000 ? 0.8 : 1,
  results: new Map(),
  stats: { ok: 0, bad: 0 },
  waiting: null,
  showFing: true,
  handView: localStorage.getItem('handView') !== '0', // mani del pianista sulla tastiera
  loaded: false,
  current: [], // note grafiche evidenziate ora
  lastWidth: window.innerWidth,
  inputLabel: '👆 Tocco',
  pdf: false, // true quando è aperto un PDF (sola lettura)
  sel: null, // sezione da ripetere: { from, to } (indici di battuta)
  picking: null, // selezione in corso: { from? }
  loops: 0, // giri completati della sezione in ascolto
  loop: localStorage.getItem('loop') === '1', // ripetizione automatica in ascolto
  repMarks: null, // ritornelli e salti letti dal MusicXML
  hasRep: false,
  repeats: localStorage.getItem('repeats') !== '0', // segui ritornelli, D.C., D.S.
  metro: localStorage.getItem('metro') === '1', // metronomo in ascolto
  prog: localStorage.getItem('prog') === '1', // velocità progressiva sulla sezione
  pieceId: null, // brano nella libreria
  content: null, // file del brano aperto (originale, non trasposto)
  label: '',
  transpose: 0, // semitoni
  fingers: {}, // diteggiatura scelta dall'utente: chiave nota -> dito
  exprRaw: null, // dinamiche e pedale letti dal MusicXML
  expr: null,
  exprOn: localStorage.getItem('expr') !== '0',
  vol: { R: volPref('volR'), L: volPref('volL') }, // volume delle due mani (0..1)
  timed: localStorage.getItem('timed') === '1', // esercizio a tempo
  tp: null, // esercizio a tempo in corso
  tdet: { early: 0, late: 0, short: 0 },
};
function volPref(k) { const v = parseInt(localStorage.getItem(k), 10); return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) / 100 : 1; }
const pdfView = new PdfView($('#pdfView'));

// ---------- utilità ----------
let toastTimer;
function toast(msg, ms = 3000) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
const practiced = (hand) => S.hands === 'both' || S.hands === hand;
// nota suonata/mostrata dall'app come accompagnamento
const isAccomp = (n) => !n.hand || !practiced(n.hand);
const visible = (n) => !isAccomp(n) || S.accomp;
// durata di una semibreve in secondi (al tempo dello step, se il brano cambia tempo)
const wholeSec = (st) => 240 / ((st && st.bpm) || S.bpm) / S.speed;

// ---------- tastiera ----------
const kb = new Keyboard($('#keyboard'), (m) => onNoteOn(m, 'touch'), (m) => onNoteOff(m, 'touch'));
const hands = new Hands(kb);
kb.onLayout = () => hands.render(false);
function syncHandView() {
  const on = S.handView && !S.pdf;
  $('#keyboard').classList.toggle('with-hands', on);
  $('#btnHandView').classList.toggle('on', S.handView);
  hands.enabled = on;
  if (on) hands.render(false);
}

// ---------- vista 3D (tastiera e mani in prospettiva) ----------
let p3d = null; // Piano3D, caricato solo quando serve
let p3dLoading = null;
// inoltra alla tastiera 2D e, se attiva, a quella 3D
const view = {
  setRange(lo, hi) { kb.setRange(lo, hi); p3d?.setRange(lo, hi); },
  clear() { kb.clear(); p3d?.clear(); },
  highlight(m, hand, finger, acc) { kb.highlight(m, hand, finger, acc); p3d?.highlight(m, hand, finger, acc); },
  reveal(ms) { kb.reveal(ms); },
  flash(m, kind) { kb.flash(m, kind); p3d?.flash(m, kind); },
  pulse(ms) { kb.pulse(ms); p3d?.pulse(ms); },
  press(m, on) { kb.keys.get(m)?.classList.toggle('pressed', on); p3d?.press(m, 'midi', on); },
  resetHands() { hands.reset(); p3d?.resetHands(); },
};
const webglOk = (() => {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
})();
S.view3d = webglOk && localStorage.getItem('view3d') !== '0';

async function ensure3d() {
  if (p3d) return p3d;
  if (!p3dLoading) {
    p3dLoading = (async () => {
      const { Piano3D } = await import('./piano3d.js');
      const p = new Piano3D($('#piano3d'), (m) => onNoteOn(m, 'touch'), (m) => onNoteOff(m, 'touch'));
      await p.init();
      return p;
    })();
  }
  try {
    p3d = await p3dLoading;
  } catch (e) {
    console.error(e);
    p3dLoading = null;
    S.view3d = false;
    toast('⚠️ Vista 3D non disponibile su questo dispositivo: uso la tastiera 2D', 4500);
    syncView();
    return null;
  }
  // allinea la vista 3D allo stato attuale
  if (S.steps.length) {
    const all = S.steps.flatMap((st) => st.notes.map((n) => n.midi));
    p3d.setRange(Math.min(...all), Math.max(...all));
  } else p3d.setRange(48, 83);
  if (S.loaded) showStep(S.idx);
  return p3d;
}

function syncView() {
  const on = S.view3d && webglOk;
  document.body.classList.toggle('v3d', on);
  $('#btn3D').classList.toggle('on', on);
  $('#btn3D').hidden = !webglOk;
  $('#btnHandView').hidden = on;
  if (on && (S.loaded || S.pdf)) ensure3d();
}

// ---------- audio ----------
onAudioStatus((s) => {
  $('#audioStatus').innerHTML = s === 'piano' ? '🎹 <span class="t">Pianoforte</span>' : '🔈 <span class="t">Sintetizzatore</span>';
  $('#audioStatus').title = s === 'piano' ? 'Suono: pianoforte campionato' : 'Suono: sintetizzatore (il pianoforte si carica con la connessione)';
  if (s === 'piano') toast('Suono di pianoforte pronto');
});
const unlockAudio = () => initAudio();
document.addEventListener('pointerdown', unlockAudio, { once: true });
document.addEventListener('keydown', unlockAudio, { once: true });

/**
 * Suona le note di uno step: durata (staccato, pedale), intensità (dinamiche, accenti)
 * e volume della mano. st = step a cui appartengono (per leggere dinamiche e pedale).
 */
function playGroup(notes, st) {
  const W = wholeSec(st);
  const ex = S.exprOn && S.expr && st ? S.expr : null;
  const t = st ? (st.ots ?? st.ts) : 0;
  const pEnd = ex ? ex.pedalEnd(t) : null;
  const base = ex && ex.hasDyn ? Math.min(1, ex.velocity(t) * 1.15) : 0.8;
  // abbellimenti: suonati appena prima della nota principale, che slitta di poco
  const hasGrace = notes.some((n) => n.grace) && notes.some((n) => !n.grace);
  const gd = hasGrace ? Math.min(0.09, ((st?.dt ?? 0.25) * W) / 3) : 0;
  // raggruppa per durata e intensità per suonare insieme le note dell'accordo
  const groups = new Map();
  notes.forEach((n) => {
    const hv = S.vol[n.hand === 'L' ? 'L' : 'R'];
    if (hv <= 0) return;
    let dur = n.dur;
    if (ex && n.stacc) dur *= 0.45;
    if (pEnd != null) dur = Math.max(dur, pEnd - t); // pedale abbassato: la nota risuona fino al rilascio
    const grace = hasGrace && n.grace;
    const d = grace ? Math.min(0.12, gd * 1.4) : Math.min(n.chord ? 16 : pEnd != null ? 10 : 6, dur * W);
    const v = Math.min(1, base + (ex && n.accent ? 0.14 : 0)) * Math.pow(hv, 1.5) * (grace ? 0.85 : 1);
    const delay = hasGrace && !n.grace ? gd : 0;
    const k = d.toFixed(3) + '|' + v.toFixed(3) + '|' + delay;
    if (!groups.has(k)) groups.set(k, { d, v, delay, midis: [] });
    groups.get(k).midis.push(n.midi);
  });
  groups.forEach((g) => playNotes(g.midis, g.d, g.v, g.delay));
}

// ---------- caricamento ----------
function ensureOsmd() {
  if (S.osmd) return S.osmd;
  if (!window.opensheetmusicdisplay) throw new Error('Libreria spartiti non caricata (serve la connessione la prima volta).');
  S.osmd = new opensheetmusicdisplay.OpenSheetMusicDisplay($('#score'), {
    autoResize: false,
    backend: 'svg',
    drawTitle: true,
    drawComposer: true,
    drawPartNames: false,
    drawingParameters: 'default',
    followCursor: false,
    cursorsOptions: [{ type: 0, color: '#1d6fe0', alpha: 0.3, follow: false }],
  });
  return S.osmd;
}

async function loadScore(content, label, opts = {}) {
  stopPlay();
  S.pieceId = null; // finché il brano non è registrato nella libreria
  $('#loading').hidden = false;
  S.content = content;
  S.label = label;
  try {
    // impostazioni salvate del brano che servono prima di disegnarlo (tonalità, diteggiatura)
    let rec = null;
    try { rec = await libGet(pieceId(content)); } catch (e) { /* libreria non disponibile */ }
    S.transpose = opts.transpose ?? rec?.transpose ?? 0;
    S.fingers = rec?.fingers ? { ...rec.fingers } : {};
    const osmd = ensureOsmd();
    exitPdf();
    syncHandView();
    $('#welcome').hidden = true;
    $('#scoreWrap').hidden = false;
    let xml = await readScoreXml(content);
    if (S.transpose) {
      const tr = xml && transposeXml(xml, S.transpose, (t) => !!parseChordName(t));
      if (tr) xml = tr.xml;
      else { S.transpose = 0; toast('⚠️ Questo spartito non si può trasporre', 4000); }
    }
    S.chordEvents = await extractChordEvents(xml || content);
    S.repMarks = xml ? readRepeatMarks(xml) : null;
    S.exprRaw = xml ? readExpression(xml) : null;
    S.keys = xml ? readKeys(xml) : [];
    // sigle non gestite da OSMD: vanno tolte prima di aprire lo spartito
    // file senza titolo (es. convertiti da PDF): si usa il nome del file, invece di "Untitled Score"
    if (xml && !xmlTitle(xml)) xml = withTitle(xml, prettyName(label)) || xml;
    const clean = xml && stripBadHarmony(xml);
    S.drawNote = '';
    const draw = async (src) => {
      await osmd.load(src);
      osmd.zoom = S.zoom;
      osmd.render();
      osmd.cursor.show();
    };
    try {
      await draw(clean || xml || content);
    } catch (e) {
      let ok = false;
      // seconda possibilità: senza le indicazioni 8va (la causa più frequente nei file convertiti da PDF)
      const noOct = xml && stripOctaveShifts(clean || xml);
      if (noOct) {
        try {
          console.warn('Spartito riaperto senza 8va:', e);
          await draw(noOct);
          ok = true;
          S.drawNote = 'ℹ️ Le indicazioni 8va di questo spartito non si possono disegnare: quelle note sono scritte alla loro altezza reale (suonano uguali)';
        } catch (e2) { e = e2; }
      }
      // terza possibilità: spartito senza sigle (gli accordi restano comunque suonabili)
      const bare = !ok && xml && stripBadHarmony(stripOctaveShifts(xml) || xml, true);
      if (bare) {
        try {
          console.warn('Spartito riaperto senza sigle:', e);
          await draw(bare);
          ok = true;
          toast('ℹ️ Le sigle degli accordi non si possono disegnare in questo spartito: restano suonabili con 🎸', 5000);
        } catch (e2) { e = e2; }
      }
      // ultima possibilità: solo le note (senza 8va, pedale, legature di frase, testi...)
      if (!ok) {
        const simple = xml && simplifyForDisplay(xml);
        if (!simple) throw e;
        console.warn('Spartito riaperto semplificato:', e);
        await draw(simple);
        S.drawNote = 'ℹ️ Alcuni segni di questo spartito non si possono disegnare (8va, pedale, legature, testi…): lo vedi semplificato, note e suono restano';
      }
    }
    S.results.clear();
    S.stats = { ok: 0, bad: 0 };
    S.idx = 0;
    S.sel = null;
    S.picking = null;
    rebuild();
    // tempo: prima quello stampato sullo spartito (♩ = 55), poi quello di riproduzione salvato nel file
    S.bpm = (xml && printedBpm(xml)) || getBpm(osmd); // tempo di partenza (i cambi sono negli step)
    let title = osmd.Sheet?.TitleString;
    if (!title || title === 'Untitled Score') title = (xml && xmlTitle(xml)) || prettyName(label) || 'Spartito';
    $('#pieceTitle').textContent = title + (S.transpose ? ` (${S.transpose > 0 ? '+' : '−'}${Math.abs(S.transpose)})` : '');
    document.title = `${title} · Piano Spartiti`;
    syncSoundBtn();
    S.loaded = true;
    ['#controls', '#keyboard', '#legend'].forEach((s) => ($(s).hidden = false));
    syncView();
    $('#btnHands').disabled = S.staffCount < 2;
    kb.layout();
    if (!S.steps.length) throw new Error('Nessuna nota trovata nello spartito.');
    await libOpened(content, label, title, !!opts.reload);
    if (opts.reload) {
      // stesso brano ridisegnato (es. trasposto): si resta dove si era
      S.idx = Math.max(0, Math.min(S.steps.length - 1, opts.idx || 0));
      if (S.mode === 'practice') startPractice();
      else showStep(S.idx);
    } else if (S.staffCount >= 2) {
      openHandDialog();
    } else {
      S.hands = 'both';
      afterHandsChosen();
    }
  } catch (e) {
    console.error(e);
    toast('⚠️ Impossibile aprire lo spartito: ' + (e.message || e), 5000);
    if (!S.loaded) { $('#welcome').hidden = false; $('#scoreWrap').hidden = true; }
  } finally {
    $('#loading').hidden = true;
  }
}

/** Nome del file reso leggibile: "firth-of-fifth_genesis" -> "Firth of fifth genesis" */
function prettyName(s) {
  if (!s) return '';
  const t = s.replace(/\.(mxl|musicxml|xml|pdf)$/i, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Aggiunge un titolo (movement-title) a uno spartito che non ne ha. */
function withTitle(xml, title) {
  if (!title) return null;
  try {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.querySelector('parsererror')) return null;
    const root = doc.documentElement;
    const mt = doc.createElement('movement-title');
    mt.textContent = title;
    const before = [...root.children].find((e) => !['work', 'movement-number'].includes(e.tagName));
    root.insertBefore(mt, before || null);
    return new XMLSerializer().serializeToString(doc);
  } catch (e) { return null; }
}

/** Armatura di ogni battuta (primo strumento): [{ fifths, mode }] */
function readKeys(xml) {
  try {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const part = doc.querySelector('part');
    if (!part) return [];
    let cur = { fifths: 0, mode: '' };
    return [...part.children].filter((e) => e.tagName === 'measure').map((m) => {
      const k = m.querySelector('attributes > key');
      const f = k?.querySelector('fifths');
      if (f) cur = { fifths: parseInt(f.textContent, 10) || 0, mode: (k.querySelector('mode')?.textContent || '').trim().toLowerCase() };
      return cur;
    });
  } catch (e) { return []; }
}

/** Titolo scritto nel file (titolo dell'opera, del movimento o testo "title" in testa). */
function xmlTitle(xml) {
  try {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const q = (s) => doc.querySelector(s)?.textContent.trim();
    const cred = [...doc.querySelectorAll('credit')].find((c) => c.querySelector('credit-type')?.textContent.trim() === 'title');
    return q('work > work-title') || q('movement-title') || cred?.querySelector('credit-words')?.textContent.trim() || null;
  } catch (e) { return null; }
}

/**
 * Tempo iniziale scritto sullo spartito (indicazione metronomica), in semiminime al minuto.
 * Alcuni programmi salvano anche un tempo di riproduzione diverso da quello stampato: vale quello stampato.
 */
function printedBpm(xml) {
  try {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const m = doc.querySelector('part metronome');
    if (!m) return null;
    const unit = m.querySelector('beat-unit')?.textContent.trim();
    const pm = parseFloat(m.querySelector('per-minute')?.textContent);
    const UNIT = { whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25, breve: 8 };
    if (!unit || !(pm > 0) || !UNIT[unit]) return null;
    const dots = m.querySelectorAll('beat-unit-dot').length;
    const q = UNIT[unit] * (dots === 1 ? 1.5 : dots === 2 ? 1.75 : 1);
    const bpm = pm * q;
    return bpm > 10 && bpm < 400 ? bpm : null;
  } catch (e) { return null; }
}

/** Ricava gli step dallo spartito renderizzato (anche dopo un nuovo render). */
function rebuild() {
  let { steps, staffCount } = extractSteps(S.osmd, chordsActive() ? S.chordEvents : null);
  steps.forEach((st) => { st.ots = st.ts; }); // istante nello spartito (non cambia con i ritornelli)
  // cambi di tempo (♩ = 69 … ♩ = 150): ogni step porta il suo
  const tm = S.exprRaw ? tempoMap(S.exprRaw, mStart) : [];
  if (tm.length) {
    let k = -1;
    steps.forEach((st) => {
      while (k + 1 < tm.length && tm[k + 1].t <= st.ts + 1e-6) k++;
      st.bpm = k >= 0 ? tm[k].bpm : tm[0].bpm;
    });
  }
  applyFingers(steps);
  S.expr = S.exprRaw ? buildExpression(S.exprRaw, mStart) : null;
  // ritornelli, finali di 1ª/2ª volta, D.C., D.S.: gli step seguono l'ordine di esecuzione
  const nMeas = S.osmd.Sheet.SourceMeasures.length;
  S.hasRep = hasRepeats(S.repMarks) && S.repMarks.length === nMeas;
  if (S.hasRep && S.repeats) {
    steps = expandSteps(steps, playOrder(S.repMarks), mStart, mLenReal);
    computeDt(steps);
  } else steps.forEach((st) => { st.mt = mStart(st.m); st.pass = 1; });
  syncRepeatsBtn();
  S.steps = steps;
  S.staffCount = staffCount;
  syncChords();
  annotateItalianChords();
  S.harm = null; // analisi armonica: si ricalcola quando serve
  S.cursorIdx = 0;
  S.current = [];
  view.resetHands();
  drawSel();
  const all = steps.flatMap((s) => s.notes.map((n) => n.midi));
  if (all.length) view.setRange(Math.min(...all), Math.max(...all));
  recolorResults();
}

function readFile(file) {
  if (!file) return;
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
    file.arrayBuffer().then((buf) => loadPdf(new Uint8Array(buf), file.name.replace(/\.[^.]+$/, '')));
    return;
  }
  const isMxl = /\.mxl$/i.test(file.name);
  const r = new FileReader();
  r.onload = () => loadScore(r.result, file.name.replace(/\.[^.]+$/, ''));
  r.onerror = () => toast('⚠️ Errore nella lettura del file');
  if (isMxl) r.readAsBinaryString(file); else r.readAsText(file);
}
['#fileInput', '#fileInput2'].forEach((sel) => $(sel).addEventListener('change', (e) => {
  readFile(e.target.files[0]);
  e.target.value = '';
}));

// ---------- PDF (sola lettura) ----------
async function loadPdf(data, label) {
  stopPlay();
  S.pieceId = null;
  clearTimeout(S.timer);
  S.waiting = null;
  $('#loading').hidden = false;
  // copia del PDF per poterlo salvare e caricare sul convertitore (pdf.js si "prende" i dati originali)
  S.pdfFile = { blob: new Blob([data.slice()], { type: 'application/pdf' }), name: (label || 'spartito') + '.pdf' };
  try {
    $('#welcome').hidden = true;
    $('#scoreWrap').hidden = true;
    $('#pdfView').hidden = false;
    $('#pdfBar').hidden = false;
    document.body.classList.add('pdf-mode');
    const pages = await pdfView.load(data);
    S.pdf = true;
    S.loaded = false;
    S.steps = [];
    $('#pieceTitle').textContent = label;
    document.title = `${label} · Piano Spartiti`;
    ['#controls', '#keyboard'].forEach((s) => ($(s).hidden = false));
    view.setRange(48, 83);
    view.clear();
    view.resetHands();
    p3d?.setPlaying([]);
    syncHandView();
    syncView();
    $('#fingerPanel').hidden = true;
    toast(`📄 PDF aperto (${pages} ${pages === 1 ? 'pagina' : 'pagine'}). Per suonarlo premi 🔄 Converti in MusicXML`, 4500);
  } catch (e) {
    console.error(e);
    exitPdf();
    if (!S.loaded) { $('#welcome').hidden = false; }
    toast('⚠️ Impossibile aprire il PDF: ' + (e.message || e), 5000);
  } finally {
    $('#loading').hidden = true;
  }
}
function exitPdf() {
  if (!S.pdf && $('#pdfView').hidden) return;
  pdfView.close();
  S.pdf = false;
  document.body.classList.remove('pdf-mode');
  $('#pdfView').hidden = true;
  $('#pdfBar').hidden = true;
}
$('#btnConvert').addEventListener('click', () => {
  $('#btnPdfSave').hidden = !S.pdfFile;
  $('#convertDialog').showModal();
});
$('#btnPdfSave').addEventListener('click', () => {
  if (!S.pdfFile) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(S.pdfFile.blob);
  a.download = S.pdfFile.name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
});
$('#btnOpenConverted').addEventListener('click', () => {
  $('#convertDialog').close();
  $('#fileInput').click();
});
$('#btnConvertHome').addEventListener('click', () => {
  $('#btnPdfSave').hidden = true;
  $('#convertDialog').showModal();
});

// ---------- ritorno alla schermata iniziale ----------
// Il brano aperto resta in memoria: dalla schermata iniziale si può tornarci dov'eri.
const HOME_HIDE = ['#scoreWrap', '#controls', '#keyboard', '#legend', '#fingerPanel', '#chordNow', '#harmPanel', '#pdfView', '#pdfBar'];
function goHome() {
  if ($('#welcome').hidden === false) return;
  stopPlay();
  clearTimeout(S.timer);
  S.waiting = null;
  const wasPdf = S.pdf;
  S.home = wasPdf ? (S.pdfFile ? { pdf: true, title: $('#pieceTitle').textContent } : null)
    : (S.loaded ? { title: $('#pieceTitle').textContent, idx: S.idx } : null);
  if (wasPdf) exitPdf();
  S.loaded = false; // niente note dal pianoforte/microfono mentre sei nel menu
  HOME_HIDE.forEach((s) => ($(s).hidden = true));
  document.body.classList.remove('v3d');
  view.clear?.();
  $('#welcome').hidden = false;
  $('#btnHome').hidden = true;
  $('#btnHands').disabled = true;
  $('#pieceTitle').textContent = 'Piano Spartiti';
  document.title = 'Piano Spartiti';
  $('#resume').hidden = !S.home;
  if (S.home) $('#resumeTitle').textContent = S.home.title;
  renderRecent();
  $('#main').scrollTop = 0;
}
async function resumePiece() {
  const h = S.home;
  if (!h) return;
  if (h.pdf) { loadPdf(await S.pdfFile.blob.arrayBuffer(), S.pdfFile.name.replace(/\.pdf$/i, '')); return; }
  $('#welcome').hidden = true;
  ['#scoreWrap', '#controls', '#keyboard', '#legend'].forEach((s) => ($(s).hidden = false));
  $('#pieceTitle').textContent = h.title;
  document.title = `${h.title} · Piano Spartiti`;
  $('#btnHands').disabled = S.staffCount < 2;
  S.loaded = true;
  syncView();
  syncHandView();
  kb.layout();
  S.idx = h.idx || 0;
  if (S.mode === 'practice') startPractice(); else showStep(S.idx);
}
$('#btnHome').addEventListener('click', goHome);
$('.brand').addEventListener('click', () => { if (S.loaded || S.pdf) goHome(); });
$('#btnResume').addEventListener('click', resumePiece);
// il pulsante 🏠 compare quando c'è uno spartito aperto
new MutationObserver(() => { $('#btnHome').hidden = !$('#welcome').hidden; })
  .observe($('#welcome'), { attributes: true, attributeFilter: ['hidden'] });

document.querySelectorAll('.howto').forEach((a) => a.addEventListener('click', (e) => {
  e.preventDefault();
  $('#convertDialog').showModal();
}));
$('#btnPageUp').addEventListener('click', () => pdfView.turn(-1));
$('#btnPageDown').addEventListener('click', () => pdfView.turn(1));

async function loadExample() {
  try {
    const res = await fetch('esempi/inno-alla-gioia.musicxml');
    loadScore(await res.text(), 'Inno alla gioia');
  } catch (e) { toast('⚠️ Esempio non disponibile'); }
}
$('#btnExample').addEventListener('click', loadExample);
$('#btnExample2').addEventListener('click', loadExample);

// ---------- scelta mani ----------
function openHandDialog() {
  const d = $('#handDialog');
  d.querySelector(`input[value="${S.hands}"]`).checked = true;
  $('#chkAccomp').checked = S.accomp;
  syncAccomp();
  d.showModal();
}
function syncAccomp() {
  const both = $('#handDialog').querySelector('input[name=hands]:checked').value === 'both';
  $('#chkAccomp').disabled = both;
}
$('#handDialog').querySelectorAll('input[name=hands]').forEach((r) => r.addEventListener('change', syncAccomp));
$('#handDialog').addEventListener('close', () => {
  S.hands = $('#handDialog').querySelector('input[name=hands]:checked').value;
  S.accomp = $('#chkAccomp').checked;
  view.resetHands();
  initAudio();
  afterHandsChosen();
});
$('#btnHands').addEventListener('click', () => { stopPlay(); openHandDialog(); });

function afterHandsChosen() {
  const lbl = { both: 'Entrambe le mani', R: 'Mano destra', L: 'Mano sinistra' }[S.hands];
  const acc = S.hands !== 'both' && S.accomp ? ' + accompagnamento' : '';
  const back = S.libMsg ? `📚 Ripreso: ${S.libMsg}` : '';
  S.libMsg = '';
  if (S.staffCount >= 2) toast(`✋ ${lbl}${acc}` + (back ? ' · ' + back : ''), back ? 4500 : undefined);
  else if (back) toast(back, 4500);
  libSaveSoon();
  // avviso sullo spartito semplificato: deve restare leggibile dopo quello delle mani
  if (S.drawNote) { const m = S.drawNote; S.drawNote = ''; setTimeout(() => toast(m, 6500), back ? 4600 : 3100); }
  if (S.mode === 'practice') startPractice();
  else showStep(S.idx);
}

// ---------- cursore e visualizzazione ----------
function moveCursorTo(i) {
  const c = S.osmd.cursor;
  i = S.steps[i]?.ci ?? i; // gli step aggiunti per le sigle non hanno una posizione propria del cursore
  if (i === S.cursorIdx) return;
  if (i < S.cursorIdx && (typeof c.previous !== 'function' || S.cursorIdx - i > i)) {
    c.reset();
    S.cursorIdx = 0;
  }
  // il cursore si sposta prima e si ridisegna dopo: se il disegno fallisce in un punto, si va avanti
  const step = (f) => { try { f(); } catch (e) { /* posizione grafica mancante */ } };
  while (S.cursorIdx > i) { step(() => c.previous()); S.cursorIdx--; }
  while (S.cursorIdx < i) { step(() => c.next()); S.cursorIdx++; }
  scrollToCursor();
}

function scrollToCursor() {
  const el = S.osmd.cursor.cursorElement;
  const wrap = $('#scoreWrap');
  if (!el) return;
  const r = el.getBoundingClientRect();
  const w = wrap.getBoundingClientRect();
  if (r.top < w.top + 8 || r.bottom > w.bottom - 8) {
    wrap.scrollBy({ top: r.top - w.top - 16, behavior: 'smooth' });
  }
}

function resultColor(i) {
  const r = S.results.get(i);
  return r === 'ok' ? COLORS.ok : r === 'bad' ? COLORS.bad : r === 'time' ? COLORS.time : null;
}

function colorStep(i, colorFor) {
  const st = S.steps[i];
  if (!st) return;
  st.notes.forEach((n) => { if (n.gnote) colorGNote(n.gnote, colorFor(n)); });
}

function recolorResults() {
  S.steps.forEach((st, i) => {
    const c = resultColor(i);
    if (c) colorStep(i, (n) => (isAccomp(n) ? null : c));
  });
}

function showStep(i) {
  if (!S.steps.length) return;
  i = Math.max(0, Math.min(S.steps.length - 1, i));
  // ripristina i colori dello step precedente
  if (S.current.length) {
    const prev = S.idx;
    colorStep(prev, (n) => (isAccomp(n) ? null : resultColor(prev)));
  }
  S.idx = i;
  moveCursorTo(i);
  const st = S.steps[i];
  const rc = resultColor(i);
  S.current = st.notes.filter((n) => n.gnote);
  colorStep(i, (n) => {
    if (!visible(n) || n.tieCont) return null;
    if (rc && !isAccomp(n)) return rc;
    return isAccomp(n) ? '#9a8f7c' : COLORS[n.hand] || COLORS.R;
  });
  view.clear();
  const shown = [];
  const strikeMs = Math.max(140, Math.min(320, st.dt * wholeSec(st) * 700));
  st.notes.forEach((n) => {
    if (n.tieCont || !visible(n)) return;
    view.highlight(n.midi, n.hand || 'R', S.showFing ? n.finger : null, isAccomp(n));
    kb.strike(n.midi, strikeMs); // ogni nuova pressione si vede, anche sulla stessa nota
    shown.push(n.midi);
  });
  // i tasti restano colorati per tutta la durata della nota (note tenute e legate)
  soundingNotes(i).forEach((n) => {
    if (shown.includes(n.midi)) return;
    view.highlight(n.midi, n.hand || 'R', null, isAccomp(n));
    shown.push(n.midi);
  });
  view.reveal(shown);
  // mani del pianista: ogni dito sul suo tasto (anche le note legate restano tenute)
  const hn = handNotes(i);
  const hopts = { dur: st.dt * wholeSec(st) * 1000, nums: S.showFing, show: { R: visible({ hand: 'R' }), L: visible({ hand: 'L' }) } };
  hands.update(hn, hopts);
  if (p3d) {
    p3d.updateHands(hn, hopts);
    // in ascolto i tasti suonati dall'app si abbassano; in esercizio li abbassi tu
    p3d.setPlaying(S.mode === 'listen' ? hn.map((n) => n.midi) : hn.filter((n) => n.accomp).map((n) => n.midi));
  }
  showChordNow(i);
  showExprNow(st);
  renderFingerPanel();
  showHarmNow(i);
}
/** Dinamica in vigore e pedale abbassato, accanto ai controlli. */
function showExprNow(st) {
  const el = $('#exprNow');
  const ex = S.exprOn && S.expr;
  if (!ex || !(S.expr.hasDyn || S.expr.hasPedal)) { el.hidden = true; return; }
  const t = st.ots ?? st.ts;
  const mark = S.expr.mark(t);
  const ped = S.expr.pedalEnd(t) != null;
  el.hidden = !mark && !S.expr.hasPedal;
  el.innerHTML = (mark ? `<i>${mark}</i>` : '') + (S.expr.hasPedal ? `<span class="ped${ped ? ' on' : ''}" title="Pedale di risonanza">Ped.</span>` : '');
}

/**
 * Note sotto le dita allo step i: quelle che iniziano ora più quelle iniziate prima
 * e ancora tenute (es. un accordo in semibreve mentre l'altra mano prosegue).
 */
/** Note iniziate prima dello step i e ancora in suono (comprese le legature). */
function soundingNotes(i) {
  const st = S.steps[i];
  const out = [];
  st.notes.forEach((n) => { if (n.tieCont && visible(n)) out.push(n); });
  for (let j = i - 1; j >= 0 && st.ts - S.steps[j].ts < 16; j--) {
    const sj = S.steps[j];
    sj.notes.forEach((n) => { if (visible(n) && sj.ts + n.dur > st.ts + 1e-6) out.push(n); });
  }
  return out;
}

function handNotes(i) {
  const st = S.steps[i];
  const out = [];
  const used = new Set(); // mano+dito già occupati
  const add = (n, held) => {
    if (!n.hand || !n.finger || n.grace || !visible(n)) return;
    const k = n.hand + n.finger;
    const km = n.hand + ':' + n.midi;
    if (used.has(k) || used.has(km)) return;
    used.add(k); used.add(km);
    out.push({ midi: n.midi, finger: n.finger, hand: n.hand, held, accomp: isAccomp(n) });
  };
  st.notes.filter((n) => !n.tieCont).forEach((n) => add(n, false));
  st.notes.filter((n) => n.tieCont).forEach((n) => add(n, true));
  for (let j = i - 1; j >= 0 && st.ts - S.steps[j].ts < 16; j--) {
    const sj = S.steps[j];
    sj.notes.forEach((n) => { if (!n.tieCont && sj.ts + n.dur > st.ts + 1e-6) add(n, true); });
  }
  return out;
}

function renderFingerPanel() {
  const p = $('#fingerPanel');
  if (!S.showFing || !S.loaded) { p.hidden = true; return; }
  p.hidden = false;
  const cols = [];
  let start = S.idx;
  // mostra anche un paio di step precedenti con note
  for (let back = 0; start > 0 && back < 2; start--) {
    if (S.steps[start - 1].notes.some((n) => !n.tieCont && visible(n))) back++;
  }
  for (let j = start; j < S.steps.length && cols.length < 14; j++) {
    const ns = S.steps[j].notes.filter((n) => !n.tieCont && visible(n) && n.hand);
    if (!ns.length && j !== S.idx) continue;
    cols.push({ j, ns });
  }
  const fn = (n, j) => `<span class="fn ${n.hand}${isAccomp(n) ? ' acc' : ''}${n.userFinger ? ' user' : ''}" data-k="${esc(fingerKey(S.steps[j], n))}" data-name="${esc(n.name)}" data-f="${n.finger || ''}" title="Tocca per cambiare il dito">${n.name}${n.finger ? `<b>${n.finger}</b>` : ''}</span>`;
  const row = (ns, hand, label, j) => {
    const xs = ns.filter((n) => n.hand === hand).sort((a, b) => b.midi - a.midi);
    const ch = hand === 'L' && xs.find((n) => n.chord);
    const tag = ch ? `<span class="chn">${chordLabel(ch.chord)}</span>` : '';
    return `<div class="row"><span class="h">${label}</span>${tag}${xs.map((n) => fn(n, j)).join('') || '·'}</div>`;
  };
  p.innerHTML = cols.map(({ j, ns }) => {
    const res = S.results.get(j);
    const cls = `fcol${j === S.idx ? ' cur' : ''}${res ? ' res-' + res : ''}`;
    const rows = (S.staffCount >= 2 ? [row(ns, 'R', 'MD', j), row(ns, 'L', 'MS', j)] : [row(ns, 'R', '', j)]).join('');
    return `<div class="${cls}" data-step="${j}">${rows}</div>`;
  }).join('');
  const cur = p.querySelector('.cur');
  if (cur) p.scrollLeft = Math.max(0, cur.offsetLeft - p.offsetLeft - 70);
}
$('#fingerPanel').addEventListener('click', (e) => {
  const note = e.target.closest('.fn[data-k]');
  if (note) { openFingerPop(note); return; }
  const col = e.target.closest('.fcol');
  if (!col) return;
  const j = +col.dataset.step;
  if (S.mode === 'practice' && S.timed) { stopPlay(); showStep(j); }
  else if (S.mode === 'practice') enterStep(j);
  else { stopPlay(); showStep(j); soundStep(S.steps[j]); }
});

// ---------- modalità Ascolto ----------
function soundStep(st) {
  if (!st) return;
  playGroup(st.notes.filter((n) => !n.tieCont && visible(n)), st);
}

function play() {
  if (!S.loaded) return;
  if (S.mode === 'practice') { if (S.timed) startTimed(); return; }
  initAudio();
  const { a, b } = range();
  if (S.idx < a || S.idx >= b) S.idx = a;
  S.loops = 0;
  S.playing = true;
  updatePlayBtn();
  if (S.metro) countIn(S.idx);
  else tick(S.idx);
}
/** Battuta di attacco del metronomo prima di partire. */
function countIn(i, then) {
  const st = S.steps[i];
  const beat = beatLen(st.m);
  const n = Math.max(2, Math.min(12, Math.round(nominalLen(st.m) / beat)));
  const sec = beat * wholeSec(st);
  for (let k = 0; k < n; k++) {
    metroClick(k * sec, k === 0);
    setTimeout(() => { if (S.playing) toast(`🥁 ${k + 1}`, Math.max(300, sec * 900)); }, k * sec * 1000);
  }
  S.timer = setTimeout(() => (then ? then() : tick(i)), n * sec * 1000);
}
function tick(i) {
  if (!S.playing) return;
  showStep(i);
  const st = S.steps[i];
  soundStep(st);
  if (S.metro) scheduleClicks(st);
  S.timer = setTimeout(() => {
    const { a, b } = range();
    if (i >= b) {
      if (S.loop) {
        // ripetizione automatica: si ricomincia dall'inizio (della sezione o del brano)
        S.loops++;
        let extra = '';
        if (S.prog && S.sel) {
          const sp = Math.round(S.speed * 100);
          if (sp < 100) { setSpeed(Math.min(100, sp + 5)); extra = ` · 📈 velocità ${Math.round(S.speed * 100)}%`; }
        }
        toast(`🔂 ${S.sel ? 'Battute ' + selLabel() : 'Brano'} · giro ${S.loops + 1}${extra}`, 1800);
        tick(a);
        return;
      }
      // fine: si ferma e torna all'inizio, pronto per riascoltare
      stopPlay();
      showStep(a);
      return;
    }
    tick(i + 1);
  }, st.dt * wholeSec(st) * 1000);
}
function stopPlay() {
  S.playing = false;
  S.tp = null;
  clearTimeout(S.timer);
  stopClicks();
  updatePlayBtn();
}
function updatePlayBtn() {
  const b = $('#btnPlay');
  b.textContent = S.playing ? '⏸' : '▶';
  b.title = S.playing ? 'Pausa' : 'Suona';
}

// ---------- modalità Esercizio ----------
function startPractice(go = false) {
  stopPlay();
  clearTimeout(S.timer);
  S.waiting = null;
  S.results.clear();
  S.stats = { ok: 0, bad: 0, late: 0 };
  S.tdet = { early: 0, late: 0, short: 0 };
  S.steps.forEach((_, i) => colorStep(i, () => null));
  S.current = [];
  updateStats();
  if (S.timed) {
    // a tempo: si parte con ▶ (dopo una battuta di attacco)
    showStep(range().a);
    if (go) startTimed();
    return;
  }
  enterStep(range().a);
}

// ---------- esercizio a tempo ----------
// Lo spartito scorre alla velocità scelta e tu suoni insieme: conta la nota giusta
// e anche il momento (in anticipo, in ritardo) e, con il pianoforte MIDI, quanto la tieni.
function startTimed() {
  if (!S.loaded) return;
  initAudio();
  const { a, b } = range();
  const from = S.idx > a && S.idx <= b ? S.idx : a;
  startPractice();
  S.playing = true;
  updatePlayBtn();
  countIn(from, () => timedBegin(from));
}
function timedBegin(from) {
  const { b } = range();
  const t0 = performance.now();
  const entries = [];
  const times = new Map(); // istante previsto di ogni step (il tempo può cambiare nel brano)
  let at = t0;
  for (let i = from; i <= b; i++) {
    const st = S.steps[i];
    const W = wholeSec(st) * 1000;
    times.set(i, at);
    const t = at;
    at += st.dt * W;
    const notes = st.notes.filter((n) => !n.tieCont && !n.grace && n.hand && practiced(n.hand));
    if (!notes.length) continue;
    const beatMs = beatLen(st.m) * W;
    entries.push({
      i, t, W, notes, expected: new Set(notes.map((n) => n.midi)), hit: new Map(), wrong: false,
      tol: Math.max(90, Math.min(170, beatMs * 0.16)), // scarto accettato per essere "a tempo"
      win: Math.max(220, Math.min(480, beatMs * 0.5)), // oltre questo la nota non conta per quel punto
    });
  }
  S.tp = { from, b, t0, times, entries, held: new Map() };
  timedTick(from);
}
function timedTick(i) {
  const tp = S.tp;
  if (!S.playing || !tp) return;
  showStep(i);
  const st = S.steps[i];
  const acc = st.notes.filter((n) => !n.tieCont && isAccomp(n));
  if (S.accomp && acc.length) playGroup(acc, st);
  if (S.metro) scheduleClicks(st);
  timedSweep(false);
  if (i >= tp.b) {
    const last = tp.entries[tp.entries.length - 1];
    const wait = Math.max(st.dt * wholeSec(st) * 1000, last ? last.t + last.win - performance.now() : 0) + 60;
    S.timer = setTimeout(timedEnd, wait);
    return;
  }
  const next = tp.times.get(i + 1);
  S.timer = setTimeout(() => timedTick(i + 1), Math.max(0, next - performance.now()));
}
function timedNote(midi, src) {
  const tp = S.tp;
  const now = performance.now();
  let best = null, bm = midi;
  for (const e of tp.entries) {
    if (e.done) continue;
    const d = now - e.t;
    if (d < -e.win) break;
    if (d > e.win) continue;
    let m = midi;
    let ok = e.expected.has(m) && !e.hit.has(m);
    if (!ok && src === 'mic') {
      const same = [...e.expected].find((x) => x % 12 === midi % 12 && !e.hit.has(x));
      if (same !== undefined) { m = same; ok = true; }
    }
    if (ok && (!best || Math.abs(d) < Math.abs(now - best.t))) { best = e; bm = m; }
  }
  if (best) {
    const d = now - best.t;
    best.hit.set(bm, d);
    if (src === 'mic') best.mic = true;
    view.flash(midi, Math.abs(d) <= best.tol ? 'ok' : 'hit');
    const n = best.notes.find((x) => x.midi === bm);
    if (src === 'midi' && n) tp.held.set(midi, { e: best, at: now, ms: n.dur * best.W });
    return;
  }
  view.flash(midi, 'bad');
  // nota sbagliata: vale per il punto più vicino ancora aperto
  let near = null;
  for (const e of tp.entries) {
    if (e.done || Math.abs(now - e.t) > e.win) continue;
    if (!near || Math.abs(now - e.t) < Math.abs(now - near.t)) near = e;
  }
  if (near) near.wrong = true;
}
function timedRelease(midi) {
  const tp = S.tp;
  const h = tp?.held.get(midi);
  if (!h) return;
  tp.held.delete(midi);
  const held = performance.now() - h.at;
  if (h.ms < 350 || held >= h.ms * 0.5) return;
  // nota lasciata troppo presto (meno di metà del suo valore)
  h.e.short = true;
  if (h.e.done && h.e.res === 'ok') {
    S.stats.ok--; S.stats.late++; S.tdet.short++;
    setTimedResult(h.e, 'time');
  }
}
function timedSweep(all) {
  const tp = S.tp;
  if (!tp) return;
  const now = performance.now();
  for (const e of tp.entries) {
    if (e.done) continue;
    if (!all && now <= e.t + e.win) break;
    e.done = true;
    const complete = [...e.expected].every((m) => e.hit.has(m)) || (e.mic && e.hit.size > 0);
    let res;
    if (!complete || e.wrong) { res = 'bad'; S.stats.bad++; }
    else {
      const worst = [...e.hit.values()].reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);
      if (Math.abs(worst) > e.tol) { res = 'time'; S.stats.late++; if (worst < 0) S.tdet.early++; else S.tdet.late++; }
      else if (e.short) { res = 'time'; S.stats.late++; S.tdet.short++; }
      else { res = 'ok'; S.stats.ok++; }
    }
    setTimedResult(e, res);
  }
}
function setTimedResult(e, res) {
  e.res = res;
  S.results.set(e.i, res);
  if (e.i !== S.idx) colorStep(e.i, (n) => (isAccomp(n) ? null : resultColor(e.i)));
  updateStats();
}
function timedEnd() {
  if (!S.tp) return;
  timedSweep(true);
  S.playing = false;
  S.tp = null;
  clearTimeout(S.timer);
  updatePlayBtn();
  showStep(range().a);
  if (S.sel) sectionDone(); else finishPractice();
}
/** Riepilogo dell'esercizio: { tot, pct, html } */
function practiceSummary() {
  const st = S.stats;
  const tot = st.ok + st.bad + (st.late || 0);
  const pct = tot ? Math.round((st.ok / tot) * 100) : 0;
  let html = `Note e accordi giusti${S.timed ? ' e a tempo' : ''}: <b>${st.ok}</b> su <b>${tot}</b>`;
  if (S.timed) {
    const d = S.tdet;
    const why = [d.early && `${d.early} in anticipo`, d.late && `${d.late} in ritardo`, d.short && `${d.short} tenute troppo poco`].filter(Boolean).join(', ');
    html += `<br>⏱ Fuori tempo: <b>${st.late || 0}</b>${why ? ` (${why})` : ''} · sbagliate o mancate: <b>${st.bad}</b>`;
  }
  return { tot, pct, html };
}

function enterStep(i) {
  clearTimeout(S.timer);
  S.waiting = null;
  const { a, b } = range();
  if (i > b) { if (S.sel) sectionDone(); else finishPractice(); return; }
  if (i < a) i = a;
  showStep(i);
  const st = S.steps[i];
  const expected = st.notes.filter((n) => !n.tieCont && !n.grace && n.hand && practiced(n.hand));
  const acc = st.notes.filter((n) => !n.tieCont && isAccomp(n));
  if (!expected.length) {
    // nessuna nota da suonare per l'utente: l'app suona l'accompagnamento e prosegue
    if (S.accomp && acc.length) {
      playGroup(acc, st);
      S.timer = setTimeout(() => enterStep(i + 1), st.dt * wholeSec(st) * 1000);
    } else {
      S.timer = setTimeout(() => enterStep(i + 1), 0);
    }
    return;
  }
  S.waiting = { i, st, expected: new Set(expected.map((n) => n.midi)), matched: new Set(), acc, accPlayed: false, wrong: false, lastHint: 0 };
}

function judge(ok) {
  const w = S.waiting;
  if (!w) return;
  S.waiting = null;
  S.results.set(w.i, ok ? 'ok' : 'bad');
  if (ok) S.stats.ok++; else S.stats.bad++;
  updateStats();
  showStep(w.i);
  S.timer = setTimeout(() => enterStep(w.i + 1), ok ? 180 : 450);
}

function updateStats() {
  const tot = S.stats.ok + S.stats.bad + (S.stats.late || 0);
  $('#statOk').textContent = S.stats.ok;
  $('#statBad').textContent = S.stats.bad;
  $('#statLate').textContent = S.stats.late || 0;
  $('#statLateBox').hidden = !S.timed;
  $('#statPct').textContent = tot ? Math.round((S.stats.ok / tot) * 100) + '%' : '–';
}

function finishPractice() {
  S.waiting = null;
  const { tot, pct, html } = practiceSummary();
  const msg = pct >= 95 ? 'Perfetto! 🌟' : pct >= 80 ? 'Molto bene! 👏' : pct >= 60 ? 'Buon lavoro, continua così! 💪' : 'Riprova con calma, magari a velocità ridotta. 🐢';
  if (tot) libHistory({ sec: null, pct, ok: S.stats.ok, tot, timed: S.timed });
  $('#doneText').innerHTML = `${html}<br>Precisione: <b>${pct}%</b><br>${msg}`;
  $('#doneDialog').showModal();
}
$('#doneDialog').addEventListener('close', () => {
  if ($('#doneDialog').returnValue === 'again') startPractice(true);
});

// ---------- ingresso note ----------
const heldMidi = new Set();
function onNoteOn(midi, src) {
  if (src === 'mic' && recentlyPlayed(midi)) return; // eco dell'accompagnamento
  initAudio();
  if (src === 'touch') playNotes([midi], 0.9);
  if (src === 'midi') { heldMidi.add(midi); view.press(midi, true); }
  if (S.mode === 'practice' && S.tp) { timedNote(midi, src); return; }
  const w = S.waiting;
  if (S.mode !== 'practice' || !w) { view.flash(midi, 'hit'); return; }

  let m = midi;
  let match = w.expected.has(m);
  if (!match && src === 'mic') {
    // il microfono confonde spesso l'ottava: accetta la stessa nota in altra ottava
    const same = [...w.expected].find((e) => e % 12 === m % 12);
    if (same !== undefined) { m = same; match = true; }
  }
  if (match) {
    w.matched.add(m);
    view.flash(midi, 'ok');
    if (S.accomp && !w.accPlayed && w.acc.length) { w.accPlayed = true; playGroup(w.acc, w.st); }
    // con il microfono si riconosce una nota alla volta: basta una nota dell'accordo
    const complete = src === 'mic' || [...w.expected].every((e) => w.matched.has(e));
    if (complete) judge(!w.wrong);
  } else {
    view.flash(midi, 'bad');
    // nota sbagliata: l'esercizio non va avanti finché non suoni quella giusta;
    // se è un accordo va rifatto tutto, non solo le note mancanti
    w.wrong = true;
    const chord = w.expected.size > 1;
    w.matched.clear();
    toast(chord ? '✘ Nota sbagliata: rifai tutto l\'accordo' : '✘ Nota sbagliata: riprova', 1500);
    repropose(w);
  }
}
/** Ripropone la nota (o l'accordo) da suonare: la evidenzia e la fa sentire. */
function repropose(w) {
  setTimeout(() => {
    if (S.waiting !== w) return;
    const todo = [...w.expected].filter((m) => !w.matched.has(m));
    if (!todo.length) return;
    view.pulse(todo);
    const now = Date.now();
    if (now - w.lastHint > 1200) {
      w.lastHint = now;
      playNotes(todo, 0.7);
    }
  }, 450);
}
function onNoteOff(midi, src) {
  if (src === 'midi') { heldMidi.delete(midi); view.press(midi, false); if (S.tp) timedRelease(midi); }
}

// tastiera del computer (comodo per provare): A W S E D F T G Y H U J K = Do4..Do5
const PC_KEYS = 'awsedftgyhujk';
document.addEventListener('keydown', (e) => {
  if (e.repeat || e.target.closest('input, dialog') || e.ctrlKey || e.metaKey) return;
  if (S.pdf && (e.key === 'PageDown' || e.key === 'ArrowDown' && e.altKey)) { e.preventDefault(); pdfView.turn(1); return; }
  if (S.pdf && (e.key === 'PageUp' || e.key === 'ArrowUp' && e.altKey)) { e.preventDefault(); pdfView.turn(-1); return; }
  if (e.code === 'Space' && S.loaded) { e.preventDefault(); if (!$('#btnPlay').hidden && !$('#btnPlay').disabled) $('#btnPlay').click(); return; }
  if (S.loaded && !e.altKey && !e.shiftKey) {
    const go = { ArrowLeft: '#btnPrev', ArrowRight: '#btnNext', Home: '#btnRestart' }[e.key];
    if (go) { e.preventDefault(); $(go).click(); return; }
  }
  const k = PC_KEYS.indexOf(e.key.toLowerCase());
  if (k >= 0 && (S.loaded || S.pdf)) onNoteOn(60 + k, 'touch');
});

// MIDI
function updateInputStatus() {
  const pill = $('#inputStatus');
  pill.classList.remove('midi', 'mic');
  const devs = midi.connected();
  if (devs.length) { pill.textContent = '🎹 ' + devs[0]; pill.classList.add('midi'); }
  else if (mic.active) { pill.textContent = '🎤 Microfono'; pill.classList.add('mic'); }
  else pill.textContent = '👆 Tocco';
}
const midi = new MidiInput({
  onNoteOn,
  onNoteOff,
  onChange: (type, name) => {
    if (type === 'connected' || type === 'found') toast(`🎹 Pianoforte collegato: ${name}`, 4000);
    else if (type === 'disconnected') toast(`🔌 Pianoforte scollegato: ${name}`);
    updateInputStatus();
  },
});
const mic = new MicInput({ onNoteOn, onNoteOff });

$('#btnMic').addEventListener('click', async () => {
  if (mic.active) {
    mic.stop();
    $('#btnMic').classList.remove('on');
    toast('🎤 Microfono spento');
  } else {
    try {
      await mic.start();
      $('#btnMic').classList.add('on');
      toast('🎤 Microfono attivo: suona una nota alla volta (meglio con le cuffie)', 4000);
    } catch (e) {
      toast('⚠️ Microfono non disponibile: ' + (e.message || e), 4500);
    }
  }
  updateInputStatus();
});

// ---------- controlli ----------
$('.seg').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-mode]');
  if (!b) return;
  setMode(b.dataset.mode);
});
function setMode(m) {
  S.mode = m;
  document.querySelectorAll('.seg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
  stopPlay();
  clearTimeout(S.timer);
  S.waiting = null;
  const practice = m === 'practice';
  $('#btnPlay').hidden = practice && !S.timed;
  $('#btnLoop').hidden = practice;
  $('#btnTimed').hidden = !practice;
  $('#stats').hidden = !practice;
  if (!S.loaded) return;
  if (practice) {
    initAudio();
    startPractice();
    if (S.timed) toast('⏱ Esercizio a tempo: premi ▶ e, dopo una battuta di attacco, suona insieme allo spartito che scorre', 4500);
    else toast(midi.connected().length ? '🎯 Suona le note evidenziate sul pianoforte' : '🎯 Suona le note evidenziate (pianoforte MIDI, microfono o tasti a schermo)', 3500);
  } else {
    S.results.clear();
    S.steps.forEach((_, i) => colorStep(i, () => null));
    S.current = [];
    showStep(S.idx);
  }
}

$('#btnPlay').addEventListener('click', () => (S.playing ? stopPlay() : play()));
$('#btnRestart').addEventListener('click', () => {
  if (S.mode === 'practice') { startPractice(); return; }
  const was = S.playing;
  stopPlay();
  showStep(range().a);
  if (was) play();
});
$('#btnPrev').addEventListener('click', () => step(-1));
$('#btnNext').addEventListener('click', () => step(1));

function nextWithNotes(from, dir) {
  const { a, b } = range();
  let j = from + dir;
  while (j >= a && j <= b && !S.steps[j].notes.some((n) => !n.tieCont && visible(n))) j += dir;
  return Math.max(a, Math.min(b, j));
}
function step(dir) {
  if (!S.loaded) return;
  if (S.mode === 'practice' && S.timed) { stopPlay(); showStep(nextWithNotes(S.idx, dir)); return; }
  if (S.mode === 'practice') { enterStep(nextWithNotes(S.idx, dir)); return; }
  const was = S.playing;
  stopPlay();
  const j = nextWithNotes(S.idx, dir);
  showStep(j);
  if (was) play(); else soundStep(S.steps[j]);
}

$('#speed').addEventListener('input', (e) => {
  if (S.tp) { stopPlay(); toast('⏱ Velocità cambiata: premi ▶ per ripartire', 2500); }
  S.speed = e.target.value / 100;
  $('#speedOut').textContent = e.target.value + '%';
  libSaveSoon();
});
function setSpeed(pct) {
  pct = Math.max(5, Math.min(200, Math.round(pct)));
  $('#speed').value = pct;
  S.speed = pct / 100;
  $('#speedOut').textContent = pct + '%';
  libSaveSoon();
}
// ---------- sezione da ripetere ----------
/** Inizio e durata (in semibrevi) di una battuta. */
function mStart(m) { return S.osmd.Sheet.SourceMeasures[m]?.AbsoluteTimestamp.RealValue ?? 0; }
function mEnd(m) {
  const sm = S.osmd.Sheet.SourceMeasures[m];
  return sm ? sm.AbsoluteTimestamp.RealValue + sm.Duration.RealValue : Infinity;
}
function mNum(m) {
  const sm = S.osmd.Sheet.SourceMeasures[m];
  return sm?.MeasureNumberXML ?? (sm ? sm.MeasureNumber + 1 : m + 1); // il numero stampato sullo spartito
}
function selLabel() {
  if (!S.sel) return '';
  const a = mNum(S.sel.from), b = mNum(S.sel.to);
  return a === b ? `${a}` : `${a}–${b}`;
}

/** Primo e ultimo step dentro la sezione (tutto il brano se non c'è sezione). */
function range() {
  const n = S.steps.length;
  if (!S.sel || !n) return { a: 0, b: Math.max(0, n - 1) };
  const inSel = (s) => s.m >= S.sel.from && s.m <= S.sel.to;
  let a = S.steps.findIndex(inSel);
  if (a < 0) a = n - 1;
  let b = a;
  // con i ritornelli la sezione comprende anche le ripetizioni scritte al suo interno
  while (b + 1 < n && inSel(S.steps[b + 1])) b++;
  return { a, b };
}

/** Rettangoli delle battute in pixel, relativi a #score. */
function measureRects() {
  const root = $('#score');
  const svg = root.querySelector('svg');
  const ml = S.osmd?.GraphicSheet?.MeasureList;
  if (!svg || !ml) return [];
  const sr = svg.getBoundingClientRect();
  const rr = root.getBoundingClientRect();
  // 1 unità OSMD = 10 unità del viewBox (lo zoom è già nel rapporto tra larghezza e viewBox)
  const vbw = svg.viewBox?.baseVal?.width;
  const u = vbw ? 10 * (sr.width / vbw) : 10 * S.osmd.zoom;
  const ox = sr.left - rr.left, oy = sr.top - rr.top;
  return ml.map((staves) => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    (staves || []).forEach((gm) => {
      const p = gm?.PositionAndShape;
      if (!p) return;
      const { x, y } = p.AbsolutePosition;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x + p.Size.width);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y + 4); // il rigo è alto 4 spazi
    });
    if (!Number.isFinite(x0)) return null;
    // margine sopra per sigle e diteggiatura, sotto per le note fuori rigo
    return { left: ox + x0 * u, top: oy + (y0 - 3) * u, width: (x1 - x0) * u, height: (y1 - y0 + 5) * u };
  });
}

function measureAt(clientX, clientY) {
  const rr = $('#score').getBoundingClientRect();
  const x = clientX - rr.left, y = clientY - rr.top;
  let best = -1, bestD = Infinity;
  measureRects().forEach((r, i) => {
    if (!r) return;
    const dx = x < r.left ? r.left - x : x > r.left + r.width ? x - r.left - r.width : 0;
    const dy = y < r.top ? r.top - y : y > r.top + r.height ? y - r.top - r.height : 0;
    const d = dx + dy * 3; // meglio la battuta del rigo giusto
    if (d < bestD) { bestD = d; best = i; }
  });
  return bestD < 60 ? best : -1;
}

/** Disegna l'evidenziazione della sezione (o della prima battuta scelta). */
function drawSel() {
  const root = $('#score');
  let layer = $('#selLayer');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'selLayer';
    root.appendChild(layer);
  } else if (layer.parentNode !== root || layer !== root.lastElementChild) root.appendChild(layer);
  const from = S.sel ? S.sel.from : S.picking?.from;
  const to = S.sel ? S.sel.to : S.picking?.from;
  layer.innerHTML = '';
  syncSectionBtn();
  drawHarm(); // le etichette degli accordi seguono lo spartito (ridisegno, zoom)
  if (from == null || !S.osmd) return;
  const rects = measureRects();
  for (let m = from; m <= to; m++) {
    const r = rects[m];
    if (!r) continue;
    const d = document.createElement('div');
    d.className = 'sel-m' + (m === from ? ' first' : '') + (m === to ? ' last' : '') + (S.sel ? '' : ' picking');
    Object.assign(d.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    if (m === from) d.dataset.n = S.sel ? `🔁 ${selLabel()}` : `${mNum(m)}…`;
    layer.appendChild(d);
  }
}


function syncSectionBtn() {
  const b = $('#btnSection');
  b.classList.toggle('on', !!S.sel);
  b.classList.toggle('picking', !!S.picking);
  b.querySelector('.t').textContent = S.sel ? `Batt. ${selLabel()} ✕` : S.picking ? 'Annulla' : 'Sezione';
  b.title = S.sel ? 'Togli la sezione e torna al brano intero' : 'Scegli una porzione dello spartito su cui esercitarti';
  document.body.classList.toggle('picking', !!S.picking);
  $('#btnProg').hidden = !S.sel;
  $('#btnProg').classList.toggle('on', S.prog);
}

function setSection(sel) {
  S.sel = sel;
  S.picking = null;
  S.loops = 0;
  drawSel();
  if (!S.loaded) return;
  libSaveSoon();
  stopPlay();
  clearTimeout(S.timer);
  S.waiting = null;
  if (S.mode === 'practice') startPractice();
  else showStep(range().a);
}

function syncLoopBtn() {
  const b = $('#btnLoop');
  b.classList.toggle('on', S.loop);
  b.title = S.loop
    ? 'Ripetizione automatica attiva: a fine sezione (o brano) riparte da capo. Tocca per spegnerla'
    : 'Ripetizione automatica spenta: a fine sezione (o brano) si ferma e torna all\'inizio. Tocca per accenderla';
}
$('#btnLoop').addEventListener('click', () => {
  S.loop = !S.loop;
  localStorage.setItem('loop', S.loop ? '1' : '0');
  syncLoopBtn();
  toast(S.loop ? '🔂 Ripetizione automatica attiva' : '⏹ Ripetizione automatica spenta: alla fine si ferma e torna all\'inizio', 2500);
});
syncLoopBtn();

$('#btnSection').addEventListener('click', () => {
  if (!S.loaded) return;
  if (S.sel) { setSection(null); toast('🔁 Sezione tolta: si torna al brano intero'); return; }
  if (S.picking) { S.picking = null; drawSel(); toast('Selezione annullata'); return; }
  stopPlay();
  S.picking = {};
  drawSel();
  toast('👆 Tocca la PRIMA battuta della sezione sullo spartito', 4000);
});

$('#score').addEventListener('click', (e) => {
  if (!S.picking || !S.loaded) return;
  const m = measureAt(e.clientX, e.clientY);
  if (m < 0) return;
  e.preventDefault();
  if (S.picking.from == null) {
    S.picking.from = m;
    drawSel();
    toast(`Battuta ${mNum(m)} ✔ · ora tocca l'ULTIMA battuta (anche la stessa)`, 4000);
    return;
  }
  const a = Math.min(S.picking.from, m), b = Math.max(S.picking.from, m);
  setSection({ from: a, to: b });
  toast(S.mode === 'practice'
    ? `🔁 Esercizio sulle battute ${selLabel()}`
    : `🔁 Battute ${selLabel()}: premi ▶ per ascoltarle${S.loop ? ' in ripetizione' : ''}`, 3500);
});

// ---------- partenza dal punto toccato sullo spartito ----------
/** Step più vicino al punto toccato (battuta, poi posizione orizzontale delle note). */
function stepAt(clientX, clientY) {
  const m = measureAt(clientX, clientY);
  if (m < 0) return -1;
  const idx = [];
  S.steps.forEach((st, i) => { if (st.m === m) idx.push(i); });
  if (!idx.length) return -1;
  // con i ritornelli la battuta si suona più volte: si sceglie il passaggio più vicino a dove si è
  const passes = [...new Set(idx.map((i) => S.steps[i].pass || 1))];
  let pass = passes[0], best = Infinity;
  for (const p of passes) {
    const d = Math.min(...idx.filter((i) => (S.steps[i].pass || 1) === p).map((i) => Math.abs(i - S.idx)));
    if (d < best) { best = d; pass = p; }
  }
  const cand = idx.filter((i) => (S.steps[i].pass || 1) === pass);
  const rect = measureRects()[m];
  const rr = $('#score').getBoundingClientRect();
  const len = mLenReal(m) || 1;
  let j = cand[0], bestD = Infinity;
  for (const i of cand) {
    const st = S.steps[i];
    let x = null;
    for (const n of st.notes) {
      const g = n.gnote?.getSVGGElement?.();
      if (!g) continue;
      const r = g.getBoundingClientRect();
      if (r.width) { x = r.left + r.width / 2; break; }
    }
    // step senza note disegnate (pause, accordi delle sigle): posizione proporzionale nella battuta
    if (x == null && rect) x = rr.left + rect.left + rect.width * (0.08 + 0.88 * ((st.ots ?? st.ts) - mStart(m)) / len);
    if (x == null) continue;
    const d = Math.abs(x - clientX) + (st.notes.some((n) => !n.tieCont && visible(n)) ? 0 : 12); // meglio uno step con note
    if (d < bestD) { bestD = d; j = i; }
  }
  return j;
}
$('#score').addEventListener('click', (e) => {
  // e.defaultPrevented: il tocco è già servito a scegliere la sezione
  if (e.defaultPrevented || S.picking || !S.loaded || S.pdf) return;
  if (window.getSelection && String(window.getSelection())) return;
  const j = stepAt(e.clientX, e.clientY);
  if (j < 0) return;
  const { a, b } = range();
  if (j < a || j > b) {
    toast(`🔁 Sei fuori dalla sezione (battute ${selLabel()}): tocca ✕ su "Batt. ${selLabel()}" per partire da qui`, 3500);
    return;
  }
  const num = mNum(S.steps[j].m);
  if (S.mode === 'practice') {
    if (S.timed) { stopPlay(); showStep(j); toast(`⏱ Da battuta ${num}: premi ▶ per partire`, 2500); }
    else { enterStep(j); toast(`🎯 Si riprende da battuta ${num}`, 2000); }
    return;
  }
  if (S.playing) {
    // in ascolto: si salta lì e si continua a suonare
    clearTimeout(S.timer);
    stopClicks();
    stopAll();
    tick(j);
    return;
  }
  showStep(j);
  soundStep(S.steps[j]);
  toast(`▶ Da battuta ${num}: premi ▶ per suonare da qui`, 2500);
});

/** Fine della sezione in modalità Esercizio. */
function sectionDone() {
  S.waiting = null;
  const { tot, pct, html } = practiceSummary();
  const msg = pct >= 95 ? 'Perfetto! Puoi andare avanti. 🌟' : pct >= 80 ? 'Molto bene! 👏' : 'Ripetila ancora qualche volta, magari più lentamente. 🐢';
  const last = S.osmd.Sheet.SourceMeasures.length - 1;
  if (tot) libHistory({ sec: selLabel(), pct, ok: S.stats.ok, tot, timed: S.timed });
  // velocità progressiva: se la sezione è venuta bene si accelera un po'
  let prog = '';
  if (S.prog) {
    const sp = Math.round(S.speed * 100);
    if (pct >= 90 && sp < 100) { setSpeed(Math.min(100, sp + 5)); prog = `<br>📈 Velocità portata al <b>${Math.round(S.speed * 100)}%</b>`; }
    else if (pct >= 90) prog = '<br>📈 Sei già alla velocità piena (100%).';
    else prog = `<br>📈 Velocità invariata (${sp}%): serve almeno il 90% per accelerare.`;
  }
  $('#sectionText').innerHTML = `Battute <b>${selLabel()}</b><br>${html} · Precisione: <b>${pct}%</b><br>${msg}${prog}`;
  $('#btnSecNext').hidden = S.sel.to >= last;
  $('#btnSecGo').hidden = S.sel.to >= last;
  $('#sectionDialog').showModal();
}
$('#sectionDialog').addEventListener('close', () => {
  const v = $('#sectionDialog').returnValue;
  const last = S.osmd.Sheet.SourceMeasures.length - 1;
  if (v === 'again') startPractice(true);
  else if (v === 'next') {
    const len = S.sel.to - S.sel.from + 1;
    const from = Math.min(last, S.sel.to + 1);
    setSection({ from, to: Math.min(last, from + len - 1) });
    toast(`🔁 Battute ${selLabel()}`);
  } else if (v === 'go') {
    const { b } = range();
    S.sel = null;
    drawSel();
    libSaveSoon();
    if (S.timed) { showStep(Math.min(S.steps.length - 1, b + 1)); toast('▶ Premi ▶ per proseguire a tempo con il resto del brano'); }
    else { enterStep(b + 1); toast('▶ Si prosegue con il resto del brano'); }
  }
});

// ---------- ritornelli ----------
function syncRepeatsBtn() {
  const b = $('#btnRepeats');
  b.hidden = !S.hasRep;
  b.classList.toggle('on', S.repeats);
  b.title = S.repeats
    ? 'Ritornelli, finali di 1ª/2ª volta, D.C. e D.S. seguiti come scritti. Tocca per leggere lo spartito di fila'
    : 'Lo spartito si legge di fila, senza ripetizioni. Tocca per seguire ritornelli e salti';
}
$('#btnRepeats').addEventListener('click', () => {
  S.repeats = !S.repeats;
  localStorage.setItem('repeats', S.repeats ? '1' : '0');
  stopPlay();
  clearTimeout(S.timer);
  S.waiting = null;
  S.results.clear();
  rebuild();
  if (S.mode === 'practice') startPractice();
  else showStep(range().a);
  toast(S.repeats ? '↩️ Ritornelli e salti (D.C., D.S.) seguiti come scritti' : '➡️ Spartito letto di fila, senza ripetizioni', 3000);
});

// ---------- metronomo ----------
function mLenReal(m) {
  const ms = S.osmd.Sheet.SourceMeasures;
  return m + 1 < ms.length ? ms[m + 1].AbsoluteTimestamp.RealValue - ms[m].AbsoluteTimestamp.RealValue : ms[m].Duration.RealValue;
}
function timeSig(m) {
  const t = S.osmd.Sheet.SourceMeasures[m]?.ActiveTimeSignature;
  return { num: t?.Numerator || 4, den: t?.Denominator || 4 };
}
function nominalLen(m) { const { num, den } = timeSig(m); return num / den; }
/** Durata del battito: la semiminima in 4/4, la semiminima puntata in 6/8, 9/8, 12/8. */
function beatLen(m) { const { num, den } = timeSig(m); return den >= 8 && num % 3 === 0 && num > 3 ? 3 / den : 1 / den; }
/** Programma i clic che cadono durante lo step (accento sul primo tempo della battuta). */
function scheduleClicks(st) {
  const len = mLenReal(st.m), beat = beatLen(st.m), nom = nominalLen(st.m);
  const pickup = len < nom - 1e-6; // battuta in levare: i battiti si contano dalla fine
  const off = pickup ? ((len % beat) + beat) % beat : 0;
  const t0 = st.ts, t1 = st.ts + st.dt;
  let b = st.mt + off;
  if (b < t0 - 1e-6) b += Math.ceil((t0 - 1e-6 - b) / beat) * beat;
  for (let n = 0; b < t1 - 1e-6 && n < 64; b += beat, n++) {
    const rel = (b - st.mt) / len;
    const accent = !pickup && Math.abs(rel - Math.round(rel)) < 1e-4;
    metroClick((b - t0) * wholeSec(st), accent);
  }
}
function syncMetroBtn() { $('#btnMetro').classList.toggle('on', S.metro); }
$('#btnMetro').addEventListener('click', () => {
  S.metro = !S.metro;
  localStorage.setItem('metro', S.metro ? '1' : '0');
  syncMetroBtn();
  if (!S.metro) stopClicks();
  toast(S.metro ? '🥁 Metronomo attivo (Ascolto ed esercizio a tempo): prima di partire conta una battuta' : '🥁 Metronomo spento', 3000);
});
syncMetroBtn();

// ---------- velocità progressiva ----------
$('#btnProg').addEventListener('click', () => {
  S.prog = !S.prog;
  localStorage.setItem('prog', S.prog ? '1' : '0');
  $('#btnProg').classList.toggle('on', S.prog);
  toast(S.prog
    ? '📈 Velocità progressiva: +5% a ogni giro della sezione (Ascolto con 🔂) o quando la sezione in Esercizio viene almeno al 90%, fino al 100%'
    : '📈 Velocità progressiva spenta', 5000);
});

// ---------- libreria dei brani ----------
async function libOpened(content, label, title, quiet = false) {
  try {
    const id = pieceId(content);
    const rec = (await libGet(id)) || { id, added: Date.now(), history: [] };
    rec.title = title;
    rec.name = label || title;
    rec.content = content;
    rec.opened = Date.now();
    S.pieceId = id;
    // si riprende da dove si era rimasti
    const got = [];
    if (rec.speed && rec.speed !== Math.round(S.speed * 100)) { setSpeed(rec.speed); got.push(`velocità ${rec.speed}%`); }
    const nM = S.osmd.Sheet.SourceMeasures.length;
    if (rec.sel && rec.sel.from >= 0 && rec.sel.to < nM && rec.sel.from <= rec.sel.to) {
      S.sel = { from: rec.sel.from, to: rec.sel.to };
      drawSel();
      got.push(`battute ${selLabel()}`);
    }
    if (rec.hands && S.staffCount >= 2) { S.hands = rec.hands; S.accomp = rec.accomp !== false; }
    await libPut(rec);
    if (!quiet && S.transpose) got.push(`trasposto ${S.transpose > 0 ? '+' : '−'}${Math.abs(S.transpose)}`);
    if (!quiet && Object.keys(S.fingers).length) got.push('la tua diteggiatura');
    S.libMsg = quiet ? '' : got.join(', '); // mostrato dopo la scelta delle mani
    renderRecent();
  } catch (e) {
    console.warn('Libreria non disponibile:', e);
  }
}
let libT = null;
function libSaveSoon() {
  clearTimeout(libT);
  const id = S.pieceId;
  if (!id) return;
  libT = setTimeout(() => libSave(id), 700);
}
function libSaveNow() { clearTimeout(libT); return S.pieceId ? libSave(S.pieceId) : Promise.resolve(); }
async function libSave(id) {
  try {
    const rec = await libGet(id);
    if (!rec || id !== S.pieceId) return;
    rec.speed = Math.round(S.speed * 100);
    rec.sel = S.sel ? { from: S.sel.from, to: S.sel.to } : null;
    rec.selLabel = S.sel ? selLabel() : null;
    rec.hands = S.hands;
    rec.accomp = S.accomp;
    rec.transpose = S.transpose;
    rec.fingers = S.fingers;
    await libPut(rec);
  } catch (e) { /* libreria non disponibile */ }
}
async function libHistory(entry) {
  const id = S.pieceId;
  if (!id) return;
  try {
    const rec = await libGet(id);
    if (!rec) return;
    rec.history = (rec.history || []).concat({ t: Date.now(), speed: Math.round(S.speed * 100), ...entry }).slice(-300);
    await libPut(rec);
  } catch (e) { /* libreria non disponibile */ }
}
const fmtDate = (t) => new Date(t).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
const BARS = '▁▂▃▄▅▆▇█';
function libRow(r) {
  const h = r.history || [];
  const last = h[h.length - 1];
  const meta = [`aperto il ${fmtDate(r.opened || r.added)}`];
  if (last) meta.push(`ultimo esercizio <b>${last.pct}%</b>${last.sec ? ` (batt. ${esc(last.sec)})` : ''}`);
  if (h.length) {
    const best = Math.max(...h.map((x) => x.pct));
    meta.push(`migliore ${best}% · ${h.length} ${h.length === 1 ? 'esercizio' : 'esercizi'}`);
  }
  if (r.selLabel) meta.push(`sezione ${esc(r.selLabel)}`);
  if (r.speed) meta.push(`velocità ${r.speed}%`);
  if (r.transpose) meta.push(`trasposto ${r.transpose > 0 ? '+' : '−'}${Math.abs(r.transpose)}`);
  const trend = h.slice(-12).map((x) => BARS[Math.min(7, Math.floor(x.pct / 12.5))]).join('');
  return `<div class="lib-item" data-id="${esc(r.id)}">
    <div class="lib-main"><b>${esc(r.title || r.name || 'Spartito')}</b>
      <small>${meta.join(' · ')}</small>
      ${trend ? `<span class="lib-trend" title="Precisione degli ultimi esercizi">${trend}</span>` : ''}</div>
    <button class="btn small primary" type="button" data-act="open">Apri</button>
    <button class="btn small" type="button" data-act="del" title="Togli dalla libreria">🗑</button>
  </div>`;
}
async function renderLib(el, limit) {
  let list;
  try { list = await libAll(); } catch (e) {
    el.innerHTML = '<p class="hint">La libreria non è disponibile in questo browser (navigazione privata?).</p>';
    return 0;
  }
  const shown = limit ? list.slice(0, limit) : list;
  el.innerHTML = shown.length ? shown.map(libRow).join('')
    : '<p class="hint">Nessun brano per ora: ogni spartito MusicXML che apri viene salvato qui in automatico, con sezione, velocità e risultati degli esercizi.</p>';
  return list.length;
}
async function renderRecent() {
  const n = await renderLib($('#recentList'), 5);
  $('#recent').hidden = !n;
}
async function libAction(e) {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const id = btn.closest('.lib-item')?.dataset.id;
  if (!id) return;
  if (btn.dataset.act === 'open') {
    const rec = await libGet(id);
    if (!rec) return;
    if ($('#libDialog').open) $('#libDialog').close();
    loadScore(rec.content, rec.name);
  } else if (btn.dataset.act === 'del') {
    const rec = await libGet(id);
    if (!confirm(`Togliere "${rec?.title || 'questo brano'}" dalla libreria? Si perdono anche i risultati salvati.`)) return;
    await libDelete(id);
    if (id === S.pieceId) S.pieceId = null;
    if ($('#libDialog').open) renderLib($('#libList'));
    renderRecent();
  }
}
$('#libList').addEventListener('click', libAction);
$('#recentList').addEventListener('click', libAction);
// copia di sicurezza della libreria (file .json) e ripristino
// (il messaggio va anche dentro la finestra, che altrimenti coprirebbe l'avviso)
const libToast = (msg, ms) => { toast(msg, ms); const el = $('#libMsg'); el.textContent = msg; el.hidden = false; };
$('#libExport').addEventListener('click', async () => {
  try {
    const all = await libAll();
    if (!all.length) { libToast('La libreria è vuota'); return; }
    const blob = new Blob([JSON.stringify({ app: 'piano-spartiti', v: 1, saved: Date.now(), brani: all })], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `piano-spartiti-libreria-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    libToast(`💾 Copia salvata: ${all.length} ${all.length === 1 ? 'brano' : 'brani'}`, 3500);
  } catch (e) { libToast('Copia non riuscita: ' + e.message, 4000); }
});
$('#libImport').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    const list = (data && data.app === 'piano-spartiti' && Array.isArray(data.brani)) ? data.brani : null;
    if (!list) throw new Error('il file non è una copia di Piano Spartiti');
    let added = 0, updated = 0;
    for (const r of list) {
      if (!r || typeof r.id !== 'string' || typeof r.content !== 'string') continue;
      const cur = await libGet(r.id);
      if (cur && (cur.opened || 0) >= (r.opened || 0)) continue; // tiene la versione più recente
      await libPut(r);
      cur ? updated++ : added++;
    }
    renderLib($('#libList')); renderRecent();
    libToast(added || updated ? `📥 Ripristinati: ${added} nuovi, ${updated} aggiornati` : '📥 Nessuna novità: la libreria era già aggiornata', 4000);
  } catch (err) { libToast('Ripristino non riuscito: ' + err.message, 4500); }
});
// chiede al browser di non cancellare la libreria quando manca spazio
if (navigator.storage && navigator.storage.persist) navigator.storage.persisted().then((p) => p || navigator.storage.persist()).catch(() => {});

$('#btnLib').addEventListener('click', async () => {
  await renderLib($('#libList'));
  $('#libMsg').hidden = true;
  $('#libDialog').showModal();
});
renderRecent();

// ---------- sigle degli accordi ----------
function esc(t) { return String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
/** Accordi suonati: scelta salvata, altrimenti attivi solo se lo spartito ha un solo pentagramma. */
// La scelta vale separatamente per i due tipi di spartito: con la sola melodia gli accordi delle
// sigle servono da mano sinistra; per pianoforte (due righi) la sinistra è già scritta e
// aggiungerli la raddoppia con note che non ci sono (quindi lì partono spenti).
const chordsKey = () => ((S.osmd?.Sheet?.Staves?.length || 1) < 2 ? 'chords' : 'chords2');
function chordsActive() {
  if (!S.chordEvents || !S.chordEvents.length) return false;
  const pref = localStorage.getItem(chordsKey());
  if (pref === '1') return true;
  if (pref === '0') return false;
  return chordsKey() === 'chords';
}
/** "Am7" -> "Am7 · <i>Lam7</i>" (il nome italiano solo se la sigla è anglosassone) */
function chordLabel(name) {
  const it = italianName(name);
  return esc(name) + (it ? ` <i>${esc(it)}</i>` : '');
}

/** Accordo in corso (anche se iniziato in uno step precedente), mostrato sopra la tastiera. */
function currentChord(i) {
  const st = S.steps[i];
  if (!st) return null;
  for (let j = i; j >= 0 && st.ts - S.steps[j].ts < 64; j--) {
    const sj = S.steps[j];
    const n = sj.notes.find((x) => x.chord);
    if (n) return sj.ts + n.dur > st.ts + 1e-6 ? n.chord : null;
  }
  return null;
}
function showChordNow(i) {
  const el = $('#chordNow');
  const c = chordsActive() ? currentChord(i) : null;
  el.hidden = !c;
  if (c) el.innerHTML = `<span>🎸 ${chordLabel(c)}</span>`;
}

/** Nello spartito, sotto/sopra ogni sigla anglosassone scrive il nome italiano. */
function annotateItalianChords() {
  const root = $('#score');
  if (!root || !S.chordEvents || !S.chordEvents.length) return;
  const lyr = S.chordEvents.lyrics || new Set();
  const NS = 'http://www.w3.org/2000/svg';
  // pentagrammi: per capire se la sigla è sopra o sotto il rigo
  // (centro del rigo ricavato dalle chiavi, una per rigo e per sistema)
  const clefs = [...root.querySelectorAll('svg .vf-clef')].map((g) => { try { return g.getBBox(); } catch (e) { return null; } }).filter(Boolean);
  const done = new Set();
  root.querySelectorAll('svg text').forEach((t) => {
    if (t.dataset.it || t.classList.contains('it-chord')) return;
    const s = t.textContent.trim();
    if (!s || lyr.has(s) || t.closest('.lyrics')) return;
    const it = italianName(s);
    if (!it) return;
    t.dataset.it = '1';
    const fs = parseFloat(t.getAttribute('font-size')) || 14;
    const n = document.createElementNS(NS, 'text');
    n.setAttribute('class', 'it-chord');
    const x = parseFloat(t.getAttribute('x')), y = parseFloat(t.getAttribute('y'));
    const key = `${s}|${Math.round(x)}|${Math.round(y)}`;
    if (done.has(key)) { n.remove?.(); return; }
    done.add(key);
    // sotto il rigo: subito sotto il centro di un rigo (entro ~1,5 volte l'altezza della chiave)
    const below = clefs.some((r) => { const d = y - (r.y + r.height / 2); return d > 0 && d < r.height * 1.5; });
    if (below) {
      // sigla sotto il rigo (spazio stretto fra rigo e testo): il nome italiano va accanto
      let w = 0;
      try { w = t.getBBox().width; } catch (e) { w = s.length * fs * 0.5; }
      n.setAttribute('x', String(x + w + fs * 0.35));
      n.setAttribute('y', String(y));
    } else {
      n.setAttribute('x', String(x));
      n.setAttribute('y', String(y - fs * 1.05));
    }
    n.setAttribute('font-size', String(fs * 0.82));
    n.setAttribute('font-family', t.getAttribute('font-family') || 'serif');
    n.textContent = it;
    t.parentNode.insertBefore(n, t.nextSibling);
    if (below) {
      // a fine riga non c'è spazio a destra: lo mette a sinistra della sigla
      try {
        const nw = n.getBBox().width;
        const lim = Math.min(root.getBoundingClientRect().right, $('#scoreWrap').getBoundingClientRect().right, document.documentElement.clientWidth);
        if (n.getBoundingClientRect().right > lim - 14) n.setAttribute('x', String(x - nw - fs * 0.35));
      } catch (e) { /* ignora */ }
    }
  });
}

function syncChords() {
  const b = $('#btnChords');
  b.hidden = !(S.chordEvents && S.chordEvents.length);
  b.classList.toggle('on', chordsActive());
  $('#btnHands').disabled = S.staffCount < 2;
}
$('#btnChords').addEventListener('click', () => {
  const on = !chordsActive();
  localStorage.setItem(chordsKey(), on ? '1' : '0');
  stopPlay();
  clearTimeout(S.timer);
  S.waiting = null;
  const ts = S.steps[S.idx]?.ts ?? 0;
  S.results.clear();
  S.osmd.cursor.reset();
  rebuild();
  let i = S.steps.findIndex((s) => s.ts >= ts - 1e-6);
  showStep(i < 0 ? 0 : i);
  toast(on ? (chordsKey() === 'chords2' ? '🎸 Accordi delle sigle aggiunti alla mano sinistra scritta (di solito non serve negli spartiti per pianoforte)' : '🎸 Accordi delle sigle: suonati dalla mano sinistra') : '🎸 Accordi delle sigle disattivati', 4500);
});

$('#btnFing').addEventListener('click', () => {
  S.showFing = !S.showFing;
  $('#btnFing').classList.toggle('on', S.showFing);
  if (S.loaded) showStep(S.idx);
});
$('#btnFing').classList.toggle('on', S.showFing);
$('#btnHandView').addEventListener('click', () => {
  S.handView = !S.handView;
  localStorage.setItem('handView', S.handView ? '1' : '0');
  syncHandView();
});
syncHandView();
$('#btn3D').addEventListener('click', () => {
  S.view3d = !S.view3d;
  localStorage.setItem('view3d', S.view3d ? '1' : '0');
  syncView();
});
syncView();

function rerender() {
  if (S.pdf) { pdfView.render(S.zoom / baseZoom()); return; }
  if (!S.loaded) return;
  const keep = S.idx;
  S.osmd.zoom = S.zoom;
  S.osmd.render();
  S.osmd.cursor.show();
  const waiting = S.waiting;
  rebuild();
  S.idx = keep;
  showStep(keep);
  S.waiting = waiting;
}
function baseZoom() { return window.innerWidth < 600 ? 0.6 : window.innerWidth < 1000 ? 0.8 : 1; }
$('#btnZoomIn').addEventListener('click', () => { S.zoom = Math.min(1.8, +(S.zoom + 0.1).toFixed(2)); rerender(); });
$('#btnZoomOut').addEventListener('click', () => { S.zoom = Math.max(0.4, +(S.zoom - 0.1).toFixed(2)); rerender(); });

let resizeT;
window.addEventListener('resize', () => {
  clearTimeout(resizeT);
  resizeT = setTimeout(() => {
    if (Math.abs(window.innerWidth - S.lastWidth) > 40) { S.lastWidth = window.innerWidth; rerender(); }
  }, 400);
});


// ---------- esercizio a tempo: pulsante ----------
function syncTimedBtn() {
  const b = $('#btnTimed');
  b.classList.toggle('on', S.timed);
  b.title = S.timed
    ? 'Esercizio a tempo: lo spartito scorre e conta anche quando suoni. Tocca per tornare all\'esercizio nota per nota'
    : 'Esercizio nota per nota (l\'app ti aspetta). Tocca per esercitarti a tempo';
  if (S.mode === 'practice') $('#btnPlay').hidden = !S.timed;
}
$('#btnTimed').addEventListener('click', () => {
  S.timed = !S.timed;
  localStorage.setItem('timed', S.timed ? '1' : '0');
  syncTimedBtn();
  if (S.loaded && S.mode === 'practice') startPractice();
  toast(S.timed
    ? '⏱ A tempo: premi ▶, conta una battuta e poi suona insieme allo spartito. Verde = giusta e a tempo, arancione = fuori tempo, rosso = sbagliata o mancata'
    : '🎯 Nota per nota: l\'app aspetta la nota giusta', 5000);
});
syncTimedBtn();

// ---------- diteggiatura modificabile ----------
/** Chiave stabile di una nota (istante nello spartito, rigo, altezza nella tonalità originale). */
function fingerKey(st, n) { return `${(st.ots ?? st.ts).toFixed(4)}|${n.staffId}|${n.midi - S.transpose}`; }
function applyFingers(steps) {
  if (!S.fingers || !Object.keys(S.fingers).length) return;
  const last = new Map();
  steps.forEach((st) => st.notes.forEach((n) => {
    const k = n.hand + n.midi;
    if (!n.tieCont) {
      const f = S.fingers[fingerKey(st, n)];
      if (f) { n.finger = f; n.userFinger = true; }
      last.set(k, n.finger);
    } else if (last.has(k)) n.finger = last.get(k); // la nota legata resta sullo stesso dito
  }));
}
let fingerPop = null;
function openFingerPop(span) {
  if (!fingerPop) {
    fingerPop = document.createElement('div');
    fingerPop.id = 'fingerPop';
    document.body.appendChild(fingerPop);
    fingerPop.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-f]');
      if (!b) return;
      setFinger(fingerPop.dataset.k, +b.dataset.f, fingerPop.dataset.name);
      closeFingerPop();
    });
    document.addEventListener('pointerdown', (e) => {
      if (fingerPop.hidden || e.target.closest('#fingerPop') || e.target.closest('.fn[data-k]')) return;
      closeFingerPop();
    });
  }
  const cur = +span.dataset.f || 0;
  const user = span.classList.contains('user');
  fingerPop.dataset.k = span.dataset.k;
  fingerPop.dataset.name = span.dataset.name;
  fingerPop.innerHTML = `<div class="fp-t">Dito per <b>${esc(span.dataset.name)}</b></div>
    <div class="fp-b">${[1, 2, 3, 4, 5].map((f) => `<button type="button" class="btn small${f === cur ? ' on' : ''}" data-f="${f}">${f}</button>`).join('')}</div>
    ${user ? '<button type="button" class="btn small fp-auto" data-f="0">↺ Automatica</button>' : ''}
    <div class="fp-h">1 pollice · 2 indice · 3 medio · 4 anulare · 5 mignolo</div>`;
  fingerPop.hidden = false;
  const r = span.getBoundingClientRect();
  const w = fingerPop.offsetWidth, h = fingerPop.offsetHeight;
  const x = Math.max(6, Math.min(window.innerWidth - w - 6, r.left + r.width / 2 - w / 2));
  const y = r.top - h - 8 > 6 ? r.top - h - 8 : r.bottom + 8;
  Object.assign(fingerPop.style, { left: x + 'px', top: y + 'px' });
}
function closeFingerPop() { if (fingerPop) fingerPop.hidden = true; }
function setFinger(k, f, name) {
  if (!k) return;
  if (f) S.fingers[k] = f; else delete S.fingers[k];
  const keep = S.idx, waiting = S.waiting, playing = S.playing;
  if (playing) stopPlay();
  rebuild(); // ricalcola la diteggiatura e applica le scelte dell'utente
  S.idx = keep;
  showStep(keep);
  S.waiting = waiting;
  libSaveSoon();
  toast(f ? `✏️ ${name}: dito ${f} (salvato con il brano)` : `↺ ${name}: diteggiatura automatica`, 2500);
}

// ---------- suono: volume delle mani, trasposizione, espressione ----------
function syncSoundBtn() {
  const b = $('#btnSound');
  b.classList.toggle('on', !!S.transpose);
  b.querySelector('.t').textContent = S.transpose ? `Suono · ${S.transpose > 0 ? '+' : '−'}${Math.abs(S.transpose)}` : 'Suono';
}
function syncSoundDialog() {
  for (const h of ['R', 'L']) {
    $('#vol' + h).value = Math.round(S.vol[h] * 100);
    $('#vol' + h + 'Out').textContent = S.vol[h] > 0 ? Math.round(S.vol[h] * 100) + '%' : 'muto';
  }
  const tn = trPending ?? S.transpose;
  $('#trOut').textContent = tn > 0 ? '+' + tn : String(tn).replace('-', '−');
  $('#trHint').textContent = S.loaded ? transposeLabel(tn) : 'Apri uno spartito MusicXML per trasporlo.';
  $('#chkExpr').checked = S.exprOn;
  const ex = S.expr;
  $('#exprHint').textContent = !S.loaded ? ''
    : ex && (ex.hasDyn || ex.hasPedal)
      ? `In questo brano: ${[ex.hasDyn && 'dinamiche', ex.hasPedal && 'pedale'].filter(Boolean).join(' e ')}.`
      : 'Questo brano non ha dinamiche né pedale scritti (restano accenti e staccato, se ci sono).';
}
for (const h of ['R', 'L']) {
  $('#vol' + h).addEventListener('input', (e) => {
    S.vol[h] = e.target.value / 100;
    localStorage.setItem('vol' + h, e.target.value);
    syncSoundDialog();
  });
  $('#vol' + h).addEventListener('change', () => {
    // prova del volume: suona una nota della mano
    if (S.vol[h] > 0) playGroup([{ midi: h === 'R' ? 72 : 48, dur: 0.25, hand: h }], null);
  });
}
let trPending = null, trT = null;
function changeTranspose(n) {
  if (!S.loaded) return;
  trPending = Math.max(-12, Math.min(12, n));
  syncSoundDialog();
  clearTimeout(trT);
  trT = setTimeout(applyTranspose, 650); // più tocchi di fila: si ridisegna una volta sola
}
async function applyTranspose() {
  const n = trPending;
  trPending = null;
  if (n == null || n === S.transpose || !S.loaded) { syncSoundDialog(); return; }
  stopPlay();
  await libSaveNow();
  await loadScore(S.content, S.label, { reload: true, transpose: n, idx: S.idx });
  libSaveSoon();
  syncSoundDialog();
  toast(n ? `🎼 Trasposto: ${transposeLabel(n)}` : '🎼 Tonalità originale', 3000);
}
$('#trDown').addEventListener('click', () => changeTranspose((trPending ?? S.transpose) - 1));
$('#trUp').addEventListener('click', () => changeTranspose((trPending ?? S.transpose) + 1));
$('#trReset').addEventListener('click', () => changeTranspose(0));
$('#chkExpr').addEventListener('change', (e) => {
  S.exprOn = e.target.checked;
  localStorage.setItem('expr', S.exprOn ? '1' : '0');
  if (S.loaded) showExprNow(S.steps[S.idx]);
  syncSoundDialog();
});
$('#btnSound').addEventListener('click', () => {
  syncSoundDialog();
  $('#soundDialog').showModal();
});
syncSoundBtn();

// ---------- avvio ----------
midi.init().then((ok) => {
  if (!ok) console.info('Web MIDI non disponibile in questo browser');
  updateInputStatus();
});

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  // quando arriva una nuova versione dell'app la pagina si ricarica da sola (una volta)
  if (navigator.serviceWorker.controller) {
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloaded) return;
      reloaded = true;
      location.reload();
    });
  }
}

// Supporto test/automazione: espone lo stato
window.__piano = { S, onNoteOn, loadExample, setMode, get p3d() { return p3d; } };

// ---------- schermo sempre acceso mentre si studia ----------
// Con il pianoforte digitale o il microfono non si tocca lo schermo: senza questo
// tablet e telefoni si spegnerebbero a metà brano.
let wakeLock = null;
async function keepAwake() {
  if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  if (!(S.loaded || S.pdf) || (wakeLock && !wakeLock.released)) return;
  try { wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* non concesso: pazienza */ }
}
document.addEventListener('visibilitychange', keepAwake);
document.addEventListener('pointerdown', keepAwake, { passive: true });

// ---------- studio dell'armonia ----------
// Per ogni battuta (o parte di battuta) l'app riconosce l'accordo dalle note scritte e lo mostra
// sullo spartito; il pannello spiega nome, tipo, rivolto, note e come è suonato in quel punto.
S.harmOn = localStorage.getItem('harm') === '1';
const harmActive = () => S.harmOn && S.loaded && !S.pdf;

function ensureHarm() {
  if (S.harm || !S.loaded) return S.harm;
  const notes = [];
  const seen = new Set();
  S.steps.forEach((st) => {
    if ((st.pass || 1) !== 1) return; // con i ritornelli si analizza lo spartito una volta sola
    const t = st.ots ?? st.ts;
    st.notes.forEach((n) => {
      if (n.tieCont || n.grace || n.chord || n.midi == null) return;
      const k = t.toFixed(4) + ':' + n.midi;
      if (seen.has(k)) return;
      seen.add(k);
      notes.push({ t, end: t + (n.dur || 0), midi: n.midi, name: n.name, hand: n.hand });
    });
  });
  const ms = S.osmd.Sheet.SourceMeasures;
  const measures = ms.map((_, m) => ({ start: mStart(m), len: mLenReal(m), ...timeSig(m) }));
  const flats = notes.filter((n) => n.name.includes('♭')).length > notes.filter((n) => n.name.includes('♯')).length;
  S.harm = analyzeHarmony(notes, measures, flats);
  // gradi nella tonalità dell'armatura (maggiore o relativa minore, dedotta dagli accordi se non è scritta)
  const keys = measures.map((_, m) => S.keys?.[m] || S.keys?.[S.keys.length - 1] || { fifths: 0, mode: '' });
  S.harmKeys = resolveKeys(keys, S.harm);
  S.harm.forEach((sg) => { sg.degree = sg.chord ? degreeOf(sg.chord, S.harmKeys[sg.m]) : null; });
  // primo step (primo passaggio) di ogni segmento
  S.harm.forEach((sg) => {
    sg.step = S.steps.findIndex((st) => (st.pass || 1) === 1 && (st.ots ?? st.ts) >= sg.t0 - 1e-6 && (st.ots ?? st.ts) < sg.t1 - 1e-6);
  });
  return S.harm;
}

/** Segmento armonico dello step i. */
function harmSegOf(i) {
  const H = ensureHarm();
  const st = S.steps[i];
  if (!H || !st) return -1;
  const t = st.ots ?? st.ts;
  let lo = 0, hi = H.length - 1, k = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (H[mid].t0 <= t + 1e-6) { k = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return k;
}

const octOf = (midi) => Math.floor(midi / 12) - 1;
const ROLE_CLASS = { 1: 'r1', 3: 'r3', 5: 'r5', '♭5': 'r5', '♯5': 'r5', 7: 'r7' };
const roleCls = (short) => ROLE_CLASS[short] || 'rx';

function harmLabel(sg) {
  if (sg.rest) return '';
  if (!sg.chord) return '·';
  return sg.chord.sym;
}

function drawHarm() {
  const root = $('#score');
  let layer = $('#harmLayer');
  if (!harmActive()) { if (layer) layer.innerHTML = ''; return; }
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'harmLayer';
  }
  if (layer.parentNode !== root) root.appendChild(layer);
  layer.innerHTML = '';
  const H = ensureHarm();
  if (!H) return;
  const rects = measureRects();
  const rr = root.getBoundingClientRect();
  H.forEach((sg, k) => {
    const r = rects[sg.m];
    const txt = harmLabel(sg);
    if (!r || !txt) return;
    // posizione: la prima nota disegnata del segmento, altrimenti in proporzione nella battuta
    let x = null;
    const st = S.steps[sg.step];
    if (st) for (const n of st.notes) {
      const g = n.gnote?.getSVGGElement?.();
      if (!g) continue;
      const b = g.getBoundingClientRect();
      if (b.width) { x = b.left - rr.left; break; }
    }
    const len = mLenReal(sg.m) || 1;
    if (x == null) x = r.left + r.width * (0.06 + 0.9 * (sg.t0 - mStart(sg.m)) / len);
    const d = document.createElement('div');
    d.className = 'harm-lbl' + (sg.chord ? '' : ' none');
    d.dataset.k = k;
    d.textContent = txt;
    if (sg.degree) { const g = document.createElement('small'); g.textContent = sg.degree.roman; d.appendChild(g); }
    if (sg.chord) d.title = sg.chord.full + (sg.degree ? ` — ${sg.degree.roman}: ${sg.degree.func} (${sg.degree.key})` : '');
    Object.assign(d.style, { left: Math.max(0, x - 4) + 'px', top: Math.max(0, r.top - 20) + 'px' });
    layer.appendChild(d);
  });
  if (S.loaded && S.steps.length) markHarm(harmSegOf(S.idx));
}

function markHarm(k) {
  document.querySelectorAll('#harmLayer .harm-lbl.cur').forEach((e) => e.classList.remove('cur'));
  const el = document.querySelector(`#harmLayer .harm-lbl[data-k="${k}"]`);
  if (el) el.classList.add('cur');
}

/** Sigla scritta sullo spartito in quel punto (se c'è). */
function writtenChordAt(sg) {
  const ev = S.chordEvents || [];
  let best = null;
  const off = sg.t0 - mStart(sg.m);
  for (const e of ev) {
    if (e.measure !== sg.m) continue;
    if (e.offset <= off + (sg.t1 - sg.t0) - 1e-6 && (!best || e.offset > best.offset)) best = e;
  }
  return best ? best.chord : null;
}

function beatsText(sg) {
  const len = mLenReal(sg.m), b = beatLen(sg.m), s0 = mStart(sg.m);
  if (sg.t0 <= s0 + 1e-6 && sg.t1 >= s0 + len - 1e-6) return 'tutta la battuta';
  const a = Math.round((sg.t0 - s0) / b) + 1, z = Math.round((sg.t1 - s0) / b);
  return z > a ? `tempi ${a}–${z}` : `${a}° tempo`;
}

function miniKeys(chord) {
  // tre ottave da Do: l'accordo in posizione stretta dalla fondamentale
  const W = 13, H = 54, wk = 21;
  const blackOf = [1, 3, 6, 8, 10];
  const whiteIdx = [0, 2, 4, 5, 7, 9, 11];
  const marks = new Map();
  chord.tones.forEach((t) => {
    const iv = t.iv ?? 0;
    const pos = chord.root + (iv < 3 && !chord.single && iv !== 0 ? iv + 12 : iv);
    marks.set(pos, t);
  });
  let svg = `<svg class="hp-kb" viewBox="0 0 ${wk * W} ${H}" width="${wk * W}" height="${H}" aria-hidden="true">`;
  for (let i = 0; i < wk; i++) {
    const pc = whiteIdx[i % 7] + 12 * Math.floor(i / 7);
    const t = marks.get(pc);
    svg += `<rect x="${i * W}" y="0" width="${W - 1}" height="${H}" rx="2" class="wk${t ? ' on ' + roleCls(t.short) : ''}"/>`;
    if (t) svg += `<text x="${i * W + W / 2 - 0.5}" y="${H - 5}" class="kl">${esc(t.short)}</text>`;
  }
  for (let o = 0; o < 3; o++) for (const bpc of blackOf) {
    const pc = bpc + 12 * o;
    const wi = whiteIdx.filter((x) => x < bpc).length + 7 * o;
    const x = wi * W - 4;
    const t = marks.get(pc);
    svg += `<rect x="${x}" y="0" width="8" height="${H * 0.6}" rx="1.5" class="bk${t ? ' on ' + roleCls(t.short) : ''}"/>`;
    if (t) svg += `<text x="${x + 4}" y="${H * 0.6 - 4}" class="kl kb">${esc(t.short)}</text>`;
  }
  return svg + '</svg>';
}

function showHarmNow(i) {
  const p = $('#harmPanel');
  document.body.classList.toggle('harm', harmActive());
  if (!harmActive()) { p.hidden = true; return; }
  const H = ensureHarm();
  const k = harmSegOf(i);
  p.hidden = false;
  markHarm(k);
  if (k === S.harmShown && p.innerHTML) return;
  S.harmShown = k;
  const sg = H && H[k];
  const nav = `<div class="hp-nav">
      <button class="btn small" type="button" data-h="-1" title="Accordo precedente">◀</button>
      <button class="btn small" type="button" data-h="0" title="Ascolta l'accordo (insieme, poi arpeggiato)">🔊</button>
      <button class="btn small" type="button" data-h="1" title="Accordo successivo">▶</button></div>`;
  if (!sg) { p.innerHTML = `<div class="hp-main"><div class="hp-name">—</div></div>${nav}`; return; }
  const where = `<span class="hp-where">Batt. ${esc(mNum(sg.m))} · ${beatsText(sg)}</span>`;
  const written = writtenChordAt(sg);
  const wtxt = written ? `<span class="hp-written" title="Sigla scritta sullo spartito">sigla: ${esc(written)}${italianName(written) ? ' · ' + esc(italianName(written)) : ''}</span>` : '';
  if (sg.rest || !sg.chord) {
    const ns = (sg.notes || []).map((n) => n.name);
    const msg = sg.rest ? 'Pausa: nessuna nota' : ns.length ? `Nessun accordo riconoscibile: ${[...new Set(ns)].slice(0, 6).join(', ')} (melodia o passaggio)` : 'Nessun accordo riconoscibile';
    p.innerHTML = `<div class="hp-main">${where}<div class="hp-name">${esc(msg)}</div>${wtxt}</div>${nav}`;
    return;
  }
  const c = sg.chord;
  const tones = c.tones.map((t) => `<span class="hp-t ${roleCls(t.short)}"><b>${esc(t.name)}</b> ${esc(t.role)}</span>`).join('');
  const byHand = { L: [], R: [] };
  sg.voicing.forEach((n) => {
    const t = c.tones.find((x) => x.pc === ((n.midi % 12) + 12) % 12);
    const cell = `<span class="hp-v ${t ? roleCls(t.short) : 'rx'}">${esc(n.name)}${octOf(n.midi)}<small>${t ? esc(t.short) : '·'}</small></span>`;
    (n.hand === 'L' ? byHand.L : byHand.R).push(cell);
  });
  const voc = (byHand.L.length ? `<span class="hp-h">MS</span>${byHand.L.join('')}` : '') + (byHand.R.length ? `<span class="hp-h">MD</span>${byHand.R.join('')}` : '');
  const how = sg.arpeggio ? 'arpeggiato (le note arrivano una dopo l\'altra)' : 'note suonate insieme';
  const extra = sg.extra && sg.extra.length ? `<div class="hp-extra">Note estranee all'accordo (passaggio, volta, appoggiatura): ${sg.extra.map(esc).join(', ')}</div>` : '';
  p.innerHTML = `<div class="hp-main">
      <div class="hp-top">${where}<span class="hp-sym">${esc(c.sym)}</span>${wtxt}</div>
      <div class="hp-name"><b>${esc(c.name)}</b>${c.single ? '' : ` <span class="hp-inv">${esc(c.inv)}</span>`}</div>
      ${sg.degree ? `<div class="hp-deg"><span class="hp-roman">${esc(sg.degree.roman)}</span> ${esc(sg.degree.func)} <span class="hp-key">in ${esc(sg.degree.key)}</span></div>` : ''}
      <div class="hp-tones">${tones}</div>
      <div class="hp-voc"><span class="hp-lbl">Come è suonato (${how}):</span> ${voc}</div>
      ${extra}
    </div>${miniKeys(c)}${nav}`;
}

function harmGo(dir) {
  const H = ensureHarm();
  if (!H) return;
  let k = harmSegOf(S.idx) + dir;
  while (k >= 0 && k < H.length && (H[k].step < 0 || H[k].rest)) k += dir;
  if (k < 0 || k >= H.length) return;
  stopPlay();
  const i = H[k].step;
  if (S.mode === 'practice' && !S.timed) enterStep(i); else { showStep(i); soundStep(S.steps[i]); }
}
function harmListen() {
  const H = ensureHarm();
  const sg = H && H[harmSegOf(S.idx)];
  if (!sg || !sg.chord) return;
  initAudio();
  const ms = sg.voicing.map((n) => n.midi);
  playNotes(ms, 1.3, 0.75);
  ms.forEach((m, j) => playNotes([m], 0.5, 0.7, 1.5 + j * 0.28));
}
$('#harmPanel').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-h]');
  if (!b) return;
  const d = +b.dataset.h;
  if (d === 0) harmListen(); else harmGo(d);
});
function syncHarmBtn() { $('#btnHarm').classList.toggle('on', S.harmOn); }
$('#btnHarm').addEventListener('click', () => {
  S.harmOn = !S.harmOn;
  localStorage.setItem('harm', S.harmOn ? '1' : '0');
  syncHarmBtn();
  S.harmShown = null;
  drawHarm();
  if (S.loaded) showHarmNow(S.idx);
  if (S.harmOn) toast('🎼 Armonia: sopra ogni battuta l\'accordo riconosciuto; sotto, nome, rivolto e come è suonato', 4500);
});
syncHarmBtn();
