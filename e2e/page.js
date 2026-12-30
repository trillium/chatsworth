// The page in a headless browser, whose microphone plays the test speech. Pictures go to e2e/shots.
// node e2e/page.js [flow] [strict] [notes] [map]
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { makeAudio, wavOf } from "./audio.js";
import { startServer } from "./server.js";

const shot = (name) => fileURLToPath(new URL(`./shots/${name}.png`, import.meta.url));
const PHONE = { width: 390, height: 844 };
const WIDE = { width: 1200, height: 900 };

async function open(url, mic, viewport, colorScheme = "light") {
  const browser = await chromium.launch({
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${wavOf(`mic-${mic}`)}%noloop`,
      "--autoplay-policy=no-user-gesture-required",
    ],
  });
  const page = await browser.newPage({ viewport, colorScheme });
  page.setDefaultTimeout(40000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  await page.goto(url);
  const close = async () => {
    assert.deepEqual(errors, []);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.equal(wide, 0, "the page is wider than the screen");
    await browser.close();
  };
  return { page, close };
}

const TESTS = {
  async flow({ url }) {
    for (const [name, viewport, colors] of [
      ["phone", PHONE, "light"],
      ["wide", WIDE, "dark"],
    ]) {
      const { page, close } = await open(url, "question", viewport, colors);
      await page.selectOption("#brain", "echo");
      await page.click("#go");
      await page.waitForSelector(".packet.played");
      assert.match(await page.innerText("#side-flow .said"), /cat/i);
      await page.waitForFunction(() => /first sound back/.test(document.body.innerText));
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
      await page.click("#go");
      assert.equal(await page.textContent("#status"), "Not in a call.");
      await close();
    }
  },
  async strict({ url }) {
    const { page, close } = await open(url, "question", PHONE);
    await page.evaluate(() => {
      const make = AudioContext.prototype.createOscillator;
      window.tones = 0;
      AudioContext.prototype.createOscillator = function () {
        window.tones++;
        return make.call(this);
      };
    });
    await page.selectOption("#brain", "strict");
    await page.click("#go");
    await page.click(".packet.missed");
    assert.match(await page.innerText("#sheet"), /Sent to a model\s+No/);
    assert.equal(await page.evaluate(() => window.tones), 2);
    assert.equal(await page.locator(".packet.sent").count(), 0);
    await page.screenshot({ path: shot("phone-strict") });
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
  async map({ url }) {
    const { page, close } = await open(url, "question", PHONE, "dark");
    const row = (file) => page.locator(`.f-row:not(.f-folder):has-text("${file}")`);
    const used = (file) =>
      page.waitForSelector(`.f-row:not(.f-folder):not(.s-none):not(.s-loaded):has-text("${file}")`);
    await page.click("button[data-tab=files]");
    await page.waitForSelector("#f-tree .f-row");
    await page.selectOption("#brain", "echo");
    await page.click("#go");
    await page.waitForSelector(".packet.played", { state: "attached" });
    for (const file of ["call.js", "brain.js", "words.ts", "app.js", "flow.js", "mic.js"])
      await used(file);
    assert.match(await page.innerText("#f-trail"), /call\.js/);
    assert.match(await page.innerText("#f-programs"), /Speech program/);
    assert.doesNotMatch(await row("notes.js").innerText(), /ago/);
    await page.screenshot({ path: shot("phone-files"), fullPage: true });
    await row("call.js").click();
    assert.match(await page.innerText("#file-sheet"), /Functions that ran\s+\d+ of \d+/);
    assert.match(await page.innerText("#file-sheet"), /heardFinal/);
    await page.screenshot({ path: shot("phone-file") });
    await page.click("#file-close");
    await page.click("#go");
    await close();
  },
};

await makeAudio();
let failed = 0;
for (const name of process.argv[2] ? process.argv.slice(2) : Object.keys(TESTS)) {
  const server = await startServer({ map: name === "map" });
  try {
    await TESTS[name](server);
    console.log(`ok      ${name}`);
  } catch (error) {
    failed++;
    console.log(`failed  ${name}: ${error.message}`);
  }
  server.stop();
  await new Promise((resolve) => server.child.once("exit", resolve));
}
process.exit(failed ? 1 : 0);
