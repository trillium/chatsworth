// Chats left open when a page went away without ending its call: locked, reloaded or cut off. The same page can take
// its chat up again for a while, so the brain still knows what was said.
const WAIT_MS = 15 * 60_000;

export function makeParking<Chat extends { close: () => void }>(wait = WAIT_MS) {
  const left = new Map<string, { chat: Chat; timer: NodeJS.Timeout }>();
  return {
    leave(id: string, chat: Chat) {
      this.take(id)?.close();
      const timer = setTimeout(() => this.take(id)?.close(), wait);
      timer.unref();
      left.set(id, { chat, timer });
    },
    take(id: string): Chat | undefined {
      const found = left.get(id);
      clearTimeout(found?.timer);
      left.delete(id);
      return found?.chat;
    },
    /** Closes what is left, so that no brain outlives the server. */
    empty() {
      for (const id of [...left.keys()]) this.take(id)?.close();
    },
  };
}
