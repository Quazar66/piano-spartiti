// Visualizzazione di spartiti PDF (sola lettura) con pdf.js da CDN.
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';
let lib = null;

async function getLib() {
  if (!lib) {
    lib = await import(PDFJS + 'pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
  }
  return lib;
}

export class PdfView {
  constructor(el) {
    this.el = el;
    this.doc = null;
    this.token = 0;
    this.zoom = 1;
  }

  async load(data) {
    const pdfjs = await getLib();
    if (this.doc) this.doc.destroy();
    this.doc = await pdfjs.getDocument({ data }).promise;
    await this.render();
    return this.doc.numPages;
  }

  /** Disegna tutte le pagine adattandole alla larghezza disponibile. */
  async render(zoom = this.zoom) {
    if (!this.doc) return;
    this.zoom = zoom;
    const token = ++this.token;
    // conserva la posizione di lettura (proporzione dello scorrimento)
    const ratio = this.el.scrollHeight ? this.el.scrollTop / this.el.scrollHeight : 0;
    this.el.innerHTML = '';
    const avail = Math.max(240, this.el.clientWidth - 16);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const jobs = [];
    for (let p = 1; p <= this.doc.numPages; p++) {
      const page = await this.doc.getPage(p);
      if (token !== this.token) return;
      const base = page.getViewport({ scale: 1 });
      const cssW = Math.min(avail * zoom, base.width * 3);
      const vp = page.getViewport({ scale: (cssW / base.width) * dpr });
      const box = document.createElement('div');
      box.className = 'pdf-page';
      box.dataset.page = p;
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      canvas.style.width = `${Math.floor(vp.width / dpr)}px`;
      canvas.style.height = `${Math.floor(vp.height / dpr)}px`;
      const num = document.createElement('span');
      num.className = 'pdf-num';
      num.textContent = `${p} / ${this.doc.numPages}`;
      box.append(canvas, num);
      this.el.appendChild(box);
      jobs.push({ page, canvas, vp });
    }
    this.el.scrollTop = ratio * this.el.scrollHeight;
    for (const { page, canvas, vp } of jobs) {
      if (token !== this.token) return;
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    }
  }

  /** Scorre alla pagina precedente (-1) o successiva (+1). */
  turn(dir) {
    const pages = [...this.el.querySelectorAll('.pdf-page')];
    if (!pages.length) return;
    const top = this.el.scrollTop;
    let cur = 0;
    pages.forEach((pg, i) => { if (pg.offsetTop <= top + 10) cur = i; });
    const target = pages[Math.max(0, Math.min(pages.length - 1, cur + dir))];
    this.el.scrollTo({ top: target.offsetTop, behavior: 'smooth' });
  }

  close() {
    this.token++;
    if (this.doc) { this.doc.destroy(); this.doc = null; }
    this.el.innerHTML = '';
  }
}
