// Lets the installed app open when the server is out of reach, only to say so. Nothing else is kept for later.
type Waits = Event & { waitUntil(done: Promise<unknown>): void };
type Asked = Event & { request: Request; respondWith(answer: Promise<Response>): void };
type Worker = {
  addEventListener(name: "install" | "activate", then: (event: Waits) => void): void;
  addEventListener(name: "fetch", then: (event: Asked) => void): void;
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void> };
};
const worker = globalThis as unknown as Worker;
const PAGE = "/unreachable.html";
const KEPT = "chatsworth-1";
const PATIENCE = 6000; // a computer that is off doesn't answer at all

worker.addEventListener("install", (event) => {
  const keep = async () => (await caches.open(KEPT)).add(new Request(PAGE, { cache: "reload" }));
  event.waitUntil(keep().then(() => worker.skipWaiting()));
});
worker.addEventListener("activate", (event) => event.waitUntil(worker.clients.claim()));
worker.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  const open = fetch(event.request, { signal: AbortSignal.timeout(PATIENCE) });
  event.respondWith(open.catch(async () => (await caches.match(PAGE)) ?? Response.error()));
});

export {};
