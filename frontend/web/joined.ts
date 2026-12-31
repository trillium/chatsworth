// A call that another app holds. The page joins it by itself, is told what already happened, and shows the rest live.
// Its buttons act on that call. The microphone and the voice stay with the app, and closing the page ends nothing.
import type { ToPage, ToServer, ToWatcher } from "../../contract/messages.ts";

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

  const send = (m: ToServer) => {
    if (seat?.readyState === 1) seat.send(JSON.stringify(m));
  };
  function leave() {
    if (!joined) return;
    joined = false; // first, so that the page shows your picks again and not the call's
    page.leave();
  }
  function seen(m: ToWatcher) {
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

  return { sit, stand, send, known, on: () => joined };
}
