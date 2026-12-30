// Turns the mic into 16 kHz 16-bit mono, in pieces of a tenth of a second.
class Mic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.due = 0;
    this.sum = 0;
    this.count = 0;
    this.out = new Int16Array(1600);
    this.at = 0;
  }
  process(inputs) {
    for (const sample of inputs[0][0] ?? []) {
      this.sum += sample;
      this.count++;
      this.due++;
      if (this.due < this.ratio) continue;
      this.due -= this.ratio;
      this.out[this.at++] = Math.max(-32768, Math.min(32767, (this.sum / this.count) * 32767));
      this.sum = 0;
      this.count = 0;
      if (this.at === 1600) {
        this.port.postMessage(this.out.slice().buffer);
        this.at = 0;
      }
    }
    return true;
  }
}
registerProcessor("mic", Mic);
