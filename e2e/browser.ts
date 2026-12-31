// A headless browser for the page tests, whose microphone plays the test speech. Pictures go to e2e/shots.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium, type ViewportSize } from "playwright";
import { makeAudio, wavOf } from "./audio.ts";
import { type Server, startServer } from "./server.ts";

declare global {
  var tones: number;
}

/** Where a picture of the page goes. */
export const shot = (name: string) =>
  fileURLToPath(new URL(`./shots/${name}.png`, import.meta.url));
export const PHONE = { width: 390, height: 844 };
export const WIDE = { width: 1200, height: 900 };

type Colors = "light" | "dark";
/** The page in a browser whose microphone plays this speech. Closing it checks that nothing went wrong in it. */
export async function open(
  url: string,
  mic: string,
  viewport: ViewportSize,
  colorScheme: Colors = "light",
) {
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
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(url);
  const close = async () => {
    assert.deepEqual(errors, []);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.equal(wide, 0, "the page is wider than the screen");
    await browser.close();
  };
  return { page, close };
}

export type Tests = Record<string, (server: Server) => Promise<void>>;
type Settings = NonNullable<Parameters<typeof startServer>[0]>;

/** Runs the tests named on the command line, or all of them, each with a server of its own. */
export async function run(tests: Tests, settingsFor: (name: string) => Settings) {
  await makeAudio();
  let failed = 0;
  for (const name of process.argv[2] ? process.argv.slice(2) : Object.keys(tests)) {
    const server = await startServer(settingsFor(name));
    try {
      await tests[name](server);
      console.log(`ok      ${name}`);
    } catch (error) {
      failed++;
      console.log(`failed  ${name}: ${error instanceof Error ? error.message : error}`);
    }
    server.stop();
    if (server.child.exitCode === null && !server.child.signalCode)
      await new Promise((resolve) => server.child.once("exit", resolve));
  }
  process.exit(failed ? 1 : 0);
}
