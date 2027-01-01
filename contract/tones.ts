// The short tones, as notes in hertz. Two that fall mean "I didn't get that". Three that rise mean the call is on, and
// three that fall that it has ended. One high note means your words were taken. Two of the same note mean there is more
// to hear. Four notes mean that hosted models are on: they play when the switch goes on, and when a call on
// Claude or the base level begins. The others go with clicks.
export const TONES = {
  missed: [588, 393],
  start: [785, 1176],
  stop: [785],
  submit: [785, 989, 1176],
  begin: [660, 881, 1320],
  end: [1320, 881, 660],
  passed: [1482],
  more: [1047, 1047],
  hosted: [660, 881, 660, 881], // only pitches that the other tones use
};
/** How loud the pitch and its overtones are. This mix and these pitches are not taken for a sound from your mouth,
 * so a tone that the microphone hears moves nothing. Try the click detector on any change to them. */
export const PARTIALS = [1, 0.5, 0.33];
export type Tone = keyof typeof TONES;
export const toneFor = (kind = "missed") =>
  Object.hasOwn(TONES, kind) ? (kind as Tone) : undefined;
