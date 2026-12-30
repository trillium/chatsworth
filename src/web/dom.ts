// Finds and makes the elements of the page.

/** The element with this id. The page's own HTML holds every one that is asked for. */
export const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;

export const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = "",
  className = "",
): HTMLElementTagNameMap[K] =>
  Object.assign(document.createElement(tag), { textContent: text, className });
