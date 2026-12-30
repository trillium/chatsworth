// The code map's eyes in the browser. Runs before the page's own code. Nothing here leaves this device.
//   loaded    the browser's own list of what it fetched (Performance API)
//   ran       the counting call that the server adds to each function as it hands the file over
//   trouble   every catch reports its error; the browser reports one that nobody caught, and a file that did not load
import type { BrowserMap, BrowserTrouble, Ran } from "../../../contract/codemap.ts";

declare global {
  var browserMap: BrowserMap | undefined;
}

(() => {
  const fresh = new Map<number, { n: number; first: number; last: number }>();
  let order: number[] = [];
  const map: BrowserMap = {
    errors: [],
    loaded: new Map(),
    worklets: new Map(),
    // Hands over what ran since last time, in the order it first ran.
    take: () => {
      const ran = order.flatMap((id): Ran[] => {
        const c = fresh.get(id);
        return c ? [[id, c.n, c.first, c.last]] : [];
      });
      order = [];
      fresh.clear();
      return ran;
    },
  };
  globalThis.browserMap = map;
  globalThis.__cm = (id) => {
    const now = Date.now();
    const c = fresh.get(id);
    if (c) {
      c.n++;
      c.last = now;
    } else {
      fresh.set(id, { n: 1, first: now, last: now });
      order.push(id);
    }
  };
  const seen = new WeakMap<object, BrowserTrouble>();
  function origin(error?: Error) {
    // Safari writes name@address:line:column, Chrome writes (address:line:column)
    const m = String(error?.stack ?? "").match(
      new RegExp(`${location.origin}/([\\w./-]*):(\\d+):\\d+`),
    );
    return m ? { url: `/${m[1]}`, line: Number(m[2]) } : undefined;
  }
  function trouble(thrown: unknown, more: Partial<BrowserTrouble>) {
    const error = thrown as Error | undefined; // almost always; the rest is allowed for below
    const known = error && typeof error === "object" ? seen.get(error) : undefined;
    if (known) return Object.assign(known, more);
    const entry: BrowserTrouble = {
      at: Date.now(),
      kind: String(error?.name ?? "Error"),
      message: String(error?.message ?? error ?? "no details").slice(0, 300),
      origin: origin(error),
      ...more,
    };
    map.errors.push(entry);
    if (map.errors.length > 60) map.errors.shift();
    if (error && typeof error === "object") seen.set(error, entry);
  }
  globalThis.__cmCatch = (id, error) => trouble(error, { catch: id });
  globalThis.__cmCaught = (id, then) =>
    typeof then === "function"
      ? (error: unknown) => {
          trouble(error, { catch: id });
          return then(error);
        }
      : then;
  window.addEventListener(
    "error",
    (e) => {
      const { src, href } = (e.target ?? {}) as { src?: string; href?: string };
      const from = src || href;
      if (from)
        trouble(new Error("The browser could not load this file."), {
          origin: { url: new URL(from).pathname },
          crash: true,
        });
      else
        trouble(e.error ?? e.message, {
          crash: true,
          ...(e.filename ? { origin: { url: new URL(e.filename).pathname, line: e.lineno } } : {}),
        });
    },
    true,
  );
  window.addEventListener("unhandledrejection", (e) => trouble(e.reason, { crash: true }));

  const fetched = (list: PerformanceEntry[]) => {
    for (const e of list as PerformanceResourceTiming[]) {
      const u = new URL(e.name);
      if (u.origin === location.origin && !(e.responseStatus >= 400)) {
        map.loaded.set(u.pathname, performance.timeOrigin + e.responseEnd);
      }
    }
  };
  map.loaded.set(location.pathname, Date.now());
  fetched(performance.getEntriesByType("resource"));
  new PerformanceObserver((l) => fetched(l.getEntries())).observe({ type: "resource" });

  // A sound worklet runs on its own thread, out of reach. Each piece of sound it posts is proof that it ran.
  if (globalThis.AudioWorklet) {
    const add = AudioWorklet.prototype.addModule;
    let latest = "";
    AudioWorklet.prototype.addModule = function (url, ...rest) {
      latest = new URL(url, location.href).pathname;
      const mine = latest;
      return add.call(this, url, ...rest).then(
        (v) => {
          map.loaded.set(mine, Date.now());
          return v;
        },
        (e) => {
          trouble(e, { origin: { url: mine }, crash: true });
          throw e;
        },
      );
    };
    const Node = globalThis.AudioWorkletNode;
    globalThis.AudioWorkletNode = class AudioWorkletNode extends Node {
      constructor(...all: ConstructorParameters<typeof Node>) {
        super(...all);
        const url = latest;
        const seenPiece = () => {
          const w = map.worklets.get(url) ?? { n: 0, at: 0 };
          w.n++;
          w.at = Date.now();
          map.worklets.set(url, w);
        };
        this.port.addEventListener("message", seenPiece);
        this.addEventListener("processorerror", () =>
          trouble(new Error("The sound worklet stopped with an error."), {
            origin: { url },
            crash: true,
          }),
        );
      }
    };
  }
})();
