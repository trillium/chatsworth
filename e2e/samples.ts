// Whole rounds of sound samples: asked for, taken, played back, dropped and sent to a stand-in for a trainer.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import type { ToPage } from "../contract/messages.ts";
import type { Sample, SampleBook } from "../contract/samples.ts";
import { dial, isPacket } from "./dial.ts";
import { startServer } from "./server.ts";

const ROOM = 25; // how loud it is between words, of 32767

/** Takes one sound pack and says that it is done with it. */
async function standInTrainer() {
  let pack = Buffer.alloc(0);
  const server = http.createServer(async (request, response) => {
    const pieces: Buffer[] = [];
    for await (const piece of request) pieces.push(piece);
    const taken = request.method === "POST" && request.url === "/train";
    if (taken) pack = Buffer.concat(pieces);
    const job = { state: "done", accuracy: 0.9, model: "abc" };
    response.end(JSON.stringify(taken ? { job: "1" } : request.url === "/jobs/1" ? job : {}));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, pack: () => pack, stop: () => server.close() };
}

const phase = (phase: "ask" | "record") => (m: ToPage) =>
  m.t === "sampling" && m.on && m.phase === phase;
const off = (m: ToPage) => m.t === "sampling" && !m.on;

export async function samples() {
  const trainer = await standInTrainer();
  const server = await startServer({ port: "4412", trainer: trainer.url });
  const book = async (path = "samples.json", method = "GET"): Promise<SampleBook> =>
    (await fetch(server.url + path, { method })).json();
  try {
    const call = await dial(server.url, "echo", undefined, undefined, ROOM);
    call.say("sample");
    const asked = await call.until("a request", phase("ask"));
    assert.match(asked.t === "sampling" ? asked.text : "", /^For the next 3 seconds, make the lip/);
    await call.until("the round", phase("record"));
    call.say("pops");
    await call.until("a sample", (m) => m.t === "sampled");
    await call.until("the next round", phase("record"));
    call.say("enough");
    await call.until("the end of it", off);
    assert.ok(!call.seen.some((m) => isPacket(m) && m.stage === "sent"), "a brain heard a round");

    const taken = (await book()).samples;
    const first = taken.at(-1) as Sample;
    // The words that ended it are in the second round, if that was over before they were written down.
    assert.deepEqual(
      taken.slice(0, -1).filter((s) => s.keep),
      [],
      "the words that stopped it are in a kept round",
    );
    assert.deepEqual(
      [first.label, first.seconds, first.why, first.keep],
      ["lip_pop", 3, undefined, true],
    );
    assert.ok(first.spans.length >= 2);
    const wav = Buffer.from(
      await (await fetch(`${server.url}samples/${first.id}.wav`)).arrayBuffer(),
    );
    assert.equal(wav.length, 44 + 3 * 32_000);
    assert.ok(call.sent().includes(wav.subarray(44)), "the sound is not as it was sent");

    await call.pause(4);
    const before = call.seconds();
    call.say("playback");
    await call.pause(3);
    assert.ok(call.seconds() - before >= 3, "the round was not played back");
    call.hangUp();

    const lipPop = (of: SampleBook) => of.needs.find((need) => need.label === "lip_pop");
    assert.equal(lipPop(await book())?.have, first.counts);
    assert.equal(lipPop(await book(`samples/${first.id}/drop`, "POST"))?.have, 0);
    assert.equal((await fetch(`${server.url}samples/train`, { method: "POST" })).status, 409);

    const mute = await dial(server.url, "strict");
    mute.send({ t: "sample", do: "start" });
    await mute.until("it to stop by itself", off, 90);
    assert.equal((await book()).samples.filter((s) => /blank/.test(s.why ?? "")).length, 3);
    mute.hangUp();

    // The rest of what a model needs, as if taken before.
    const labels = ["background_noise_regular", "background_noise_talking", "silence", "lip_pop"];
    for (const [i, label] of labels.entries()) {
      const id = `0000000${i}`;
      const one = { ...first, id, label, background: i < 3, counts: 60, keep: true };
      writeFileSync(join(server.samples, `${id}.json`), JSON.stringify(one));
      writeFileSync(
        join(server.samples, `${id}.wav`),
        readFileSync(join(server.samples, `${first.id}.wav`)),
      );
    }
    await book("samples/train", "POST");
    const list = trainer.pack().subarray(12, 12 + trainer.pack().readUInt32BE(8));
    const sent = JSON.parse(String(list)).classes;
    // The dropped round is not among them.
    assert.deepEqual(
      sent,
      labels.map((label) => ({ label, takes: [{ samples: 48_000 }] })),
    );
    assert.equal((await book()).training?.state, "done");
  } finally {
    server.stop();
    trainer.stop();
  }
}
