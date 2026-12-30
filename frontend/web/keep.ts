// What this browser remembers, so the page comes back the way it was left. Nothing of it is sent anywhere.
const NAME = "chatsworth:";

export function recall<T>(name: string, otherwise: T): T {
  try {
    return JSON.parse(localStorage.getItem(NAME + name) ?? "null") ?? otherwise;
  } catch {
    return otherwise; // a private window, or something else wrote it
  }
}
/** Without a value, it is forgotten. */
export function remember(name: string, value?: unknown) {
  try {
    if (value === undefined) localStorage.removeItem(NAME + name);
    else localStorage.setItem(NAME + name, JSON.stringify(value));
  } catch {
    /* a private window, or it is full */
  }
}
export function forgetAll() {
  views.length = 0;
  try {
    localStorage.clear();
  } catch {
    /* nothing was kept */
  }
}

// What is shown is saved as the page goes out of sight, which is the last moment a phone promises.
const views: [name: string, give: () => unknown][] = [];
export const keepView = (name: string, give: () => unknown) => {
  views.push([name, give]);
};
const saveViews = () => {
  for (const [name, give] of views) remember(name, give());
};
addEventListener("pagehide", saveViews);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) saveViews();
});
