// The canvas in a headless browser: its slides, how you move over them, and a call held on it.
// bun e2e/canvas.ts [fits] [moves] [call] [said] [clicks] [bar] [map]
// It checks what the canvas was asked to be: one screen at a time, nothing that scrolls down, the controls at the
// bottom, a zoom out to everything, the steps as a graph of their own, and spoken words that move you.
import assert from "node:assert/strict";
import type { CDPSession, Page } from "playwright";
import { open, PHONE, run, shot, type Tests, WIDE } from "./browser.ts";
import { holdCall } from "./outside.ts";

const SMALL = { width: 375, height: 667 };
const SLIDES = [
  ["v-now", "v-steps", "v-earlier", "v-compare"],
  ["v-sounds", "v-missed", "v-voice", "v-mind"],
  ["side-files", "v-commands", "v-voices", "v-brain"],
  ["v-map"],
];

/** Waits until this slide fills the screen above the controls. */
const seen = (page: Page, id: string) =>
  page.waitForFunction((id) => {
    const [deck, slide] = ["deck", id].map((x) => document.getElementById(x));
    const [a, b] = [deck?.getBoundingClientRect(), slide?.getBoundingClientRect()];
    if (!a || !b) return false;
    const off = [b.top - a.top, b.height - a.height, (b.left + b.right - a.left - a.right) / 2];
    return off.every((x) => Math.abs(x) < 1);
  }, id);
const level = (page: Page, name: string) => page.waitForSelector(`body[data-level=${name}]`);

/** Waits until all slides are on the screen at once. */
const everything = (page: Page) =>
  page.waitForFunction(() => {
    const deck = document.getElementById("deck")?.getBoundingClientRect();
    const slides = [...document.querySelectorAll(".view")].map((v) => v.getBoundingClientRect());
    return (
      deck &&
      slides.every(
        (s) =>
          s.left >= deck.left &&
          s.right <= deck.right &&
          s.top >= deck.top &&
          s.bottom <= deck.bottom,
      )
    );
  });

type Spot = [x: number, y: number];
/** Fingers on the glass, from one place each to another. */
async function touch(client: CDPSession, from: Spot[], to: Spot[]) {
  const send = (type: "touchStart" | "touchMove" | "touchEnd", at: Spot[]) =>
    client.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: at.map(([x, y], id) => ({ x, y, id })),
    });
  await send("touchStart", from);
  for (let i = 1; i <= 6; i++)
    await send(
      "touchMove",
      from.map(([x, y], n) => [x + ((to[n][0] - x) * i) / 6, y + ((to[n][1] - y) * i) / 6]),
    );
  await send("touchEnd", []);
}
const MIDDLE: Spot = [195, 340];
const swipe = (client: CDPSession, x: number, y: number) =>
  touch(client, [MIDDLE], [[MIDDLE[0] + x, MIDDLE[1] + y]]);
const pinch = (client: CDPSession, from: number, to: number) => {
  const pair = (r: number): Spot[] => [
    [MIDDLE[0] - r, MIDDLE[1]],
    [MIDDLE[0] + r, MIDDLE[1]],
  ];
  return touch(client, pair(from), pair(to));
};

/** What a person could not see or reach of the controls. */
const cutBar = (page: Page) =>
  page.evaluate(() => {
    const wrong: string[] = [];
    const dock = document.getElementById("dock")?.getBoundingClientRect();
    for (const b of document.querySelectorAll<HTMLElement>("#dock button")) {
      if (!b.offsetParent) continue;
      if (b.scrollWidth > b.clientWidth + 1) wrong.push(`the button ${b.textContent} is cut`);
      const box = b.getBoundingClientRect();
      if (box.bottom > innerHeight || box.top < innerHeight * 0.75) wrong.push("a control is far");
      const off = Math.ceil(Math.max(-box.left, box.right - innerWidth));
      if (off > 0) wrong.push(`${b.ariaLabel ?? b.textContent} is off the side by ${off}`);
    }
    if (!dock || dock.bottom > innerHeight) wrong.push("the controls are off the screen");
    return wrong;
  });
