// Pianoforte 3D con le mani del pianista.
// Tastiera completa (88 tasti) in prospettiva; due mani 3D articolate
// (modello "generic-hand" di WebXR Input Profiles, licenza MIT) le cui dita
// vengono piegate con una cinematica inversa (CCD) fino al tasto da suonare,
// secondo la diteggiatura calcolata dall'app.
import * as THREE from './vendor/three.module.min.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { isBlack } from './fingering.js';

// --- misure reali in metri ---
const LO = 21, HI = 108;            // La0 … Do8
const WW = 0.0235;                  // larghezza tasto bianco
const WL = 0.15;                    // lunghezza tasto bianco
const BW = 0.0128, BL = 0.095;      // tasto nero
const BH = 0.011;                   // il nero sporge sopra il bianco
const WHITE_NAMES = { 0: 'Do', 2: 'Re', 4: 'Mi', 5: 'Fa', 7: 'Sol', 9: 'La', 11: 'Si' };
// posizione naturale dei polpastrelli rispetto al pollice (in tasti bianchi)
const OFF = [0, 0, 1.15, 2.1, 3.0, 3.85];
// profondità del polpastrello sul tasto bianco (il pollice e il mignolo suonano più vicini al bordo)
const TIPZ = [0, -0.006, -0.03, -0.032, -0.03, -0.02];
const FNAME = [null, 'thumb', 'index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'];

const COL = {
  white: new THREE.Color('#f3f1ea'), black: new THREE.Color('#141414'),
  R: { w: new THREE.Color('#6fa8ff'), b: new THREE.Color('#2f74e0') },
  L: { w: new THREE.Color('#ffb062'), b: new THREE.Color('#e2780a') },
  acc: { w: new THREE.Color('#ddd6c8'), b: new THREE.Color('#6d6558') },
  ok: new THREE.Color('#18a34a'), bad: new THREE.Color('#dc2626'),
};

