// Your picks, kept by the server and so the same on every page. A change made here reaches the other open pages.
import type { Picks, PicksMessage } from "../../contract/messages.ts";
import { address } from "./joined.ts";

const RETRY = 3000; // ms

/** `show` puts the picks on the page, each time the server tells them. */
export function sharedPicks(show: () => void) {
  let now: Picks | undefined;
  let line: WebSocket | undefined;
  let tellKnown = () => {};
  /** Done once the server has told the picks, or has been silent for a while. */
  const known = new Promise<void>((done) => {
    tellKnown = done;
    setTimeout(done, RETRY);
  });
  function connect() {
    const mine = new WebSocket(address("picks"));
    line = mine;
    mine.onmessage = (event) => {
      now = (JSON.parse(event.data) as PicksMessage).picks;
      show();
      tellKnown();
    };
    mine.onclose = () => setTimeout(connect, RETRY);
  }
  connect();
  function pick(change: Partial<Picks>) {
    if (now) now = { ...now, ...change, models: { ...now.models, ...change.models } };
    if (line?.readyState === 1) line.send(JSON.stringify({ t: "picks", picks: change }));
  }
  return { pick, known, now: () => now };
}