/** What a person could not see on a slide: cut words, or a slide that would have to scroll down. */
const cutSlides = (page: Page) =>
  page.evaluate(() => {
    const wrong: string[] = [];
    if (document.documentElement.scrollHeight > innerHeight) wrong.push("the page scrolls");
    for (const view of document.querySelectorAll<HTMLElement>(".view")) {
      const inside = view.querySelector<HTMLElement>(".pages, .whole");
      if (!inside) continue;
      if (inside.scrollHeight > inside.clientHeight + 1) wrong.push(`${view.id} is too tall`);
      const [count, wide] = [inside.scrollWidth / view.clientWidth, view.clientWidth];
      if (inside.classList.contains("whole") && count > 1) wrong.push(`${view.id} is too wide`);
      const edge = inside.getBoundingClientRect();
      const scale = view.getBoundingClientRect().width / wide;
      for (const node of inside.querySelectorAll("p, li, h2, dd, td, button, select")) {
        const box = node.getBoundingClientRect();
        if (!box.width) continue;
        const end = ((box.right - edge.left) / scale) % wide;
        if (box.width / scale <= wide && end > 0 && end < (box.width / scale) * 0.9 - 20)
          wrong.push(`${view.id} cuts "${node.textContent?.slice(0, 30)}"`);
      }
      const line = view.querySelector<HTMLElement>(".headline");
      if (line?.clientHeight && line.scrollHeight > line.clientHeight + 2)
        wrong.push(`${view.id} cuts its headline`);
    }
    return wrong;
  });
const cutOff = async (page: Page) => [...(await cutSlides(page)), ...(await cutBar(page))];

