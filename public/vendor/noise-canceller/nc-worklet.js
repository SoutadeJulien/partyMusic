// AudioWorklet du noiseCanceller : DeepFilterNet3 + VoiceGuard (nc_core.wasm), 48 kHz mono.
//
// Le navigateur appelle process() par blocs de 128 échantillons ; le modèle travaille par trames
// de 480 (10 ms). On accumule l'entrée, on traite chaque trame complète, et la sortie passe par
// une file amorcée de 480 zéros : il y a toujours de quoi remplir le bloc suivant (+10 ms de latence).
//
// Messages reçus  : { type: 'param', id, value }   (voir PARAMS dans noise-canceller.js)
// Messages envoyés : { type: 'ready', latencyMs } puis { type: 'stats', frames: Float32Array } toutes les ~50 ms
//   (FRAME_STATS valeurs par trame : lsnr, vad, gain, ouvert, entrée dB, sortie dB, latence, temps de calcul ms, compensation dB)

const FRAME_STATS = 9;
// latence totale : traitement + amorce de la file de sortie
const exports_latency = (proc) => proc.w.nc_latency_ms(proc.p) + (proc.hop * 1000) / sampleRate;
const now = globalThis.performance?.now ? () => globalThis.performance.now() : () => Date.now();

class NoiseCancellerProcessor extends AudioWorkletProcessor {
  constructor({ processorOptions: { module, lookahead = 3, params = [] } }) {
    super();
    this.alive = true;
    try {
      const { exports } = new WebAssembly.Instance(module, {});
      this.w = exports;
      this.p = exports.nc_create(lookahead);
      if (!this.p) throw new Error('nc_create a échoué');
      this.hop = exports.nc_frame_len(this.p);
      for (const [id, value] of params) exports.nc_set_param(this.p, id, value);
    } catch (e) {
      this.port.postMessage({ type: 'error', message: String(e?.message ?? e) });
      this.alive = false;
      return;
    }
    this.inBuf = new Float32Array(this.hop);
    this.inFill = 0;
    // file de sortie circulaire
    this.outBuf = new Float32Array(this.hop * 8);
    this.outRead = 0;
    this.outCount = this.hop; // amorce
    this.pending = [];
    this.lastPost = 0;
    this.errors = 0;
    this.port.onmessage = ({ data }) => {
      if (data.type === 'param' && this.p) this.w.nc_set_param(this.p, data.id, data.value);
      else if (data.type === 'destroy') this.destroy();
    };
    this.statsView();
    this.port.postMessage({ type: 'ready', latencyMs: exports_latency(this) });
  }

  // la mémoire wasm peut grandir : les vues sont refaites si le tampon change
  statsView() {
    const buf = this.w.memory.buffer;
    if (this.viewBuf !== buf) {
      this.viewBuf = buf;
      this.input = new Float32Array(buf, this.w.nc_input(this.p), this.hop);
      this.output = new Float32Array(buf, this.w.nc_output(this.p), this.hop);
      this.stats = new Float32Array(buf, this.w.nc_stats(this.p), FRAME_STATS);
    }
  }

  destroy() {
    if (this.p) this.w.nc_destroy(this.p);
    this.p = 0;
    this.alive = false;
  }

  runFrame() {
    this.statsView();
    this.input.set(this.inBuf);
    const t = now();
    if (this.w.nc_process(this.p) !== 0) this.errors++;
    const dt = now() - t;
    this.statsView();
    const cap = this.outBuf.length;
    let wpos = (this.outRead + this.outCount) % cap;
    for (let i = 0; i < this.hop; i++) {
      this.outBuf[wpos] = this.output[i];
      wpos = (wpos + 1) % cap;
    }
    this.outCount = Math.min(cap, this.outCount + this.hop);
    const s = Array.from(this.stats);
    s[7] = dt;
    this.pending.push(...s);
  }

  process(inputs, outputs) {
    const out = outputs[0][0];
    if (!this.alive) {
      // pas de traitement possible : on laisse passer le son tel quel
      const inp = inputs[0][0];
      if (out && inp) out.set(inp);
      return !!this.p || this.p === undefined;
    }
    const inp = inputs[0][0];
    const n = out.length;
    for (let i = 0; i < n; i++) {
      this.inBuf[this.inFill++] = inp ? inp[i] : 0;
      if (this.inFill === this.hop) {
        this.inFill = 0;
        this.runFrame();
      }
    }
    const cap = this.outBuf.length;
    for (let i = 0; i < n; i++) {
      if (this.outCount > 0) {
        out[i] = this.outBuf[this.outRead];
        this.outRead = (this.outRead + 1) % cap;
        this.outCount--;
      } else out[i] = 0;
    }
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(out);
    if (currentTime - this.lastPost > 0.05 && this.pending.length) {
      this.lastPost = currentTime;
      const frames = new Float32Array(this.pending);
      this.pending.length = 0;
      this.port.postMessage({ type: 'stats', frames, errors: this.errors }, [frames.buffer]);
    }
    return true;
  }
}

registerProcessor('noise-canceller', NoiseCancellerProcessor);
