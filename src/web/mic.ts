// Turns the mic into 16 kHz 16-bit mono, in pieces of a tenth of a second.
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

class Mic extends AudioWorkletProcessor {
  private ratio = sampleRate / 16000;
  private due = 0;
  private sum = 0;
  private count = 0;
  private out = new Int16Array(1600);
  private at = 0;

  process(inputs: Float32Array[][]) {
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
