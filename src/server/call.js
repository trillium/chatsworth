// One call: browser mic -> speech server -> command or brain -> speech server -> browser speaker.
// Every hand-over is sent to the page as a "packet", which it draws as an icon.
import WebSocket from "ws";
import { openLocalVoice } from "../speech/voice.ts";
import { isEcho, meaningful } from "../speech/words.ts";
import { BRAINS, makeBrain } from "./brain.js";
import { commandFor } from "./commands.js";
import { loadBetween, watchLoad } from "./load.js";

const ECHO_MS = 1500;
const s1 = (ms) => `${(ms / 1000).toFixed(1)} s`;
const spokenSeconds = (ms) => `${(ms / 1000).toFixed(1)} seconds`;

export function call(browser, speech) {
  let session,
    brain,
    choice,
    instructions = "",
    turns = 0,
    running = false,
    handled = false,
    speaking,
    unwatch;
  let utterances = 0,
    utter,
    silence = 800; // utter: what is being said now
  let mouth,
    last,
    replayUntil = 0,
    dropping; // mouth: the turn being read out; last: the last reply's sound
  const queue = [];
  const send = (m) => browser.readyState === 1 && browser.send(JSON.stringify(m));
  const note = (text, kind = "note") => send({ t: "note", kind, text });

  function packet(turn, stage, p) {
    turn.ran ??= {};
    if (p.from && p.to) turn.ran[stage] = [p.from, p.to];
    send({ t: "packet", u: turn.u, stage, ...p });
  }
  const newUtterance = (start = Date.now()) => ({ u: ++utterances, start });
  const loads = (turn) =>
    setTimeout(() => {
      const found = {};
      for (const [stage, [from, to]] of Object.entries(turn.ran ?? {}))
        found[stage] = loadBetween(from, to);
      send({ t: "loads", u: turn.u, found });
    }, 700);

  function heardFinal(text, ms) {
    utter ??= newUtterance();
    const turn = utter;
    turn.end = Date.now();
    turn.stopped = Math.max(turn.start, turn.end - silence);
    packet(turn, "mic", {
      title: "Your voice",
      ms: turn.stopped - turn.start,
      from: turn.start,
      to: turn.stopped,
      facts: [
        ["You spoke for", s1(turn.stopped - turn.start)],
        ["Went to", "The server, over your network"],
      ],
    });
    packet(turn, "words", {
      title: "Speech to text",
      ms: turn.end - turn.stopped,
      text,
      from: turn.stopped,
      to: turn.end,
      facts: [
        ["Done by", "Parakeet, on the server"],
        ["Waited to be sure you'd finished", s1(silence)],
        ["Extra time to write it down", `${Math.round(ms ?? 0)} ms`],
      ],
    });
    handled = false;
    // The voice session decides next, in the same moment, whether these words count.
    setImmediate(() => {
      if (utter === turn) utter = undefined;
      if (handled) return;
      const why = meaningful(text)
        ? "It sounded like the voice hearing itself."
        : "There was no real word in it.";
      packet(turn, "dropped", { title: "Dropped", text: why });
      note(`Speech to text wrote “${text}”, and it was dropped. ${why}`, "dropped");
    });
  }

  function spoke(m) {
    // what the speaking side reports
    if (!mouth || m.type !== "done") return;
    mouth.made += m.ms ?? 0;
    mouth.audio += m.audioMs ?? 0;
    mouth.sentences++;
    const { turn, at } = mouth;
    packet(turn, "sound", {
      title: "Text to speech",
      ms: mouth.made,
      from: at,
      to: Date.now(),
      facts: [
        ["Done by", "Supertonic, on the server"],
        ["Sentences", String(mouth.sentences)],
        ["Made", `${s1(mouth.audio)} of sound in ${s1(mouth.made)}`],
        ["First sound after", s1((mouth.first ?? Date.now()) - at)],
      ],
    });
    packet(turn, "played", {
      title: "Played on your device",
      ms: mouth.audio,
      facts: [["Lasts", s1(mouth.audio)]],
    });
    loads(turn);
  }

  const open = (url, headers) => {
    const socket = new WebSocket(url, { headers });
    const listening = url.endsWith("/listen");
    socket.on("message", (data, binary) => {
      if (binary) return;
      let m;
      try {
        m = JSON.parse(String(data));
      } catch {
        return;
      }
      if (!listening) return spoke(m);
      if (m.type === "ready" && m.silence) silence = m.silence * 1000;
      if (m.type === "speech_start") {
        utter = newUtterance();
        send({
          t: "packet",
          u: utter.u,
          stage: "mic",
          title: "Your voice",
          live: true,
          facts: [["Now", "Listening to you"]],
        });
      }
      if (m.type === "final") heardFinal(String(m.text ?? "").trim(), m.ms);
    });
    return socket;
  };

  // Reads out words that no model wrote.
  function tell(turn, text) {
    mouth = { turn, at: Date.now(), made: 0, audio: 0, sentences: 0 };
    session?.sendResult("command", text, true);
  }

  function replay(turn) {
    if (!last?.chunks.length) return tell(turn, "There is nothing to repeat yet.");
    const ms = last.chunks.reduce((sum, c) => sum + c.length, 0) / 48;
    replayUntil = Date.now() + ms;
    mouth = undefined;
    for (const chunk of last.chunks) browser.send(chunk);
    packet(turn, "played", {
      title: "The same sound again",
      ms,
      text: last.said.join(" "),
      facts: [
        ["Lasts", s1(ms)],
        ["From", "The last reply, kept in memory"],
        ["New speech made", "None"],
      ],
    });
    total(turn, Date.now(), "command");
    loads(turn);
  }

  function useBrain(next) {
    brain?.close();
    queue.length = 0;
    choice = next;
    const watch = (e) => {
      send({ t: "mind", n: turns, at: Date.now(), ...e });
      if (e.tokens && brain?.turn) brain.turn.tokens = e.tokens;
    };
    // What the brain is really doing, for the page. Signs of life are passed on at most four times a second.
    const state = (s) => {
      const p = mine?.doing;
      if (!p || mine !== brain) return;
      const changed = s.phase && s.phase !== p.phase;
      Object.assign(p, s);
      if (!changed && Date.now() - p.at < 250) return;
      p.at = Date.now();
      send({ t: "state", u: mine.turn.u, phase: p.phase, detail: p.detail, words: p.words });
    };
    let mine;
    brain = mine = makeBrain({ ...choice, instructions, watch, state });
    send({ t: "brain", label: brain.label, brain: choice.brain, model: choice.model });
  }

  function obey(command, turn) {
    packet(turn, "command", {
      title: `Command: ${command.say[0]}`,
      text: command.does,
      facts: [
        ["Matched", "Word for word, by the page"],
        ["Sent to a model", "No"],
      ],
    });
    if (command.id === "repeat") return replay(turn);
    if (command.id === "quiet") {
      queue.length = 0;
      if (running) dropping = brain?.turn;
      return send({ t: "cut" });
    }
    if (command.id === "fresh") {
      useBrain(choice);
      return tell(turn, "Starting over.");
    }
    if (command.id === "local") {
      useBrain({ brain: "local", model: BRAINS.local.models[0] });
      return tell(turn, "A local model is thinking now.");
    }
    if (command.id === "claude") {
      useBrain({ brain: "claude", model: BRAINS.claude.models[0] });
      return tell(turn, "Claude is thinking now.");
    }
    if (command.id === "timing")
      return tell(
        turn,
        last?.total
          ? `You waited ${spokenSeconds(last.total)}. Thinking took ${spokenSeconds(last.brainMs)} of that.`
          : "Nothing to time yet.",
      );
    if (command.id === "end") return end();
  }

  // From your last word to the first sound back.
  function total(turn, soundAt, who) {
    if (turn.total || !turn.stopped) return;
    turn.total = soundAt - turn.stopped;
    send({
      t: "total",
      u: turn.u,
      ms: turn.total,
      brainMs: turn.brainMs,
      firstMs: turn.firstMs,
      who,
    });
  }

  async function think() {
    if (running) return;
    running = true;
    while (queue.length && brain) {
      const { id, request, turn } = queue.shift();
      const mine = brain,
        n = ++turns,
        started = Date.now(),
        earlier = [...mine.context];
      mine.turn = turn;
      send({
        t: "sent",
        n,
        keepsChat: mine.keepsChat,
        to: mine.label,
        instructions,
        earlier,
        earlierTurns: earlier.length / 2,
        latest: request,
      });
      packet(turn, "sent", {
        title: "Sent to the brain",
        ms: started - (turn.end ?? started),
        text: request,
        facts: [
          ["To", mine.label],
          ["Sent now", mine.keepsChat ? "Only these words" : "The whole chat"],
          [
            "Earlier turns",
            mine.keepsChat
              ? `${earlier.length / 2}, already in its chat`
              : String(earlier.length / 2),
          ],
        ],
        raw: JSON.stringify(
          {
            sentNow: request,
            [mine.keepsChat ? "alreadyInItsChat" : "alsoSentAgain"]: { instructions, earlier },
          },
          null,
          2,
        ).slice(0, 8000),
      });
      packet(turn, "brain", { title: "Thinking", live: true, facts: [["Done by", mine.label]] });
      try {
        let first,
          sofar = "";
        mine.doing = { at: 0, words: 0 };
        const reply = await mine.reply(request, (piece) => {
          first ??= Date.now() - started;
          sofar += piece;
          mine.doing.words = sofar.split(/\s+/).filter(Boolean).length;
          send({ t: "delta", n, piece });
        });
        mine.doing = undefined;
        if (mine !== brain) continue;
        const done = Date.now(),
          k = turn.tokens;
        turn.brainMs = done - started;
        turn.firstMs = first ?? turn.brainMs;
        const facts = [
          ["Done by", mine.label],
          ["First words after", s1(turn.firstMs)],
          ["All of it after", s1(turn.brainMs)],
        ];
        if (k?.cached !== undefined)
          facts.push(
            ["New tokens read", String(k.read - k.cached)],
            ["Reread from the cache", String(k.cached)],
          );
        else if (k) facts.push(["Tokens read", String(k.read)]);
        if (k)
          facts.push([
            "Tokens written",
            `${k.wrote}${k.thinking ? `, ${k.thinking} of them thinking` : ""}`,
          ]);
        if (k?.perSecond)
          facts.push(["Writing speed", `${k.perSecond.toFixed(0)} tokens a second`]);
        if (k?.loadMs > 500) facts.push(["Loading the model", s1(k.loadMs)]);
        packet(turn, "brain", {
          title: "Thinking",
          ms: turn.brainMs,
          from: started,
          to: done,
          facts,
        });
        const newer = queue.length > 0 || dropping === turn;
        packet(turn, "reply", {
          title: "The reply",
          text: reply,
          facts: newer ? [["Read out", "No, you had moved on"]] : [],
        });
        send({ t: "reply", n, reply, first, whole: turn.brainMs, newer });
        if (newer) {
          loads(turn);
          continue;
        }
        speaking = { n, at: Date.now() };
        mouth = { turn, at: Date.now(), made: 0, audio: 0, sentences: 0, keep: true };
        last = { chunks: [], said: [], brainMs: turn.brainMs };
        session?.sendResult(id, reply, true);
      } catch (error) {
        mine.doing = undefined;
        if (mine !== brain) continue;
        packet(turn, "brain", {
          title: error.busy ? "Gave up waiting" : "Stopped",
          ms: Date.now() - started,
          facts: [["Done by", mine.label]],
        });
        packet(turn, "failed", {
          title: error.busy ? "The model was busy" : "The brain failed",
          text: error.message,
        });
        send({ t: "reply", n, reply: "", error: error.message });
        tell(
          turn,
          error.busy
            ? "The local model is busy with other work. Say switch to Claude to keep talking."
            : "That did not finish. Something went wrong on my side.",
        );
      }
    }
    running = false;
  }

  const events = {
    heard(text) {
      const now = Date.now();
      if (now < replayUntil + ECHO_MS && last && isEcho(text, last.said)) return; // the replay, heard by the mic
      handled = true;
      if (now < replayUntil) {
        replayUntil = 0;
        send({ t: "cut" });
      }
      send({ t: "heard", text });
    },
    said(text) {
      if (mouth?.keep) {
        last?.said.push(text.trim());
        send({ t: "said", text: text.trim() });
      }
    },
    audio(pcm) {
      if (mouth && !mouth.first) {
        mouth.first = Date.now();
        total(mouth.turn, mouth.first, mouth.keep ? brain?.label : "command");
        if (mouth.keep && last) last.total = mouth.turn.total;
      }
      if (speaking && mouth?.keep) {
        send({ t: "sound", n: speaking.n, ms: Date.now() - speaking.at });
        speaking = undefined;
      }
      if (mouth?.keep) last?.chunks.push(pcm);
      if (browser.readyState === 1) browser.send(pcm);
    },
    cut() {
      if (mouth)
        packet(mouth.turn, "cut", {
          title: "You talked over it",
          text: "The voice stopped so it could hear you.",
        });
      send({ t: "cut" });
    },
    work(request) {
      if (!handled) return; // an echo of a replay
      const turn = utter ?? newUtterance();
      const command = commandFor(request.request);
      if (command) return obey(command, turn);
      queue.push({ ...request, turn });
      void think();
    },
    closed(why) {
      note(`The speech server ended the call (${why}).`, "error");
      end();
    },
  };

  function end() {
    session?.close();
    brain?.close();
    session = brain = mouth = last = utter = undefined;
    queue.length = 0;
    unwatch?.();
    send({ t: "ended" });
  }

  async function start(m) {
    if (session || brain) return;
    instructions = String(m.instructions ?? "").slice(0, 4000);
    turns = 0;
    const from = Date.now();
    try {
      unwatch = watchLoad((now) => send({ t: "load", now }));
      note(
        "Starting speech to text and text to speech on the server. The first start takes up to half a minute.",
      );
      useBrain({ brain: BRAINS[m.brain] ? m.brain : "echo", model: m.model });
      const opened = await openLocalVoice({ server: await speech.ready(), events, open });
      if (!brain || browser.readyState !== 1) return opened.close();
      session = opened;
      send({ t: "ready", brain: brain.label, ms: Date.now() - from });
    } catch (error) {
      note(`Could not start: ${error.message}`, "error");
      end();
    }
  }

  browser.on("message", (data, binary) => {
    if (binary) return session?.sendAudio(data);
    let m;
    try {
      m = JSON.parse(String(data));
    } catch {
      return;
    }
    if (m.t === "start") void start(m);
    if (m.t === "stop") end();
  });
  browser.on("close", end);
}