const v3 = () => new THREE.Vector3();
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class Piano3D {
  /** container: elemento HTML; onPress/onRelease(midi) per il tocco sui tasti. */
  constructor(container, onPress, onRelease) {
    this.el = container;
    this.onPress = onPress;
    this.onRelease = onRelease;
    this.keys = new Map();
    this.hl = new Map();        // midi -> {hand, acc}
    this.flashes = new Map();   // midi -> {color, until}
    this.pulses = new Map();    // midi -> until
    this.pressedBy = new Map(); // midi -> Set(motivi)
    this.view = { lo: 48, hi: 84 };
    this.nums = true;
    this.handsData = { R: null, L: null };
    this.cur = [];
    this.show = { R: true, L: true };
    this.dur = 400;
    this.cx = 0;
    this.lastActive = performance.now();
    this.running = false;
  }

  async init() {
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = r;
    this.el.appendChild(r.domElement);
    this.overlay = document.createElement('div');
    this.overlay.className = 'p3d-overlay';
    this.el.appendChild(this.overlay);

    const sc = new THREE.Scene();
    sc.background = new THREE.Color('#0c0d10');
    this.scene = sc;
    this.camera = new THREE.PerspectiveCamera(24, 2, 0.02, 10);

    sc.add(new THREE.HemisphereLight(0xfff4ea, 0x202028, 1.1));
    const key = new THREE.DirectionalLight(0xfff1e0, 2.4);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 1024);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.01;
    const sc2 = key.shadow.camera;
    sc2.left = -0.5; sc2.right = 0.5; sc2.top = 0.35; sc2.bottom = -0.35; sc2.near = 0.1; sc2.far = 2;
    sc.add(key, key.target);
    this.keyLight = key;
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.5);
    fill.position.set(0.6, 0.5, 0.8);
    sc.add(fill);

    this.buildPiano();
    await this.loadHands();
    this.bindInput();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.el);
    this.resize();
    this.kick();
  }

  // ---------------- tastiera ----------------
  buildPiano() {
    let whites = 0;
    for (let m = LO; m <= HI; m++) if (!isBlack(m)) whites++;
    this.totalW = whites * WW;
    const x0 = -this.totalW / 2;
    const gW = new THREE.BoxGeometry(WW - 0.0009, 0.02, WL);
    gW.translate(0, -0.01, WL / 2);
    const gB = new THREE.BoxGeometry(BW, 0.02, BL);
    gB.translate(0, BH - 0.01, BL / 2);
    // smussa leggermente gli spigoli del nero (piramide tronca)
    const pos = gB.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) > BH - 0.005) pos.setX(i, pos.getX(i) * 0.82);
    }
    gB.computeVertexNormals();
    let wi = 0;
    for (let m = LO; m <= HI; m++) {
      const black = isBlack(m);
      const x = black ? x0 + wi * WW : x0 + (wi + 0.5) * WW;
      const mat = new THREE.MeshStandardMaterial({
        color: black ? COL.black : COL.white,
        roughness: black ? 0.3 : 0.28,
        metalness: 0,
      });
      const mesh = new THREE.Mesh(black ? gB : gW, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.midi = m;
      const pivot = new THREE.Group();
      pivot.position.set(x, 0, -WL);
      pivot.add(mesh);
      if (!black) {
        const lab = this.label(m);
        if (lab) pivot.add(lab);
        wi++;
      }
      this.scene.add(pivot);
      this.keys.set(m, { m, black, x, pivot, mesh, mat, angle: 0 });
    }
    // corpo del pianoforte: piano dei tasti, listello frontale, leggio/cassa dietro
    const dark = new THREE.MeshStandardMaterial({ color: '#0b0b0c', roughness: 0.22, metalness: 0.1 });
    const bed = new THREE.Mesh(new THREE.BoxGeometry(this.totalW + 0.1, 0.03, WL + 0.06), dark);
    bed.position.set(0, -0.037, -WL / 2 - 0.01);
    bed.receiveShadow = true;
    const back = new THREE.Mesh(new THREE.BoxGeometry(this.totalW + 0.1, 0.09, 0.05), dark);
    back.position.set(0, 0.02, -WL - 0.03);
    back.receiveShadow = true;
    const felt = new THREE.Mesh(new THREE.BoxGeometry(this.totalW, 0.004, 0.004),
      new THREE.MeshStandardMaterial({ color: '#6e1420', roughness: 0.9 }));
    felt.position.set(0, 0.004, -WL - 0.004);
    const cheekL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, WL + 0.08), dark);
    cheekL.position.set(-this.totalW / 2 - 0.025, 0.005, -WL / 2 - 0.02);
    const cheekR = cheekL.clone();
    cheekR.position.x = -cheekL.position.x;
    this.scene.add(bed, back, felt, cheekL, cheekR);
  }

  label(m) {
    const pc = m % 12;
    const txt = WHITE_NAMES[pc] + (pc === 0 ? Math.floor(m / 12) - 1 : '');
    const c = document.createElement('canvas');
    c.width = 64; c.height = 32;
    const g = c.getContext('2d');
    g.fillStyle = pc === 0 ? '#3a3f4a' : '#7a7f88';
    g.font = `${pc === 0 ? 'bold ' : ''}22px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(txt, 32, 17);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const p = new THREE.Mesh(new THREE.PlaneGeometry(WW * 0.9, WW * 0.45),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    p.rotation.x = -Math.PI / 2;
    p.position.set(0, 0.0004, WL - 0.012);
    return p;
  }

  keyX(m) { return this.keys.get(m)?.x ?? null; }

  // ---------------- mani ----------------
  async loadHands() {
    const loader = new GLTFLoader();
    const base = new URL('../models/', import.meta.url).href;
    const [l, r] = await Promise.all([loader.loadAsync(base + 'hand-left.glb'), loader.loadAsync(base + 'hand-right.glb')]);
    this.hands = { L: this.setupHand(l.scene, 'L'), R: this.setupHand(r.scene, 'R') };
  }

  setupHand(gscene, h) {
    gscene.updateMatrixWorld(true);
    const bones = {};
    gscene.traverse((o) => { if (o.isBone) bones[o.name] = o; });
    // nel modello le ossa sono tutte sorelle: ricostruisce le catene dito per dito
    const chain = (names) => {
      for (let i = 1; i < names.length; i++) bones[names[i - 1]].attach(bones[names[i]]);
    };
    chain(['wrist', 'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip']);
    for (const f of ['index-finger', 'middle-finger', 'ring-finger', 'pinky-finger']) {
      chain(['wrist', `${f}-metacarpal`, `${f}-phalanx-proximal`, `${f}-phalanx-intermediate`, `${f}-phalanx-distal`, `${f}-tip`]);
    }
    const skin = new THREE.MeshPhysicalMaterial({
      color: '#e7b296', roughness: 0.52, metalness: 0,
      sheen: 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color('#ffb48f'),
      clearcoat: 0.08, clearcoatRoughness: 0.6, transparent: true, opacity: 1,
    });
    gscene.traverse((o) => {
      if (o.isMesh) {
        o.material = skin;
        o.castShadow = true;
        o.frustumCulled = false;
        o.geometry.computeVertexNormals();
      }
    });
    // orientamento: dita in avanti verso il leggio, palmo verso i tasti
    const P = (n) => { const p = v3(); bones[n].getWorldPosition(p); return p; };
    const d = P('middle-finger-phalanx-proximal').sub(P('wrist')).normalize();
    const l = P('index-finger-phalanx-proximal').sub(P('pinky-finger-phalanx-proximal'));
    l.addScaledVector(d, -l.dot(d)).normalize();
    const c = v3().crossVectors(d, l);
    const dT = new THREE.Vector3(0, -0.18, -1).normalize();
    const lT = new THREE.Vector3(h === 'R' ? -1 : 1, 0, 0);
    lT.addScaledVector(dT, -lT.dot(dT)).normalize();
    const cT = v3().crossVectors(dT, lT);
    const Ms = new THREE.Matrix4().makeBasis(d, l, c);
    const Mt = new THREE.Matrix4().makeBasis(dT, lT, cT);
    const Rm = Mt.multiply(Ms.transpose());
    // misure di riposo nello spazio del modello (prima di orientare la mano)
    const knuckleLocal = P('middle-finger-phalanx-proximal');
    const dirsLocal = [];
    for (let f = 1; f <= 5; f++) {
      const n = FNAME[f];
      dirsLocal[f] = P(`${n}-tip`).sub(P(f === 1 ? `${n}-metacarpal` : `${n}-phalanx-proximal`)).normalize();
    }
    // avambraccio: prosegue il polso verso il pianista
    const wristP = P('wrist');
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.025, 0.3, 28, 1, true), skin);
    arm.geometry.translate(0, 0.15, 0);
    arm.geometry.scale(1, 1, 0.72);
    const dorsalM = h === 'R' ? c.clone() : c.clone().negate();
    const back = d.clone().negate().addScaledVector(dorsalM, -0.3).normalize();
    const ax = l.clone().addScaledVector(back, -l.dot(back)).normalize();
    const az = v3().crossVectors(ax, back);
    const armBasis = new THREE.Matrix4().makeBasis(ax, back, az);
    arm.quaternion.setFromRotationMatrix(armBasis);
    arm.position.copy(wristP).addScaledVector(d, 0.016);
    arm.castShadow = true;
    gscene.add(arm);
    const root = new THREE.Group();
    root.quaternion.setFromRotationMatrix(Rm);
    const s = 1.02;
    root.scale.setScalar(s);
    root.add(gscene);
    this.scene.add(root);
    // il dorso: c per la destra, -c per la sinistra (mano specchiata)
    const dorsalLocal = (h === 'R' ? c.clone() : c.clone().negate());

    const H = { h, root, bones, skin, dorsalLocal, knuckleLocal, s, fingers: [], targets: [], goals: [], pos: v3(), goalPos: v3(), visible: false, acc: false };
    root.visible = false;
    // dati di riposo per ogni dito
    for (let f = 1; f <= 5; f++) {
      const n = FNAME[f];
      const joints = f === 1
        ? [bones[`${n}-metacarpal`], bones[`${n}-phalanx-proximal`], bones[`${n}-phalanx-distal`]]
        : [bones[`${n}-phalanx-proximal`], bones[`${n}-phalanx-intermediate`], bones[`${n}-phalanx-distal`]];
      const tip = bones[`${n}-tip`];
      const dirLocal = dirsLocal[f];
      H.fingers[f] = {
        f, joints, tip, dirLocal,
        rest: joints.map((j) => j.quaternion.clone()),
        ang: joints.map(() => ({ flex: 0, abd: 0 })),
      };
      H.targets[f] = null;
      H.goals[f] = v3();
    }
    // posizione naturale delle dita rispetto alla nocca del medio (mano appoggiata)
    root.position.set(0, 0, 0);
    root.updateMatrixWorld(true);
    const kW = knuckleLocal.clone().applyMatrix4(root.matrixWorld);
    H.restX = [];
    for (let f = 1; f <= 5; f++) {
      const b = f === 1 ? bones['thumb-tip'] : bones[`${FNAME[f]}-phalanx-proximal`];
      const p = v3();
      b.getWorldPosition(p);
      H.restX[f] = p.x - kW.x;
    }
    return H;
  }

  // ---------------- API usata dall'app ----------------
  setRange(lo, hi) { this.view = { lo, hi }; this.kick(); }

  clear() { this.hl.clear(); this.kick(); }

  highlight(midi, hand, finger, acc = false) { this.hl.set(midi, { hand: hand === 'L' ? 'L' : 'R', acc }); this.kick(); }

  flash(midi, kind) {
    const now = performance.now();
    if (kind === 'ok') this.flashes.set(midi, { color: COL.ok, until: now + 600 });
    else if (kind === 'bad') this.flashes.set(midi, { color: COL.bad, until: now + 700 });
    // ogni nota suonata (tocco, MIDI, microfono) abbassa brevemente il tasto
    this.press(midi, 'hit', true);
    clearTimeout(this.keys.get(midi)?._ht);
    const k = this.keys.get(midi);
    if (k) k._ht = setTimeout(() => this.press(midi, 'hit', false), 160);
    this.kick();
  }

  pulse(midis) {
    const until = performance.now() + 1300;
    midis.forEach((m) => this.pulses.set(m, until));
    this.kick();
  }

  reveal() { /* la telecamera segue già le mani */ }

  /** Tasto abbassato per un motivo ('play', 'hit', 'midi', 'touch'). */
  press(midi, why, on) {
    let s = this.pressedBy.get(midi);
    if (!s) { s = new Set(); this.pressedBy.set(midi, s); }
    if (on) s.add(why); else s.delete(why);
    this.kick();
  }

  setPlaying(midis) {
    for (const [m, s] of this.pressedBy) if (s.has('play') && !midis.includes(m)) s.delete('play');
    midis.forEach((m) => this.press(m, 'play', true));
  }

  resetHands() {
    this.handsData = { R: null, L: null };
    this.cur = [];
    if (this.hands) for (const h of ['R', 'L']) this.hands[h].visible = false;
    this.kick();
  }

  /** Stessa interfaccia delle mani 2D: notes [{midi, finger, hand, held, accomp}] */
  updateHands(notes, opts = {}) {
    this.cur = notes;
    if (opts.show) this.show = opts.show;
    if (opts.nums !== undefined) this.nums = opts.nums;
    if (opts.dur) this.dur = opts.dur;
    if (!this.hands) return;
    for (const h of ['R', 'L']) this.planHand(h, true);
    this.kick();
  }

  // ---------------- pianificazione della posa ----------------
  planHand(h, fresh) {
    const H = this.hands[h];
    const now = this.cur.filter((n) => n.hand === h && n.finger >= 1 && n.finger <= 5);
    if (!this.show[h]) { H.visible = false; return; }
    if (now.length) {
      this.handsData[h] = now.map((n) => ({ midi: n.midi, finger: n.finger, held: n.held }));
      H.acc = now.every((n) => n.accomp);
    }
    const ref = this.handsData[h];
    if (!ref) { H.visible = false; return; }
    const known = new Map();
    ref.forEach((n) => { const x = this.keyX(n.midi); if (x != null && !known.has(n.finger)) known.set(n.finger, { x, midi: n.midi }); });
    if (!known.size) { H.visible = false; return; }
    const dir = h === 'R' ? 1 : -1;
    const xs = [];
    for (let f = 1; f <= 5; f++) {
      if (known.has(f)) { xs[f] = known.get(f).x; continue; }
      let lo = null, hi = null;
      for (let g = f - 1; g >= 1; g--) if (known.has(g)) { lo = g; break; }
      for (let g = f + 1; g <= 5; g++) if (known.has(g)) { hi = g; break; }
      if (lo && hi) {
        const a = known.get(lo).x, b = known.get(hi).x;
        xs[f] = a + (b - a) * (OFF[f] - OFF[lo]) / (OFF[hi] - OFF[lo]);
      } else if (lo) xs[f] = known.get(lo).x + dir * (OFF[f] - OFF[lo]) * WW;
      else xs[f] = known.get(hi).x - dir * (OFF[hi] - OFF[f]) * WW;
    }
    const down = new Map();
    if (now.length) now.forEach((n) => { if (!down.has(n.finger)) down.set(n.finger, n); });
    // posizione della mano: media degli scarti rispetto alla posizione naturale
    let sx = 0, cnt = 0, anyBlack = false;
    for (let f = 1; f <= 5; f++) {
      const w = down.has(f) ? 3 : 1;
      sx += (xs[f] - H.restX[f]) * w;
      cnt += w;
      if (down.has(f) && isBlack(down.get(f).midi)) anyBlack = true;
    }
    const kx = sx / cnt;
    H.goalPos.set(kx, 0.054, anyBlack ? 0.0 : 0.016);
    if (!H.visible) {
      H.visible = true;
      H.pos.copy(H.goalPos);
      H.placed = false;
    }
    for (let f = 1; f <= 5; f++) {
      const n = down.get(f);
      const thumb = f === 1;
      const g = H.goals[f];
      if (n) {
        const black = isBlack(n.midi);
        const top = black ? BH : 0;
        g.set(xs[f], top + 0.0055, black ? -WL + BL - 0.016 : TIPZ[f]);
        // nuovo attacco: il dito parte un po' più in alto e scende sul tasto
        const t = H.targets[f];
        if (fresh && !n.held && t) t.y = Math.max(t.y, top + 0.02);
      } else {
        g.set(xs[f], 0.024, TIPZ[f] - 0.002);
      }
      H.fingers[f].down = !!n;
      H.fingers[f].midi = n ? n.midi : null;
      if (!H.targets[f]) H.targets[f] = g.clone();
    }
  }

  // ---------------- animazione ----------------
  kick() {
    this.lastActive = performance.now();
    if (!this.running && this.renderer) {
      this.running = true;
      this.prevT = performance.now();
      requestAnimationFrame((t) => this.frame(t));
    }
  }

  frame(t) {
    if (!this.el.isConnected || !this.el.clientWidth) { this.running = false; return; }
    const dt = Math.min(0.05, Math.max(0.001, (t - this.prevT) / 1000));
    this.prevT = t;
    const moving = this.step(dt, t);
    this.renderer.render(this.scene, this.camera);
    this.drawNums();
    if (moving || t - this.lastActive < 1200) requestAnimationFrame((tt) => this.frame(tt));
    else this.running = false;
  }

  step(dt, now) {
    let moving = false;
    const pnow = performance.now();
    // tasti: colore e abbassamento
    for (const k of this.keys.values()) {
      const m = k.m;
      const s = this.pressedBy.get(m);
      const pressed = s && s.size > 0;
      const goal = pressed ? (k.black ? 0.07 : 0.045) : 0;
      const a = k.angle + (goal - k.angle) * (1 - Math.exp(-dt / 0.03));
      if (Math.abs(a - k.angle) > 1e-5) moving = true;
      k.angle = a;
      k.pivot.rotation.x = a;
      let col = k.black ? COL.black : COL.white;
      const hl = this.hl.get(m);
      if (hl) col = hl.acc ? COL.acc[k.black ? 'b' : 'w'] : COL[hl.hand][k.black ? 'b' : 'w'];
      const fl = this.flashes.get(m);
      if (fl) { if (fl.until > pnow) { col = fl.color; moving = true; } else this.flashes.delete(m); }
      k.mat.color.copy(col);
      const pu = this.pulses.get(m);
      if (pu && pu > pnow) {
        const v = 0.5 + 0.5 * Math.sin(pnow / 70);
        k.mat.emissive.setRGB(0.9 * v, 0.75 * v, 0.05 * v);
        moving = true;
      } else {
        if (pu) this.pulses.delete(m);
        // il tasto suonato "si accende" un po' per distinguersi da quelli solo tenuti
        if (pressed && hl && !hl.acc) k.mat.emissive.copy(col).multiplyScalar(k.black ? 0.35 : 0.22);
        else k.mat.emissive.setRGB(0, 0, 0);
      }
    }
    if (!this.hands) return moving;
    // mani
    const tauHand = clamp(this.dur / 1000 * 0.3, 0.05, 0.16);
    const tauF = clamp(this.dur / 1000 * 0.18, 0.025, 0.07);
    for (const h of ['R', 'L']) {
      const H = this.hands[h];
      H.root.visible = H.visible;
      if (!H.visible) continue;
      const kH = 1 - Math.exp(-dt / tauHand);
      const before = H.pos.clone();
      H.pos.lerp(H.goalPos, H.placed ? kH : 1);
      H.placed = true;
      if (before.distanceToSquared(H.pos) > 1e-10) moving = true;
      H.skin.opacity = H.acc ? 0.55 : 1;
      H.skin.color.set(H.acc ? '#c9b8ad' : '#e7b296');
      // posiziona la mano: la nocca del medio in H.pos
      H.root.position.set(0, 0, 0);
      H.root.updateMatrixWorld(true);
      const kW = H.knuckleLocal.clone().applyMatrix4(H.root.matrixWorld);
      H.root.position.copy(H.pos).sub(kW);
      H.root.updateMatrixWorld(true);
      const kF = 1 - Math.exp(-dt / tauF);
      for (let f = 1; f <= 5; f++) {
        const T = H.targets[f], G = H.goals[f];
        // traiettoria ad arco quando il dito cambia tasto
        const lift = Math.min(0.02, Math.abs(T.x - G.x) * 0.7);
        const gy = G.y + lift;
        const ox = T.x, oy = T.y, oz = T.z;
        T.x += (G.x - T.x) * kF;
        T.y += (gy - T.y) * kF;
        T.z += (G.z - T.z) * kF;
        if (Math.abs(T.x - ox) + Math.abs(T.y - oy) + Math.abs(T.z - oz) > 1e-6) moving = true;
        this.solveFinger(H, f, T);
      }
    }
    // telecamera: segue le mani
    const hs = ['R', 'L'].map((h) => this.hands[h]).filter((H) => H.visible);
    let goalX;
    if (hs.length) goalX = hs.reduce((a, H) => a + H.pos.x, 0) / hs.length;
    else {
      const a = this.keyX(clamp(this.view.lo, LO, HI)), b = this.keyX(clamp(this.view.hi, LO, HI));
      goalX = ((a ?? 0) + (b ?? 0)) / 2;
    }
    const half = this.viewW / 2;
    goalX = clamp(goalX, -this.totalW / 2 + half - 0.03, this.totalW / 2 - half + 0.03);
    const ncx = this.cx + (goalX - this.cx) * (1 - Math.exp(-dt / 0.35));
    if (Math.abs(ncx - this.cx) > 1e-5) moving = true;
    this.cx = ncx;
    this.placeCamera();
    return moving;
  }

  /** CCD con articolazioni a cerniera (flessione) + abduzione alla base. */
  solveFinger(H, f, target) {
    const F = H.fingers[f];
    const wq = new THREE.Quaternion();
    H.root.getWorldQuaternion(wq);
    const dorsal = H.dorsalLocal.clone().applyQuaternion(wq).normalize();
    const fdir = F.dirLocal.clone().applyQuaternion(wq).normalize();
    const flexAxis = v3().crossVectors(dorsal, fdir).normalize();
    const thumb = f === 1;
    const LIM = thumb
      ? [{ flex: [-0.8, 0.9], abd: [-0.9, 0.7] }, { flex: [-0.3, 1.0], abd: [-0.3, 0.3] }, { flex: [-0.3, 1.2], abd: [0, 0] }]
      : [{ flex: [-0.25, 1.45], abd: [-0.32, 0.32] }, { flex: [0, 1.75], abd: [0, 0] }, { flex: [0, 1.25], abd: [0, 0] }];
    const tipP = v3(), jP = v3(), v1 = v3(), v2 = v3(), tmp = v3();
    const rotate = (j, axis, delta) => {
      const qW = new THREE.Quaternion().setFromAxisAngle(axis, delta);
      const cur = new THREE.Quaternion(); j.getWorldQuaternion(cur);
      const par = new THREE.Quaternion(); j.parent.getWorldQuaternion(par);
      j.quaternion.copy(par.invert().multiply(qW.multiply(cur)));
      j.updateMatrixWorld(true);
    };
    const hinge = (ji, axis, kind) => {
      const j = F.joints[ji];
      const lim = LIM[ji][kind];
      if (lim[0] === lim[1]) return;
      F.tip.getWorldPosition(tipP);
      j.getWorldPosition(jP);
      v1.subVectors(tipP, jP); v2.subVectors(target, jP);
      v1.addScaledVector(axis, -v1.dot(axis));
      v2.addScaledVector(axis, -v2.dot(axis));
      if (v1.lengthSq() < 1e-10 || v2.lengthSq() < 1e-10) return;
      let ang = Math.atan2(tmp.crossVectors(v1, v2).dot(axis), v1.dot(v2));
      const st = F.ang[ji];
      const nv = clamp(st[kind] + ang * 0.8, lim[0], lim[1]);
      const delta = nv - st[kind];
      if (Math.abs(delta) < 1e-6) return;
      st[kind] = nv;
      rotate(j, axis, delta);
    };
    for (let it = 0; it < 8; it++) {
      for (let ji = F.joints.length - 1; ji >= 0; ji--) {
        hinge(ji, flexAxis, 'flex');
        if (ji === 0) hinge(0, dorsal, 'abd');
      }
      F.tip.getWorldPosition(tipP);
      if (tipP.distanceToSquared(target) < 1e-8) break;
    }
    // accoppiamento naturale: la falangetta segue la falangina
    if (!thumb) {
      const want = F.ang[1].flex * 0.62;
      const st = F.ang[2];
      const nv = clamp(st.flex + (want - st.flex) * 0.25, 0, 1.25);
      if (Math.abs(nv - st.flex) > 1e-6) { rotate(F.joints[2], flexAxis, nv - st.flex); st.flex = nv; }
    }
  }

  // ---------------- telecamera e dimensioni ----------------
  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.placeCamera(true);
    this.kick();
  }

  placeCamera() {
    const w = this.el.clientWidth || 800, h = this.el.clientHeight || 300;
    const a = w / h;
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    // vista dall'alto (quasi a piombo): i tasti premuti restano visibili oltre le punte delle dita
    const elev = THREE.MathUtils.degToRad(74);
    const lo = this.keyX(clamp(this.view.lo, LO, HI)) ?? -0.3, hi = this.keyX(clamp(this.view.hi, LO, HI)) ?? 0.3;
    // larghezza: l'estensione del brano (almeno 2 ottave e mezzo) riempie lo schermo
    const want = Math.max(Math.abs(hi - lo) + WW * 3, WW * 18);
    const maxW = Math.min(this.totalW + 0.02, (w / 15) * WW); // tasti bianchi di almeno ~15 px
    const viewW = clamp(want, 0.3, maxW);
    let D = viewW / (2 * t * a);
    // profondità inquadrata: tastiera + dita/dorso della mano, non di più
    const dOf = (d) => d * Math.sin(elev) / (2 * t);
    D = clamp(D, dOf(0.23), dOf(0.33));
    this.viewW = 2 * D * t * a;
    const vis = 2 * D * t / Math.sin(elev);           // profondità visibile sul piano dei tasti
    const top = -WL - 0.018;                           // bordo superiore: subito dietro i tasti
    const look = new THREE.Vector3(this.cx, 0.0, top + vis / 2);
    this.camera.position.set(look.x, look.y + D * Math.sin(elev), look.z + D * Math.cos(elev));
    this.camera.lookAt(look);
    this.keyLight.position.set(this.cx - 0.25, 0.8, 0.35);
    this.keyLight.target.position.set(this.cx, 0, -0.05);
  }

  // numeri delle dita sopra i tasti premuti
  drawNums() {
    if (!this.numEls) this.numEls = {};
    const w = this.el.clientWidth, h = this.el.clientHeight;
    const used = new Set();
    if (this.hands && this.nums) {
      for (const hName of ['R', 'L']) {
        const H = this.hands[hName];
        if (!H.visible) continue;
        for (let f = 1; f <= 5; f++) {
          const F = H.fingers[f];
          if (!F.down || F.midi == null) continue;
          const k = this.keys.get(F.midi);
          if (!k) continue;
          const p = new THREE.Vector3(k.x, k.black ? BH : 0, -WL + 0.012).project(this.camera);
          const id = hName + f;
          let el = this.numEls[id];
          if (!el) {
            el = document.createElement('span');
            el.className = 'num on';
            el.dataset.hand = hName;
            el.textContent = f;
            this.overlay.appendChild(el);
            this.numEls[id] = el;
          }
          el.hidden = false;
          el.classList.toggle('acc', H.acc);
          el.style.left = `${(p.x * 0.5 + 0.5) * w}px`;
          el.style.top = `${(-p.y * 0.5 + 0.5) * h}px`;
          used.add(id);
        }
      }
    }
    for (const [id, el] of Object.entries(this.numEls)) if (!used.has(id)) el.hidden = true;
  }

  // ---------------- tocco sui tasti ----------------
  bindInput() {
    const ray = new THREE.Raycaster();
    const meshes = [...this.keys.values()].map((k) => k.mesh);
    const active = new Map();
    const pick = (e) => {
      const r = this.renderer.domElement.getBoundingClientRect();
      const p = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(p, this.camera);
      const hit = ray.intersectObjects(meshes, false)[0];
      return hit ? hit.object.userData.midi : null;
    };
    const cv = this.renderer.domElement;
    cv.style.touchAction = 'none';
    cv.addEventListener('pointerdown', (e) => {
      const m = pick(e);
      if (m == null) return;
      e.preventDefault();
      cv.setPointerCapture?.(e.pointerId);
      active.set(e.pointerId, m);
      this.press(m, 'touch', true);
      this.onPress?.(m);
    });
    const up = (e) => {
      const m = active.get(e.pointerId);
      if (m == null) return;
      active.delete(e.pointerId);
      this.press(m, 'touch', false);
      this.onRelease?.(m);
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
  }
}

/** Verifica rapida del supporto WebGL. */
export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch (e) { return false; }
}
