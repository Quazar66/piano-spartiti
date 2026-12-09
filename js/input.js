// Ingressi: pianoforte via Web MIDI e microfono (una nota alla volta).

export class MidiInput {
  constructor({ onNoteOn, onNoteOff, onChange }) {
    this.onNoteOn = onNoteOn;
    this.onNoteOff = onNoteOff;
    this.onChange = onChange; // (eventType, nomeDispositivo, elencoConnessi)
    this.access = null;
    this.supported = !!navigator.requestMIDIAccess;
  }

  async init() {
    if (!this.supported) return false;
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
    } catch (e) {
      this.supported = false;
      return false;
    }
    const attach = (port) => { port.onmidimessage = (msg) => this.handle(msg); };
    this.access.inputs.forEach(attach);
    if (this.connected().length) this.onChange('found', this.connected()[0], this.connected());
    this.access.onstatechange = (e) => {
      const p = e.port;
      if (p.type !== 'input') return;
      if (p.state === 'connected') {
        attach(p);
        if (!p._annunciato) { p._annunciato = true; this.onChange('connected', p.name, this.connected()); }
      } else {
        p._annunciato = false;
        this.onChange('disconnected', p.name, this.connected());
      }
    };
    return true;
  }

  connected() {
    if (!this.access) return [];
    return [...this.access.inputs.values()].filter((p) => p.state === 'connected').map((p) => p.name);
  }

  handle(msg) {
    const [st, d1, d2] = msg.data;
    const cmd = st & 0xf0;
    if (cmd === 0x90 && d2 > 0) this.onNoteOn(d1, 'midi');
    else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) this.onNoteOff(d1, 'midi');
  }
}

// Riconoscimento dell'altezza con autocorrelazione (algoritmo ACF2+).
function autoCorrelate(buf, sampleRate) {
  let size = buf.length;
  let rms = 0;
  for (let i = 0; i < size; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / size);
  if (rms < 0.01) return { freq: -1, rms };
  let r1 = 0, r2 = size - 1;
  const thr = 0.2;
  for (let i = 0; i < size / 2; i++) if (Math.abs(buf[i]) < thr) { r1 = i; break; }
  for (let i = 1; i < size / 2; i++) if (Math.abs(buf[size - i]) < thr) { r2 = size - i; break; }
  buf = buf.slice(r1, r2);
  size = buf.length;
  const c = new Float32Array(size);
  for (let i = 0; i < size; i++) for (let j = 0; j < size - i; j++) c[i] += buf[j] * buf[j + i];
  let d = 0;
  while (d < size - 1 && c[d] > c[d + 1]) d++;
  let maxval = -1, maxpos = -1;
  for (let i = d; i < size; i++) if (c[i] > maxval) { maxval = c[i]; maxpos = i; }
  let T0 = maxpos;
  if (T0 <= 0) return { freq: -1, rms };
  const x1 = c[T0 - 1], x2 = c[T0], x3 = c[T0 + 1] ?? x2;
  const a = (x1 + x3 - 2 * x2) / 2, b = (x3 - x1) / 2;
  if (a) T0 = T0 - b / (2 * a);
  return { freq: sampleRate / T0, rms };
}

export class MicInput {
  constructor({ onNoteOn, onNoteOff, onLevel }) {
    this.onNoteOn = onNoteOn;
    this.onNoteOff = onNoteOff;
    this.onLevel = onLevel || (() => {});
    this.active = false;
  }

  async start() {
    if (this.active) return true;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microfono non disponibile in questo browser');
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    src.connect(this.analyser);
    this.buf = new Float32Array(this.analyser.fftSize);
    this.active = true;
    this.candidate = null; this.count = 0; this.current = null;
    this.armed = true; this.lastRms = 0;
    this.loop();
    return true;
  }

  stop() {
    this.active = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close();
    if (this.current != null) this.onNoteOff(this.current, 'mic');
    this.current = null;
  }

  loop() {
    if (!this.active) return;
    this.analyser.getFloatTimeDomainData(this.buf);
    const { freq, rms } = autoCorrelate(this.buf, this.ctx.sampleRate);
    this.onLevel(rms);
    // attacco: forte aumento di volume -> nuova nota (anche ribattuta)
    if (rms > 0.02 && rms > this.lastRms * 1.6) this.armed = true;
    this.lastRms = rms * 0.7 + this.lastRms * 0.3;
    if (freq > 25 && freq < 4500) {
      const midi = Math.round(69 + 12 * Math.log2(freq / 440));
      if (midi === this.candidate) this.count++;
      else { this.candidate = midi; this.count = 1; }
      if (this.count >= 3 && (this.armed || midi !== this.current)) {
        if (this.current != null && this.current !== midi) this.onNoteOff(this.current, 'mic');
        this.current = midi;
        this.armed = false;
        this.onNoteOn(midi, 'mic');
      }
    } else if (rms < 0.012) {
      if (this.current != null) this.onNoteOff(this.current, 'mic');
      this.current = null; this.candidate = null; this.count = 0; this.armed = true;
    }
    this.raf = requestAnimationFrame(() => this.loop());
  }
}
