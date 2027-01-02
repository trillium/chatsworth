// What already happened in a call, for a page that joins it partway.
import type { ToPage } from "../../contract/messages.ts";

const MOST = 4000;

/** Of these only the newest counts, for each thing said. */
function newest(m: ToPage) {
  if (m.t === "state" || m.t === "parts") return `${m.t} ${m.u}`;
  return ["load", "clicks", "brain", "connected", "sampling"].includes(m.t) ? m.t : undefined;
}

export function makePast() {
  let past: { m: ToPage; key?: string; at: number }[] = [];
  return {
    add(m: ToPage) {
      const key = newest(m);
      if (key) past = past.filter((p) => p.key !== key);
      // A whole reply says what its pieces did.
      if (m.t === "reply") past = past.filter((p) => p.m.t !== "delta" || p.m.n !== m.n);
      past.push({ m, key, at: Date.now() });
      if (past.length > MOST) past.shift();
    },
    /** `ago` is how many milliseconds ago each one was. */
    all: () => past.map(({ m, at }) => ({ ...m, ago: Date.now() - at })),
  };
}
