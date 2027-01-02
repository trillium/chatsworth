// The page in a headless browser, whose microphone plays the test speech. Pictures go to e2e/shots.
// bun e2e/page.ts [flow] [strict] [notes] [buttons] [sounds] [joined] [back] [refusal] [map] [samples] [live]
import assert from "node:assert/strict";
import { standInOllama } from "../backend/bun/test/stand-ins/ollama.ts";
import { open, PHONE, run, shot, type Tests, WIDE } from "./browser.ts";
import { holdCall, pick } from "./outside.ts";

const TESTS: Tests = {
  async flow({ url }) {
    for (const [name, viewport, colors] of [
      ["phone", PHONE, "light"],
      ["wide", WIDE, "dark"],
    ] as const) {
      const { page, close } = await open(url, "question", viewport, colors);
      await page.selectOption("#brain", "echo");
      await page.click("#go");
      await page.waitForSelector(".packet.played");
      assert.match(await page.innerText("#side-flow .said"), /cat/i);
      await page.waitForFunction(() => /first sound back/.test(document.body.innerText));
      assert.match(await page.inputValue("#c-draft"), /cat/i);
      await page.screenshot({ path: shot(`${name}-flow`) });
      await page.click(".packet.brain");
      assert.match(await page.innerText("#sheet"), /Done by\s+Echo/);
      await page.screenshot({ path: shot(`${name}-sheet`) });
      await page.click("#sheet-close");
      assert.match(await page.innerText("#l-cpu"), /\d+%/);
      await page.click("button[data-tab=voice]");
      assert.match(await page.innerText("#log"), /I heard:/);
      await page.screenshot({ path: shot(`${name}-voice`) });
      await page.click("button[data-tab=setup]");
      assert.match(await page.innerText("#commands"), /go next/);
      await page.screenshot({ path: shot(`${name}-setup`), fullPage: true });
      await page.click("#to-strict");
      await page.waitForSelector("#to-strict[aria-pressed=true]");
      assert.equal(await page.inputValue("#brain"), "strict");
      await page.click("#to-brain");
      await page.waitForSelector("#to-brain[aria-pressed=true]");
      assert.equal(await page.inputValue("#brain"), "echo");
      await page.click("#go");
      assert.equal(await page.textContent("#status"), "Not in a call.");
      await close();
    }
  },
  async strict({ url }) {
    const { page, close } = await open(url, "question", PHONE);
    await page.evaluate(() => {
      const make = AudioContext.prototype.createOscillator;
      globalThis.tones = 0;
      AudioContext.prototype.createOscillator = function () {
        globalThis.tones++;
        return make.call(this);
      };
    });
    await page.selectOption("#brain", "strict");
    await page.click("#go");
    await page.click(".packet.missed");
    assert.match(await page.innerText("#sheet"), /Sent to a model\s+No/);
    assert.equal(await page.evaluate(() => globalThis.tones), 5); // three as the call began, two for "no"
    assert.equal(await page.locator(".packet.sent").count(), 0);
    await page.screenshot({ path: shot("phone-strict") });
    await page.click("#sheet-close");
    await page.click("#go"); // the end of a call saves what was still waiting
    await page.waitForTimeout(500);
    await page.click("button[data-tab=sounds]");
    await page.click("#s-misses summary");
    assert.match(await page.innerText("#s-misses"), /cat.*No command matched/is);
    const clip = page.waitForResponse(/misses.*wav/);
    await page.click("#s-misses button");
    assert.equal((await clip).status(), 200);
    await page.screenshot({ path: shot("phone-misses"), fullPage: true });
    await close();
  },
  async notes({ url }) {
    const { page, close } = await open(url, "suggestion", PHONE);
    await page.selectOption("#brain", "strict");
    await page.click("#go");
    await page.waitForSelector(".packet.noted");
    await page.click("button[data-tab=setup]");
    await page.click("#notes summary");
    assert.match(await page.innerText("#notes details"), /suggestion: .*buttons/i);
    await page.screenshot({ path: shot("phone-notes") });
    await close();
  },
  async buttons({ url }) {
    const { page, close } = await open(url, "question", PHONE);
    await page.selectOption("#brain", "echo");
    await page.selectOption("#listen", "clicks");
    await page.click("#go");
    await page.click("#c-start");
    await page.waitForSelector("#clicks[data-state=dictating]");
    await page.waitForFunction(() => /cat/i.test(document.querySelector("textarea")?.value ?? ""));
    await page.click("#c-stop");
    await page.waitForSelector("#clicks[data-state=review]");
    assert.equal(await page.locator(".packet.sent").count(), 0);
    await page.waitForFunction(() => !/Writing down/.test(document.body.innerText));
    await page.screenshot({ path: shot("phone-draft") });
    await page.fill("#c-draft", "What makes the sky look blue at noon?");
    await page.click("#c-submit");
    await page.waitForSelector(".packet.played");
    assert.match(await page.innerText("#side-flow .turn .said"), /sky look blue/);
    assert.equal(await page.inputValue("#c-draft"), "");
    await close();
  },
  async sounds({ url }) {
    const { page, close } = await open(url, "question", PHONE, "dark");
    await page.selectOption("#brain", "echo");
    await page.selectOption("#listen", "clicks");
    await page.click("#go");
    await page.waitForFunction(() => /Almost: Cluck/.test(document.body.innerText));
    await page.waitForSelector("#clicks[data-state=dictating]");
    await page.waitForSelector("#clicks[data-state=review]");
    await page.screenshot({ path: shot("phone-sounds") });
    await page.waitForSelector(".packet.played");
    assert.match(await page.innerText("#side-flow .turn .said"), /cat/i);
    await page.click("button[data-tab=sounds]");
    assert.match(await page.innerText("#s-rows"), /Cluck heard 2, almost 1/);
    assert.match(await page.innerText("#s-trail"), /Tongue click, submitted the draft/);
    await page.screenshot({ path: shot("phone-sounds-tab") });
    await close();
  },
  async joined({ url }) {
    const call = await holdCall(url);
    call.say("question");
    const { id } = await call.until("work");
    call.send({ type: "result", id, text: "Ash is one. Smoke too. Pebble is a third." });
    await call.until("said");
    // It opens partway, and shows what already happened.
    const { page, close } = await open(url, "question", PHONE);
    await page.addInitScript(() => {
      // As if this browser had just been cut off from a call of its own, which must not start again now.
      localStorage.setItem("chatsworth:in-call", String(Date.now()));
      globalThis.tones = 0;
      const make = AudioContext.prototype.createBufferSource;
      AudioContext.prototype.createBufferSource = function () {
        globalThis.tones++;
        return make.call(this);
      };
      navigator.mediaDevices.getUserMedia = () => {
        globalThis.tones++;
        return Promise.reject(new Error("a joined page needs no microphone"));
      };
    });
    await page.reload();
    await page.waitForFunction(() => /End call/.test(document.body.innerText));
    await page.waitForSelector(".packet.played");
    assert.match(await page.innerText("#side-flow .turn .said"), /cat/i);
    assert.equal(await page.inputValue("#brain"), "mate");
    assert.equal(await page.innerText("#to-brain"), "First mate");
    await page.screenshot({ path: shot("phone-joined") });
    // Its buttons act on the call.
    await page.click(".parts li:nth-child(2) button");
    await call.until("said", /Pebble/);
    await page.click("#to-strict");
    await page.waitForSelector("#to-strict[aria-pressed=true]");
    call.say("question");
    await page.waitForSelector(".packet.missed");
    await page.click("#to-brain");
    await page.waitForSelector("#to-brain[aria-pressed=true]");
    assert.equal(await page.inputValue("#brain"), "mate");
    // Spoken words open a tab, as the canvas's ability file asks of both pages.
    call.say("sounds");
    await page.waitForSelector("body[data-tab=sounds]");
    await page.click("button[data-tab=setup]");
    await page.screenshot({ path: shot("phone-joined-setup") });
    assert.equal(await page.evaluate(() => globalThis.tones), 0);
    // Closing the page ends nothing, and End call does.
    await close();
    await call.pause(1);
    assert.ok(!call.told.some((m) => m.type === "end"));
    const again = await open(url, "question", PHONE);
    await again.page.waitForFunction(() => /End call/.test(document.body.innerText));
    await again.page.click("#go");
    await call.until("end");
    await again.page.waitForFunction(() => /Start call/.test(document.body.innerText));
    assert.equal(await again.page.inputValue("#brain"), "claude");
    await again.close();
  },
  async shared({ url }) {
    const one = await open(url, "question", PHONE);
    const two = await open(url, "question", WIDE, "dark");
    const shows = (page: typeof one.page, id: string, value: string) =>
      page.waitForFunction(
        ([id, value]) => document.querySelector<HTMLSelectElement>(`#${id}`)?.value === value,
        [id, value],
      );
    await one.page.selectOption("#brain", "claude");
    await one.page.selectOption("#model", "haiku");
    await one.page.click("button[data-tab=setup]");
    await one.page.selectOption("#voice-talk", "M2");
    await shows(two.page, "model", "haiku");
    await shows(two.page, "voice-talk", "M2");
    await two.page.selectOption("#brain", "mate");
    await shows(one.page, "brain", "mate");
    await two.page.selectOption("#brain", "claude");
    await shows(one.page, "model", "haiku");
    await one.page.reload();
    await shows(one.page, "model", "haiku");
    await one.close();
    await two.close();
  },
  async back({ url, stop }) {
    const { page, close } = await open(url, "question", PHONE, "dark");
    await page.addInitScript(() => {
      const animate = Element.prototype.animate;
      globalThis.tones = 0; // flashes, in this test
      Element.prototype.animate = function (...how) {
        globalThis.tones++;
        return animate.apply(this, how);
      };
    });
    await page.reload();
    await page.click("button[data-tab=setup]");
    await page.click("#effects-add");
    await page.selectOption("#effects select[aria-label=When]", "heard");
    await page.screenshot({ path: shot("phone-effects"), fullPage: true });
    await page.click("button[data-tab=voice]");
    await page.selectOption("#brain", "echo");
    await page.click("#go");
    await page.waitForFunction(() => /I heard/.test(document.body.innerText));
    assert.equal(await page.evaluate(() => globalThis.tones), 1);
    const again = () => page.waitForFunction(() => /Listening/.test(document.body.innerText));
    // Reloaded in a call: the same tab, what was said, and the call goes on with the same chat.
    await page.reload();
    await again();
    assert.equal(await page.textContent("#go"), "Stop call");
    assert.match(await page.innerText("#log"), /Turn 1.*I heard/s);
    await page.waitForFunction(() =>
      /Turn 2/.test(document.querySelector("#log")?.textContent ?? ""),
    );
    // Ended: it comes back as it was, and starts nothing.
    await page.click("#go");
    await page.reload();
    await page.waitForTimeout(1500);
    assert.equal(await page.textContent("#go"), "Start call");
    assert.match(await page.innerText("#log"), /Turn 2.*Turn 1/s);
    await page.click("button[data-tab=flow]");
    assert.equal(await page.locator("#flow .turn").count(), 2);
    await page.screenshot({ path: shot("phone-back") });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await close();
    // With the server gone, the app still opens, to say so.
    const gone = await open(url, "question", PHONE, "dark");
    await gone.page.evaluate(() => navigator.serviceWorker.ready);
    stop();
    await gone.page.waitForTimeout(500);
    await gone.page.reload();
    assert.equal((await gone.page.innerText("body")).trim(), "Server unreachable");
    await gone.page.screenshot({ path: shot("phone-unreachable") });
    await gone.page.context().browser()?.close();
  },
  // With hosted models off, asking for Claude changes nothing: the list, the server's picks and the switch stay.
  async refusal({ url }) {
    const { page, close } = await open(url, "question", PHONE);
    await page.waitForFunction(
      () => document.querySelector<HTMLSelectElement>("#hosted")?.value === "off",
    );
    assert.equal(await page.innerText("#to-brain"), "Local model", "Claude is not on the switch");
    // With nothing picked, a refused press stores nothing, so a call an app holds still asks its first mate.
    await page.selectOption("#brain", "claude");
    assert.equal(await page.inputValue("#brain"), "local");
    assert.equal((await pick(url, {})).brain, undefined);
    await page.selectOption("#brain", "echo");
    await page.selectOption("#brain", "claude");
    assert.equal(await page.inputValue("#brain"), "echo");
    assert.equal(await page.isVisible("#hosted-refused"), true);
    await page.screenshot({ path: shot("phone-refusal") });
    assert.equal((await pick(url, {})).brain, "echo");
    // In a call on commands only, the refused press puts the list back to what the call is on.
    await page.click("#go");
    await page.waitForSelector(".packet.played");
    await page.click("#to-strict");
    await page.waitForSelector("#to-strict[aria-pressed=true]");
    await page.selectOption("#brain", "claude");
    assert.equal(await page.inputValue("#brain"), "strict");
    await page.click("#go");
    await page.selectOption("#hosted", "on");
    await page.waitForSelector("#hosted-refused", { state: "hidden" });
    await page.selectOption("#brain", "claude");
    assert.equal(await page.inputValue("#brain"), "claude");
    assert.equal((await pick(url, {})).brain, "claude");
    await close();
  },
  async samples({ url }) {
    const { page, close } = await open(url, "room", PHONE);
    await page.selectOption("#brain", "echo");
    await page.click("button[data-tab=sounds]");
    await page.click("#sm-start");
    await page.waitForSelector("#sampling[data-phase=record]");
    assert.match(await page.innerText("#sampling"), /Now: background noise.*next 3 seconds/is);
    const panel = await page.locator("#sampling").boundingBox();
    assert.ok(panel && panel.y >= 0 && panel.y + panel.height <= PHONE.height, "it is out of view");
    await page.screenshot({ path: shot("phone-sampling") });
    await page.waitForSelector("#sampling-state:has-text('Now: lip pop')", { timeout: 70_000 });
    await page.waitForSelector("#sm-list article:has-text('Lip pop')");
    await page.click("#sampling-stop");
    await page.waitForSelector("#sampling", { state: "hidden" });
    await page.click("#go");
    const round = page.locator("#sm-list article", { hasText: "Lip pop" }).first();
    assert.match(await round.innerText(), /Came through well.*none missing.*Goes into training/is);
    const clip = page.waitForResponse(/samples.*wav/);
    await round.getByText("Play").click();
    assert.equal((await clip).status(), 200);
    assert.match(
      await page.innerText("#sm-needs"),
      /Lip pop\s+\d+ heard, \d+ of 42 s, about \d+ more/,
    );
    await page.locator("#sm-start").scrollIntoViewIfNeeded();
    await page.screenshot({ path: shot("phone-samples"), fullPage: true });
    await round.getByText("Drop").click();
    await round.getByText("Left out of training.").waitFor();
    assert.match(await page.innerText("#sm-needs"), /Lip pop\s+0 heard, 0 of 42 s/);
    await close();
  },
  // The live map during a call: the way of your words, the brain that is connected and how full it is, and the zoom.
  async live({ url }) {
    const { page, close } = await open(url, "question", PHONE);
    await page.selectOption("#brain", "claude");
    await page.selectOption("#model", "haiku");
    await page.click("button[data-tab=map]");
    await page.waitForSelector("#map .node .gauge", { state: "attached" });
    const box = (id: string) => page.locator(`#map .node[id*="flowchart-${id}-"]`);
    const at = async (id: string) => {
      const found = await box(id).locator(".frame").boundingBox();
      assert.ok(found, `no box for ${id}`);
      return found;
    };
    const agent = await at("agent");
    const rungs = await Promise.all(["top", "sonnet", "haiku", "local"].map(at));
    for (const [i, rung] of rungs.entries()) {
      assert.ok(rung.x > agent.x + agent.width, "the brains are right of the agent");
      assert.ok(Math.abs(rung.width - rungs[0].width) < 1, "the brains are the same size");
      if (i) assert.ok(rung.y > rungs[i - 1].y + rung.height, "the brains are a ladder");
    }
    const line = '#map path[id$="L_agent_haiku_0"]';
    assert.equal(await page.locator(`${line}.on`).count(), 0);
    await page.click("#go");
    await page.waitForSelector("#map .dot:not([hidden])", { state: "attached" });
    await page.waitForSelector(`${line}.front`, { state: "attached" });
    await page.waitForFunction(() => /under 1% of 200k/.test(document.body.innerHTML));
    await page.waitForFunction(() =>
      /Plays/.test(document.querySelector("#map")?.textContent ?? ""),
    );
    assert.match((await box("matcher").textContent()) ?? "", /it passes through/);
    assert.match((await box("agent").textContent()) ?? "", /cat/i);
    await page.locator("#map").scrollIntoViewIfNeeded();
    await page.screenshot({ path: shot("phone-live-map") });
    await box("haiku").click();
    await page.waitForSelector("#map[data-close]");
    await page.waitForTimeout(400);
    assert.ok((await at("haiku")).width > 0.8 * PHONE.width, "the box fills the width");
    assert.equal(await box("haiku").locator(".trail").first().isVisible(), true);
    await page.screenshot({ path: shot("phone-live-map-close") });
    await page.click("#map-fit");
    await page.waitForSelector("#map[data-fitted]:not([data-close])");
    await page.click("#go");
    await page.waitForSelector(`${line}:not(.on)`, { state: "attached" });
    await close();
  },
  async map({ url }) {
    const { page, close } = await open(url, "question", PHONE, "dark");
    const row = (file: string) =>
      page.locator(`.f-row:not(.f-folder):has(.f-name:text-is("${file}"))`);
    const used = (file: string) =>
      page.waitForSelector(
        `.f-row:not(.f-folder):not(.s-none):not(.s-loaded):has(.f-name:text-is("${file}"))`,
      );
    await page.click("button[data-tab=files]");
    await page.waitForSelector("#f-tree .f-row");
    await page.selectOption("#brain", "echo");
    await page.click("#go");
    await page.waitForSelector(".packet.played", { state: "attached" });
    for (const file of ["call.ts", "brain.ts", "words.ts", "app.ts", "flow.ts", "mic.ts"])
      await used(file);
    assert.match(await page.innerText("#f-trail"), /(app|call|flow|load)\.ts/);
    assert.match(await page.innerText("#f-programs"), /Speech program/);
    assert.doesNotMatch(await row("notes.ts").innerText(), /ago/);
    await page.screenshot({ path: shot("phone-files"), fullPage: true });
    await row("call.ts").click();
    assert.match(await page.innerText("#file-sheet"), /Functions that ran\s+\d+ of \d+/);
    assert.match(await page.innerText("#file-sheet"), /heardFinal/);
    await page.screenshot({ path: shot("phone-file") });
    await page.click("#file-close");
    await page.click("#go");
    await close();
  },
};

const ollama = standInOllama();
await run(TESTS, (name) => ({
  map: name === "map",
  models: name === "live" ? { ollama: ollama.url } : undefined,
  detector: name === "sounds",
  hosted: name !== "refusal",
}));
