// The "thinking" step. None of the brains can read files or do anything: words go in, words come out.

export const BRAINS = {
  echo: { name: "Echo (no model)", models: [] },
};

export function makeBrain() {
  return { label: "Echo", context: [], reply: async (text) => `I heard: ${text}`, close() {} };
}
