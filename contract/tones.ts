// The short tones, as notes in hertz. Two that fall mean "I didn't get that"; the others go with clicks.
export const TONES = {
  missed: [392, 262],
  start: [523, 784],
  stop: [523],
  submit: [523, 659, 784],
};
export type Tone = keyof typeof TONES;
export const toneFor = (kind = "missed") =>
  Object.hasOwn(TONES, kind) ? (kind as Tone) : undefined;
