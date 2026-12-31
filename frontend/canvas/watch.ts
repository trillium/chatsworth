// Finds what the page holds, and tells when it changes.

export const at = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
export const all = <T extends Element = HTMLElement>(
  what: string,
  inside: ParentNode = document,
) => [...inside.querySelectorAll<T>(what)];
export const textOf = (what: string, inside: ParentNode = document) =>
  inside.querySelector(what)?.textContent?.trim() ?? "";

/** Runs `then` once now, and once after each burst of changes in these elements. `only` names the attributes that count. */
export function follow(ids: string[], then: () => void, only?: string[]) {
  let waiting = false;
  const soon = () => {
    if (waiting) return;
    waiting = true;
    queueMicrotask(() => {
      waiting = false;
      then();
      eyes.takeRecords(); // what it changed itself is no news
    });
  };
  const eyes = new MutationObserver(soon);
  const what: MutationObserverInit = { childList: true, subtree: true, characterData: true };
  if (only) what.attributeFilter = only;
  else what.attributes = true;
  for (const id of ids) eyes.observe(at(id), what);
  soon();
}

/** Writes only what changed, so that whoever follows this element is not woken for nothing. */
export function write(node: Element | null, text: string) {
  if (node && node.textContent !== text) node.textContent = text;
}