const TESTS: Tests = {
  async fits({ url }) {
    for (const [name, size, colors] of [
      ["phone", PHONE, "light"],
      ["small", SMALL, "dark"],
      ["wide", WIDE, "light"],
    ] as const) {
      const { page, close } = await open(url, "question", size, colors);
      await page.waitForFunction(
        () => (document.querySelector("#commands")?.children.length ?? 0) > 9,
      );
      await page.waitForTimeout(300);
      assert.deepEqual(await cutOff(page), [], name);
      await page.screenshot({ path: shot(`canvas-${name}-first`) });
      await page.click("#zoom");
      await everything(page);
      await page.screenshot({ path: shot(`canvas-${name}-map`) });
      await page.click("#zoom");
      await page.click("button[data-tab=setup]");
      await seen(page, "v-commands");
      await page.screenshot({ path: shot(`canvas-${name}-setup`) });
      await close();
    }
  },
  // Asked for: the first row of the bar fits at every phone width from 375 up, whoever answers.
  async bar({ url }) {
    const { page, close } = await open(url, "question", SMALL);
    await page.click("#who");
    const names = await page.locator("#tray [data-for=brain] button").allInnerTexts();
    assert.ok(names.includes("Commands"), `the tray offers ${names}`);
    const wrong: string[] = [];
    for (const hosted of ["On", "Off"]) {
      await page.click(`#tray [data-for=hosted] button:text-is("${hosted}")`);
      // The mark for hosted on is its own element beside the name, and is gone when hosted models are off.
      await page.waitForFunction(
        (on) => !document.querySelector<HTMLElement>("#who .mark")?.hidden === on,
        hosted === "On",
      );
      let before = await page.innerText("#who > span:first-of-type");
      for (const name of names) {
        await page.click(`#tray [data-for=brain] button:text-is("${name}")`);
        // Claude is refused while hosted models are off, and the page keeps the pick before it.
        const refused = hosted === "Off" && name === "Claude";
        const shown = refused ? before : name;
        assert.equal(await page.innerText("#who > span:first-of-type"), shown);
        before = shown;
        for (const width of [375, 390, 393, 402, 412, 430, 440, 449, 450]) {
          await page.setViewportSize({ width, height: SMALL.height });
          for (const cut of await cutBar(page))
            wrong.push(`${name}, hosted ${hosted} at ${width}: ${cut}`);
        }
      }
    }
    assert.deepEqual(wrong, []);
    await close();
  },
  async moves({ url }) {
    const { page, close } = await open(url, "question", PHONE);
    const client = await page.context().newCDPSession(page);
    await seen(page, "v-now");
    await swipe(client, 0, -160);
    await seen(page, SLIDES[1][0]);
    await swipe(client, -20, 0); // too short to mean it
    await seen(page, SLIDES[1][0]);
    await page.click("button[data-tab=voice]");
    await seen(page, SLIDES[1][2]);
    await swipe(client, 160, 0);
    await seen(page, SLIDES[1][1]);
    await swipe(client, 0, 160);
    await seen(page, SLIDES[0][1]);
    await pinch(client, 150, 20);
    await everything(page);
    await page.locator("#v-commands").click({ force: true });
    await seen(page, "v-commands");
    assert.equal(await page.getAttribute("button[data-tab=setup]", "aria-pressed"), "true");
    // A long list goes on over more pages, and a swipe turns them.
    const count = () => page.innerText("#v-commands .count");
    const first = await count();
    assert.match(first, /^1 of \d+$/);
    await swipe(client, -160, 0);
    await seen(page, "v-commands");
    assert.equal(await count(), first.replace("1", "2"));
    await page.click("#back");
    assert.equal(await count(), first);
    // Close to one part, and back.
    await page.locator("#v-commands .headline").click();
    await level(page, "part");
    await page.click("#zoom");
    await seen(page, "v-commands");
    await page.keyboard.press("ArrowUp");
    await seen(page, SLIDES[1][1]);
    await close();
  },
  async call({ url }) {
    const { page, close } = await open(url, "question", PHONE);
    await page.click("#who");
    await page.click("#tray button:text-is('Echo')");
    await page.screenshot({ path: shot("canvas-tray") });
    await page.click("#tray-done");
    assert.equal(await page.innerText("#who > span:first-of-type"), "Echo");
    assert.equal(await page.isVisible("#who .mark"), true);
    await page.click("#go");
    await page.waitForFunction(() =>
      /cat/i.test(document.querySelector("#v-now .topic")?.textContent ?? ""),
    );
    await page.waitForFunction(() =>
      /I heard/.test(document.querySelector("#v-now .headline")?.textContent ?? ""),
    );
    assert.equal(await page.locator("#v-now .packet").first().isVisible(), false); // off until you ask for them
    await page.waitForFunction(() =>
      /from your last word/.test(document.querySelector(".turn .total")?.textContent ?? ""),
    );
    assert.deepEqual(await cutOff(page), []);
    await page.screenshot({ path: shot("canvas-reply") });
    // The steps, as a graph that fills the slide.
    await page.click("#on");
    await seen(page, "v-steps");
    await page.waitForSelector("#graph .node:has-text('You hear it at')");
    const graph = await page.innerText("#graph");
    assert.match(graph, /You spoke, [\d.]+ s/);
    assert.match(graph, /Thinking, [\d.]+ m?s/);
    const share = await page.evaluate(() => {
      const [a, b] = ["#graph g.root, #graph svg > g", "#deck"].map((x) =>
        document.querySelector(x)?.getBoundingClientRect(),
      );
      return a && b ? a.height / b.height : 0;
    });
    assert.ok(share > 0.7, `the graph takes up only ${share.toFixed(2)} of the slide`);
    await page.screenshot({ path: shot("canvas-steps") });
    await page.click("#graph .node:has-text('Thinking')");
    await level(page, "part");
    await page.waitForTimeout(500);
    await page.click("#graph .node:has-text('Thinking')");
    assert.match(await page.innerText("#sheet"), /Done by\s+Echo/);
    await page.click("#sheet-close");
    // The setting brings the row of steps back, and is still on after a reload.
    await page.click("button[data-tab=setup]");
    await page.click("#on"); // the commands take more than one page
    while ((await page.locator("#v-voices").evaluate((v: HTMLElement) => v.inert)) === true)
      await page.click("#on");
    await seen(page, "v-voices");
    await page.check("#steps-on");
    await page.screenshot({ path: shot("canvas-setting") });
    await page.click("#go");
    await page.reload();
    await page.click("button[data-tab=flow]");
    await seen(page, "v-now");
    assert.equal(await page.locator("#v-now .packet").first().isVisible(), true);
    assert.match(await page.innerText("#v-now .headline"), /I heard/);
    await page.waitForTimeout(300);
    assert.deepEqual(await cutOff(page), []);
    await page.screenshot({ path: shot("canvas-steps-on") });
    await close();
  },
  async said({ url }) {
    const call = await holdCall(url);
    const { page, close } = await open(url, "question", PHONE);
    await page.waitForFunction(() => /End call/.test(document.body.innerText));
    call.say("question");
    const { id } = await call.until("work");
    call.send({ type: "result", id, text: "Ash is one. Smoke too. Pebble is a third." });
    await page.waitForFunction(() =>
      /Ash/.test(document.querySelector("#v-now .headline")?.textContent ?? ""),
    );
    // "Go next" is still about the reply, and the headline goes with it.
    call.say("next");
    await page.waitForFunction(() =>
      /^Pebble/.test(document.querySelector("#v-now .headline")?.textContent ?? ""),
    );
    await page.screenshot({ path: shot("canvas-parts") });
    for (const [words, slide] of [
      ["slide", "v-steps"],
      ["sounds", "v-sounds"],
      ["steps", "v-steps"],
      ["back", "v-now"],
    ]) {
      call.say(words);
      await seen(page, slide);
    }
    call.say("out");
    await everything(page);
    call.say("in");
    await seen(page, "v-now");
    assert.match(await page.innerText("#v-now .headline"), /^Pebble/);
    await close();
  },
  // The live map has a slide of its own, which "show map" opens, and a tap goes inside a box.
  async map({ url }) {
    const call = await holdCall(url);
    const { page, close } = await open(url, "question", PHONE);
    await page.waitForFunction(() => /End call/.test(document.body.innerText));
    call.say("map");
    await seen(page, "v-map");
    await page.waitForSelector("#map .node .gauge", { state: "attached" });
    assert.deepEqual(await cutOff(page), []);
    const agent = page.locator('#map .node[id*="flowchart-agent-"]');
    assert.equal(await agent.locator(".near").isVisible(), false);
    await agent.click();
    await level(page, "part");
    await page.waitForTimeout(500);
    assert.equal(await agent.locator(".near .title").isVisible(), true);
    await page.screenshot({ path: shot("canvas-map-close") });
    await agent.click();
    await seen(page, "v-map");
    await close();
  },
  async clicks({ url }) {
    const { page, close } = await open(url, "question", PHONE);
    await page.click("#who");
    await page.click("#tray button:text-is('Echo')");
    await page.click("#tray button:text-is('With clicks')");
    await page.click("#tray-done");
    await page.click("#go");
    await page.click("#c-start");
    await page.waitForFunction(() => /cat/i.test(document.querySelector("textarea")?.value ?? ""));
    await page.click("#c-stop");
    await page.waitForSelector("#clicks[data-state=review]");
    await page.waitForTimeout(300);
    assert.deepEqual(await cutOff(page), []);
    await page.screenshot({ path: shot("canvas-draft") });
    await page.waitForFunction(
      () => !/Writing down/.test(document.querySelector("#c-hint")?.textContent ?? ""),
    );
    await page.fill("#c-draft", "What makes the sky look blue at noon?");
    await page.click("#c-submit");
    await page.waitForFunction(() =>
      /sky look blue/.test(document.querySelector("#v-now .headline")?.textContent ?? ""),
    );
    await close();
  },
};

await run(TESTS, () => ({ frontend: "canvas" }));
