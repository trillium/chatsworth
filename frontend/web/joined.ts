// A call that another app holds. The page joins it by itself, is told what already happened, and shows the rest live.
// Its buttons act on that call. The microphone and the voice stay with the app, and closing the page ends nothing.
import type { OutsideSettings, ToPage, ToServer, ToWatcher } from "../../contract/messages.ts";
import { $ } from "./dom.ts";

type Page = {
  /** Whether the page is in a call of its own, which comes first. */
  busy(): boolean;
  join(): void;
  leave(): void;
  receive(m: ToPage & { ago?: number }): void;
  level(level: number): void;
};

const RETRY = 3000; // ms
export const address = (path: string) =>
  `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/${path}`;

export function joinCalls(page: Page) {
  let seat: WebSocket | undefined;
  let joined = false;
  let tellKnown = () => {};
  /** Done once the server has said whether there is a call to join, or has been silent for a while. */
  const known = new Promise<void>((done) => {
    tellKnown = done;
    setTimeout(done, RETRY);
  });

  const send = (m: ToServer | { t: "settings"; settings: OutsideSettings }) => {
    if (seat?.readyState === 1) seat.send(JSON.stringify(m));
  };
  function leave() {
    if (joined) page.leave();
    joined = false;
  }
  function seen(m: ToWatcher) {
    if (m.t === "settings") return showSettings(m.settings);
    if (m.t === "joined") {
      leave();
      joined = m.on;
      if (joined) page.join();
      tellKnown();
      return;
    }
    if (!joined) return;
    if (m.t === "level") return page.level(m.level);
    page.receive(m);
    if (m.t === "ended") leave();
  }
  /** Waits for a call to join, unless the page is in one of its own. */
  function sit() {
    if (seat || page.busy()) return;
    const mine = new WebSocket(address("watch"));
    seat = mine;
    mine.onmessage = (event) => {
      if (seat === mine) seen(JSON.parse(event.data));
    };
    mine.onclose = () => {
      if (seat !== mine) return;
      leave();
      seat = undefined;
      setTimeout(sit, RETRY);
    };
  }
  /** Stops waiting: the page starts a call of its own. */
  function stand() {
    const old = seat;
    seat = undefined;
    old?.close();
  }

  // How such calls begin. The server keeps it, so it is the same on every device.
  const pick = (id: string) => $<HTMLSelectElement>(`o-${id}`);
  function showSettings({ brain, listen, boost, voices }: OutsideSettings) {
    pick("brain").value = brain;
    pick("listen").value = listen;
    pick("boost").value = String(boost);
    pick("talk").value = voices.talk;
    pick("rule").value = voices.rule;
  }
  for (const id of ["brain", "listen", "boost", "talk", "rule"])
    pick(id).onchange = () =>
      send({
        t: "settings",
        settings: {
          brain: pick("brain").value as OutsideSettings["brain"],
          listen: pick("listen").value as OutsideSettings["listen"],
          boost: Number(pick("boost").value),
          voices: { talk: pick("talk").value, rule: pick("rule").value },
        },
      });

  return { sit, stand, send, known, on: () => joined };
}
