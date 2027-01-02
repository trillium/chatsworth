// The Map view: the lines of its picture, and what it shows for what the server says in a call.
import { expect, test } from "bun:test";
import type { Connected, Packet, Stage } from "../contract/messages.ts";
import { rungOf, SOURCE } from "../frontend/web/map-graph.ts";
import { fullness, makeMap } from "../frontend/web/map-state.ts";

const sonnet: Connected = { brain: "claude", model: "sonnet", front: true };
const packet = (stage: Stage, more: Partial<Packet> = {}): Packet => ({
  t: "packet",
  u: 1,
  stage,
  title: stage,
  ...more,
});

test("the picture has the lines of the voice system, and none from the noise model to the agent", () => {
  const lines = [...SOURCE.matchAll(/^(\w+) --[->] (\w+)$/gm)].map(([, a, b]) => `${a} ${b}`);
  expect(lines.sort()).toEqual(
    [
      "mic sound",
      "mic noise",
      "sound matcher",
      "matcher agent",
      "matcher actions",
      "actions out",
      "noise out",
      "agent tts",
      "tts out",
      "top agent",
      "sonnet agent",
      "agent haiku",
      "agent local",
    ].sort(),
  );
});

test("each model has its rung of the ladder", () => {
  const rung = (brain: Connected["brain"], model: string) => rungOf({ brain, model });
  expect(rung("claude", "claude-haiku-4-5")).toBe("haiku");
  expect(rung("claude", "sonnet")).toBe("sonnet");
  expect(rung("claude", "fable")).toBe("top");
  expect(rung("claude", "a-new-one")).toBe("top");
  expect(rung("local", "small:30b")).toBe("local");
  expect(rung("tiny", "opus-distilled")).toBe("local");
});

test("words that match nothing go through the matcher to the agent, its brain and out as speech", () => {
  const map = makeMap();
  map.take({ t: "connected", brains: [sonnet] }, 0);
  expect(map.take(packet("mic", { live: true }), 1)).toEqual([["mic", "sound"]]);
  expect(map.take(packet("words", { text: "Why is the sky blue?" }), 2)).toEqual([]);
  expect(map.take(packet("sent", { text: "Why is the sky blue?" }), 3)).toEqual([
    ["sound", "matcher"],
    ["matcher", "agent"],
  ]);
  expect(map.take(packet("brain", { live: true }), 4)).toEqual([["agent", "sonnet"]]);
  map.take({ t: "state", u: 1, phase: "thinking", words: 0 }, 5);
  expect(map.pieces.sonnet).toMatchObject({ live: true, off: false, now: "Thinking" });
  expect(map.take(packet("brain", { ms: 900 }), 6)).toEqual([["sonnet", "agent"]]);
  expect(map.pieces.sonnet.live).toBe(false);
  expect(map.take({ t: "said", text: "Air scatters it.", by: "brain" }, 7)).toEqual([
    ["agent", "tts"],
  ]);
  expect(map.take(packet("sound", { by: "brain" }), 8)).toEqual([["tts", "out"]]);
  map.take(packet("played", { by: "brain", ms: 2000 }), 9);
  expect(map.tick(1000)).toBe(1009);
  expect(map.pieces.out.live).toBe(true);
  map.tick(2010);
  expect(map.pieces.out.live).toBe(false);
});

test("a match leaves for the actions, which speak for themselves and never reach the agent", () => {
  const map = makeMap();
  map.take(packet("words", { text: "How fast was that?" }), 1);
  const moves = [
    ...map.take(packet("command", { title: "Command: how fast was that" }), 2),
    ...map.take(packet("sound", { by: "page" }), 3),
  ];
  expect(moves).toEqual([
    ["sound", "matcher"],
    ["matcher", "actions"],
    ["actions", "out"],
  ]);
  expect(map.pieces.matcher.now).toBe("Matched “how fast was that”");
  expect(map.pieces.agent.now).toBe("");
  map.take(packet("failed", { title: "Your program failed", text: "No such file" }), 4);
  expect(map.pieces.actions).toMatchObject({ warn: true });
  expect(map.pieces.agent.warn).toBe(false);
});

test("words that match nothing stop at the matcher when only commands act", () => {
  const map = makeMap();
  map.take({ t: "brain", label: "Deterministic", brain: "strict" }, 0);
  map.take(packet("words", { text: "Hello there" }), 1);
  expect(map.take(packet("missed"), 2)).toEqual([["sound", "matcher"]]);
  expect(map.pieces.matcher.warn).toBe(true);
  expect(map.pieces.agent.off).toBe(true);
});

test("a mouth sound goes through the noise model, and its notice straight to audio out", () => {
  const map = makeMap();
  map.listens(true);
  expect(map.take({ t: "noise", name: "tongue-click", near: false, did: "next" }, 5)).toEqual([
    ["mic", "noise"],
  ]);
  expect(map.take({ t: "tone", kind: "next" }, 6)).toEqual([["noise", "out"]]);
  expect(map.take({ t: "tone", kind: "passed" }, 7)).toEqual([]);
  expect(map.take({ t: "tone", kind: "next" }, 9000)).toEqual([]); // a button
});

test("only connected brains are on, and the one asked now is in front", () => {
  const map = makeMap();
  const local: Connected = { brain: "local", model: "small", front: false, used: 10, room: 100 };
  map.take({ t: "connected", brains: [local, { ...sonnet, model: "haiku" }] }, 0);
  expect([map.pieces.local.off, map.pieces.haiku.off]).toEqual([false, false]);
  expect([map.pieces.top.off, map.pieces.sonnet.off]).toEqual([true, true]);
  expect(map.front()).toBe("haiku");
  map.take({ t: "ended" }, 1);
  expect(map.pieces.local.off).toBe(true);
  expect(map.gauges.local).toBeUndefined();
});

test("a brain that is replaced while it works works no more", () => {
  const map = makeMap();
  map.take({ t: "connected", brains: [sonnet] }, 0);
  map.take(packet("sent"), 1);
  map.take(packet("brain", { live: true }), 2);
  map.take({ t: "brain", label: "Claude (sonnet)", brain: "claude" }, 3); // "start over"
  expect([map.pieces.sonnet.live, map.pieces.agent.live]).toEqual([false, false]);
});

test("the microphone sends a dot each beat and not for each reading, and none in silence", () => {
  const map = makeMap();
  expect(map.hears(0.1, 1000)).toEqual([["mic", "sound"]]);
  expect(map.hears(0.1, 1100)).toEqual([]);
  expect(map.hears(0.1, 1500)).toEqual([["mic", "sound"]]);
  expect(map.hears(0.001, 3000)).toEqual([]);
});

test("a context says how full it is, and only what is known", () => {
  expect(fullness({ ...sonnet, used: 62_000, room: 200_000 })).toEqual({
    text: "31% of 200k",
    share: 0.31,
  });
  expect(fullness({ ...sonnet, used: 300, room: 200_000 }).text).toBe("under 1% of 200k");
  expect(fullness({ ...sonnet, used: 62_000 })).toEqual({
    text: "Context: 62k tokens",
    share: undefined,
  });
  expect(fullness(sonnet).text).toBe("Context: nothing yet");
});
