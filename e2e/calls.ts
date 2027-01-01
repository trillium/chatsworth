// Whole calls with no browser: speaks to the server and checks what comes back.
// bun e2e/calls.ts [echo] [parts] [back] [strict] [notes] [tools] [outside] [tiny] [levels] [hosted] [samples]
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { standInOllama } from "../backend/bun/test/stand-ins/ollama.ts";
import type { Answerer, ToPage } from "../contract/messages.ts";
import { makeAudio } from "./audio.ts";
import { dial, isPacket } from "./dial.ts";
import { holdCall, pick } from "./outside.ts";
import { samples } from "./samples.ts";
import { type Server, startServer } from "./server.ts";

const CALLS: Record<string, (server: Server) => Promise<void>> = {
  samples,
  async echo({ url }) {
    const call = await dial(url, "echo");
    call.say("question");
    assert.match((await call.packet("words")).text ?? "", /cat/i);
    assert.match((await call.packet("reply")).text ?? "", /^I heard: .*cat/i);
    await call.packet("played");
    assert.ok(call.seen.some((m) => m.t === "total" && m.ms > 0));
    assert.ok(call.seconds() > 1);
    await call.until("load", (m) => m.t === "loads");
    call.say("repeat");
    assert.equal((await call.packet("command")).title, "Command: repeat last");
    assert.equal((await call.packet("played")).title, "Played from memory");
    await call.pause(5);
    call.say("timing");
    assert.equal((await call.packet("command")).title, "Command: how fast was that");
    await call.packet("played");
    await call.pause(6);
    call.say("end");
    await call.until("end", (m) => m.t === "ended");
    call.hangUp();
  },
  async parts({ url }) {
    const call = await dial(url, "claude", "haiku");
    const at = (i: number) => (m: ToPage) => m.t === "parts" && m.at === i;
    call.say("long");
    await call.packet("reply", 60);
    const parts = call.seen.filter((m) => m.t === "parts").at(-1)?.parts ?? [];
    assert.ok(parts.length > 1);
    assert.ok(!parts.join().includes("%#"));
    await call.pause(8);
    call.say("next");
    await call.until("part 2", at(1));
    await call.packet("played");
    await call.pause(10);
    call.say("previous");
    await call.until("part 1", at(0));
    assert.equal((await call.packet("played")).title, "Played from memory");
    call.tap(1);
    await call.until("part 2", at(1));
    call.hangUp();
  },
  async back({ url }) {
    const first = await dial(url, "claude", "haiku", "a-chat");
    first.say("question");
    await first.packet("reply", 60);
    await first.pause(2);
    first.hangUp(); // as a page does that is locked or reloaded
    await first.pause(1);
    const second = await dial(url, "claude", "haiku", "a-chat");
    assert.ok(second.seen.some((m) => m.t === "chat" && m.kept));
    second.say("long");
    const sent = await second.until("words sent", (m) => m.t === "sent");
    assert.equal(sent.t === "sent" && sent.earlierTurns, 1);
    assert.equal((await second.packet("reply", 60)).u, 2);
    second.send({ t: "stop" });
    await second.until("end", (m) => m.t === "ended");
    second.hangUp();
    const third = await dial(url, "claude", "haiku", "a-chat");
    assert.ok(third.seen.some((m) => m.t === "chat" && !m.kept));
    third.hangUp();
  },
  async strict({ url }) {
    const call = await dial(url, "strict");
    call.say("question");
    await call.packet("missed");
    await call.until("tone", (m) => m.t === "tone");
    assert.ok(!call.seen.some((m) => m.t === "sent"));
    assert.equal(call.seconds(), 0);
    call.say("claude");
    await call.until("Claude", (m) => m.t === "brain" && m.brain === "claude");
    const { misses } = await (await fetch(`${url}misses.json`)).json();
    assert.equal(misses[0].kind, "not a command");
    assert.match(misses[0].heard, /cat/i);
    assert.match(misses[0].next[0].said, /switch to claude/i);
    const clip = await fetch(`${url}misses/${misses[0].id}.wav`);
    assert.ok((await clip.arrayBuffer()).byteLength > 32000);
    await call.packet("played");
    await call.pause(4);
    call.say("strict");
    await call.until("Deterministic", (m) => m.t === "brain" && m.brain === "strict");
    call.send({ t: "strict", on: false, brain: "claude" });
    await call.until("Claude again", (m) => m.t === "brain" && m.brain === "claude");
    call.hangUp();
  },
  async notes({ url, notes }) {
    const read = () =>
      readFileSync(notes, "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l));
    const call = await dial(url, "strict");
    call.say("suggestion");
    await call.packet("words");
    call.say("more");
    assert.equal((await call.packet("noted")).title, "Saved: suggestion");
    const saved = read().at(-1);
    assert.equal(saved.type, "suggestion");
    assert.match(saved.text, /buttons.*text/i);
    await call.packet("played");
    await call.pause(4);
    call.say("scratch");
    await call.packet("command");
    await call.until("change", (m) => m.t === "noted");
    assert.equal(read().at(-1).of, saved.id);
    const listed = await (await fetch(`${url}notes.json`)).json();
    assert.equal(listed.notes.at(-1).status, "taken back");
    call.hangUp();
  },
  async tools({ url }) {
    const call = await dial(url, "strict");
    const reads = (i: number, text: RegExp) => (m: ToPage) =>
      m.t === "parts" && m.at === i && text.test(m.parts[i]);
    call.say("tasks");
    assert.match((await call.packet("looked")).text ?? "", /^2 tasks are open\. 1: Water/);
    await call.until("the first task", reads(0, /Water the plants/));
    await call.packet("played");
    await call.pause(6);
    call.say("next");
    await call.until("the second task", reads(1, /library books/));
    await call.packet("played");
    await call.pause(4);
    call.say("inside");
    await call.until("its text", reads(0, /due on Friday/));
    await call.packet("played");
    await call.pause(5);
    call.say("list");
    await call.until("the list again", reads(1, /library books/));
    assert.ok(!call.seen.some((m) => m.t === "sent"));
    call.hangUp();
  },
  async outside({ url }) {
    const call = await holdCall(url);
    assert.equal(call.filter, true);
    call.say("question");
    const asked = await call.until("work");
    assert.match(asked.request, /cat/i);
    // Only tones so far: the call is on, and your words were taken.
    assert.ok(call.seconds() < 1);
    call.send({ type: "result", id: asked.id, text: "Ash is one. Smoke too. Pebble is a third." });
    await call.until("said", /Ash/);
    await call.until("said", /Smoke/);
    await call.pause(5);
    const before = call.seconds();
    assert.ok(before > 1);
    call.say("next");
    await call.until("said", /Pebble/);
    await call.pause(3);
    assert.ok(call.seconds() > before);
    call.say("question");
    const slow = await call.until("work");
    call.send({ type: "result", id: slow.id, text: "", outcome: "slow" });
    await call.until("said", /still working/);
    call.send({ type: "earlier", request: slow.request, text: "Soot." });
    await call.until("said", /Soot/);
    await call.pause(4);
    call.say("end");
    await call.until("end");

    // Only commands, by clicks, as you can pick on any page. Its tone comes as sound.
    const page = await holdCall.watch(url);
    await pick(url, { brain: "strict", listen: "clicks" });
    const strict = await holdCall(url);
    assert.equal(strict.filter, false);
    await page.until("joined", (m) => m.on);
    await page.until("ready");
    page.send({ t: "press", do: "start" });
    strict.say("question");
    await page.until("clicks", (m) => /cat/i.test(m.draft));
    page.send({ t: "press", do: "stop" });
    await page.until("clicks", (m) => m.state === "review" && !m.writing);
    page.send({ t: "draft", text: "bananas" });
    page.send({ t: "press", do: "submit" });
    await page.until("packet", (m) => m.stage === "missed");
    await strict.pause(1);
    assert.ok(strict.seconds() > 1); // four tones
    assert.ok(!strict.told.some((m) => m.type === "said" || m.type === "work"));
    page.send({ t: "stop" });
    await strict.until("end");
    await page.until("joined", (m) => !m.on);
    // Claude and its model, as picked on a page, answer the next call an app holds.
    const picked = await pick(url, {
      brain: "claude",
      models: { claude: "haiku" },
      listen: "open",
    });
    assert.equal(picked.models.claude, "haiku");
    const haiku = await holdCall(url);
    await page.until("brain", (m) => m.brain === "claude" && m.model === "haiku");
    page.send({ t: "stop" });
    await haiku.until("end");
    page.close();
    // A call an app holds keeps its first mate with hosted models off, and with them on.
    for (const hosted of [false, true]) {
      assert.equal((await pick(url, { brain: "mate", hosted })).hosted, hosted);
      const mate = await holdCall(url);
      mate.say("question");
      const work = await mate.until("work");
      assert.match(work.request, /cat/i);
      mate.send({ type: "result", id: work.id, text: "Ash is one." });
      await mate.until("said", /Ash/);
      await mate.pause(3);
      mate.say("end");
      await mate.until("end");
    }
  },
  // The levels, with stand-ins for the models: the speech is real, and so are the commands, the functions and the log.
  async levels() {
    const ollama = standInOllama();
    const server = await startServer({ port: "4412", models: { ollama: ollama.url } });
    const lines = (file: string) =>
      readFileSync(file, "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l));
    const level = (brain: Answerer, model?: string) => (m: ToPage) =>
      m.t === "brain" && m.brain === brain && (!model || m.model === model);
    try {
      const call = await dial(server.url, "strict");
      call.say("base");
      await call.until("the base level", level("base"));
      await call.packet("played");
      await call.pause(4);
      call.say("question");
      assert.equal((await call.packet("reply", 60)).text, "Filed under cats.");
      const [kept] = lines(server.records);
      assert.equal(kept.topic, "cats");
      assert.match(kept.text, /small gray cat/i);
      await call.packet("played");
      await call.pause(4);
      call.say("smart");
      await call.until("the planner", level("claude", "opus"));
      await call.packet("played");
      assert.ok(call.seen.some((m) => m.t === "said" || (m.t === "packet" && m.stage === "sound")));
      await call.pause(7);
      call.say("long");
      const sent = await call.until("words for the planner", (m) => m.t === "sent");
      assert.match(
        sent.t === "sent" ? sent.instructions : "",
        /the person said: .*small gray cat/i,
      );
      assert.equal(sent.t === "sent" && sent.earlierTurns, 0);
      assert.match((await call.packet("reply", 60)).text ?? "", /handed 1 turns of the log/);
      await call.packet("played");
      await call.pause(7);
      call.say("look");
      assert.match((await call.packet("reply", 60)).text ?? "", /places? in the log mention/);
      const thought = call.seen.filter(isPacket).findLast((m) => m.stage === "brain");
      assert.deepEqual(thought?.facts?.at(-1), ["Functions called", "search_log"]);
      await call.packet("played");
      await call.pause(8);
      call.say("commands");
      await call.until("only commands", level("strict"));
      await call.packet("played");
      await call.pause(4);
      call.say("search");
      assert.match((await call.packet("looked")).text ?? "", /^\d places? in the log mention/);
      await call.packet("played");
      await call.pause(9);
      call.say("topics");
      assert.equal((await call.packet("looked")).text, "1 topic: cats with 1.");
      call.hangUp();
      const log = lines(server.log);
      const talk = log.filter((l) => l.who === "you" && l.kind === "talk");
      assert.equal(talk.length, 3);
      assert.ok(log.filter((l) => l.kind === "command").length >= 5);
      const filed = log.find((l) => l.who === "voice" && l.called);
      assert.equal(filed.text, "Filed under cats.");
      assert.equal(filed.called[0].name, "record");
      assert.equal(filed.u, talk[0].u);
    } finally {
      server.stop();
      ollama.stop();
    }
  },
  // With the switch off, Claude is refused in words; on, it answers; off again, a local model takes the call.
  async hosted() {
    const ollama = standInOllama();
    const server = await startServer({
      port: "4413",
      hosted: false,
      models: { ollama: ollama.url },
    });
    try {
      const call = await dial(server.url, "strict");
      // Asked for by voice: the words are typed and submitted, which takes the same path as speech to text.
      const typed = await dial(server.url, "strict", undefined, undefined, 0, "clicks");
      typed.send({ t: "press", do: "start" });
      typed.send({ t: "press", do: "stop" });
      await typed.pause(2);
      typed.send({ t: "draft", text: "Switch to Claude." });
      typed.send({ t: "press", do: "submit" });
      const sound = await typed.packet("sound", 40);
      assert.ok(
        sound.facts?.some(
          ([key, value]) => key === "Said" && value === "Hosted models are off. Say hosted on.",
        ),
        "the refusal is read out",
      );
      assert.ok(!typed.seen.some((m) => m.t === "brain" && m.brain !== "strict"));
      typed.hangUp();
      call.send({ t: "use", brain: "claude" });
      await call.until("the refusal", (m) => JSON.stringify(m).includes("Hosted models are off"));
      assert.ok(!call.seen.some((m) => m.t === "brain" && m.brain === "claude"));
      // The Claude button beside Commands is refused as well, and commands-only mode stays.
      const refusals = () =>
        call.seen.filter((m) => JSON.stringify(m).includes("Hosted models are off"));
      const asked = refusals().length;
      call.send({ t: "strict", on: false, brain: "claude" });
      await call.until("a second refusal", () => refusals().length > asked);
      assert.ok(!call.seen.some((m) => m.t === "brain" && m.brain !== "strict"));
      call.say("hostedOn");
      await call.until("the tone", (m) => m.t === "tone" && m.kind === "hosted");
      await call.packet("played");
      await call.pause(4);
      call.send({ t: "use", brain: "claude", model: "haiku" });
      await call.until("Claude", (m) => m.t === "brain" && m.brain === "claude");
      call.say("question");
      assert.ok((await call.packet("reply", 60)).text, "Claude answers once it is asked");
      await call.packet("played");
      await call.pause(4);
      call.say("hostedOff");
      await call.until("a local model", (m) => m.t === "brain" && m.brain === "local");
      await call.packet("played");
      await call.pause(4);
      // The planner is the strongest local model while hosted models are off.
      call.say("smart");
      await call.until(
        "the strongest local model",
        (m) => m.t === "brain" && m.brain === "local" && m.model === "stand-in-strong",
      );
      await call.packet("played");
      await call.pause(4);
      // Switching off with Claude behind commands-only mode leaves it commands-only.
      call.say("hostedOn");
      await call.packet("played");
      await call.pause(4);
      call.send({ t: "use", brain: "claude", model: "haiku" });
      await call.until("Claude", (m) => m.t === "brain" && m.brain === "claude");
      call.send({ t: "strict", on: true, brain: "claude" });
      await call.until("Deterministic", (m) => m.t === "brain" && m.brain === "strict");
      const before = call.seen.length;
      call.say("hostedOff");
      await call.until(
        "local behind commands only",
        (m) => m.t === "brain" && m.brain === "strict" && m.other === "local",
      );
      assert.ok(!call.seen.slice(before).some((m) => m.t === "brain" && m.brain === "local"));
      call.hangUp();
    } finally {
      server.stop();
      ollama.stop();
    }
  },
  async tiny({ url }) {
    const call = await dial(url, "tiny");
    call.say("question");
    const reply = await call.packet("reply", 60);
    assert.ok(reply.text);
    assert.ok(!reply.text.includes("%#"));
    await call.packet("played");
    call.hangUp();
  },
};

await makeAudio();
const server = await startServer();
let failed = 0;
for (const name of process.argv[2] ? process.argv.slice(2) : Object.keys(CALLS)) {
  try {
    await CALLS[name](server);
    console.log(`ok      ${name}`);
  } catch (error) {
    failed++;
    console.log(`failed  ${name}: ${error instanceof Error ? error.message : error}`);
  }
}
server.stop();
process.exit(failed ? 1 : 0);
