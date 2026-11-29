// AudioWorklet : récupère le son brut (PCM) d'un nœud Web Audio pour l'encoder en Opus.
// Envoie des blocs de ~21 ms (1024 échantillons) au fil principal.

class PcmTap extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.channels = options.processorOptions.channels;
    this.size = 1024;
    this.buf = Array.from({ length: this.channels }, () => new Float32Array(this.size));
    this.fill = 0;
  }

  process(inputs) {
    const input = inputs[0];
    const frames = input[0]?.length ?? 128;
    for (let i = 0; i < frames; i++) {
      for (let c = 0; c < this.channels; c++) {
        // entrée absente (silence) ou mono étendu en stéréo
        const ch = input[c] ?? input[0];
        this.buf[c][this.fill] = ch ? ch[i] : 0;
      }
      if (++this.fill === this.size) {
        const data = new Float32Array(this.size * this.channels); // format « planaire » : canal par canal
        for (let c = 0; c < this.channels; c++) data.set(this.buf[c], c * this.size);
        this.port.postMessage({ frames: this.size, data }, [data.buffer]);
        this.fill = 0;
      }
    }
    return true;
  }
}

registerProcessor('pcm-tap', PcmTap);
