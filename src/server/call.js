// One call: browser mic -> speech server -> command or brain -> speech server -> browser speaker.
// Every hand-over is sent to the page as a "packet", which it draws as an icon.
import WebSocket from "ws";
import { openLocalVoice } from "../speech/voice.ts";
import { isEcho, meaningful, spokenSentences } from "../speech/words.ts";
import { BRAINS, makeBrain } from "./brain.js";
import { commandFor } from "./commands.js";
import { noteFor, saveNote, takeBack } from "./notes.js";
import { loadBetween, watchLoad } from "./load.js";

// The brain puts this between the parts of a reply. The voice reads one part, then waits for "go next".
export const BREAK = "%#%#";
const FORMAT = `Split your reply into short parts with ${BREAK} between them, like this: first part ${BREAK} second part ${BREAK} third part. Each part is one or two spoken sentences that make sense alone, so never break in the middle of a sentence. The person hears the first part, then asks for each next one, so put the answer first and what matters less later. Use one part when that is enough, and never more than six. Never mention the parts or the marks.`;
const ECHO_MS = 1500;
const NOTE_MS = 2500; // a pause this long ends a spoken note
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
    dropping; // mouth: what is being read out; last: the last reply, in parts, with their sound
  let strict = false,
    held = false,
    soundUntil = 0; // strict: only listed commands act; held: words came while the voice was talking
  let voices = { talk: "F1", rule: "M1" };
  let noting,
    saved,
    recent = []; // noting: a note still being said; saved: the last one; recent: what was just said, and what came of it
  let asked = "",
    marks = true; // marks: this brain puts %#%# between parts; otherwise each sentence is one
  const lately = []; // what the voice said lately, to know its echo
  const queue = [];
  const send = (m) => browser.readyState === 1 && browser.send(JSON.stringify(m));
  const note = (text, kind = "note") => send({ t: "note", kind, text });

  function packet(turn, stage, p) {
    if (!turn.u) return; // a tap, not something said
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
    if (!mouth || m.type !== "done" || mouth.sentences >= mouth.begun) return; // or not one of ours: it was cut off
    mouth.made += m.ms ?? 0;
    mouth.audio += m.audioMs ?? 0;
    mouth.sentences++;
    const { turn, at, part, then } = mouth;
    packet(turn, "sound", {
      title: "Text to speech",
      ms: mouth.made,
      from: at,
      to: Date.now(),
      facts: [
        ["Done by", "Supertonic, on the server"],
        ["Voice", part ? `${voices.talk}, conversational` : `${voices.rule}, deterministic`],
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
    if (!part || mouth.sentences < spokenSentences(part.text).length) return;
    part.whole = true;
    if (then) {
      mouth = undefined;
      then();
    } else onward(turn);
  }

  const open = (url, headers) => {
    const socket = new WebSocket(url, { headers });
    const listening = url.endsWith("/listen");
    if (!listening) {
      // the brain's words in one voice, the page's own in the other
      const plain = socket.send.bind(socket);
      socket.send = (data, ...rest) => {
        const m = typeof data === "string" ? JSON.parse(data) : undefined;
        plain(
          m?.type === "speak"
            ? JSON.stringify({
                ...m,
                voice: `supertonic-${mouth?.part ? voices.talk : voices.rule}`,
              })
            : data,
          ...rest,
        );
      };
    }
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
    mouth = { turn, at: Date.now(), made: 0, audio: 0, sentences: 0, begun: 0 };
    session?.sendResult("command", text, true);
  }

  const parts = () =>
    send({
      t: "parts",
      u: last.turn.u,
      parts: last.parts.map((p) => p.text),
      at: last.at,
      more: last.coming,
    });

  // Reads one part out: from memory when its sound was made before, otherwise as new speech.
  function playPart(turn, i) {
    const part = last.parts[i],
      now = Date.now();
    last.wanted = undefined;
    last.at = i;
    last.order.push({ i, from: Math.max(now, last.until) });
    parts();
    if (!part.whole) {
      part.chunks = [];
      part.said = [];
      mouth = { turn, at: now, made: 0, audio: 0, sentences: 0, begun: 0, part };
      return session?.sendResult("part", part.text, true);
    }
    const ms = part.chunks.reduce((sum, c) => sum + c.length, 0) / 48;
    mouth = undefined;
    last.until = replayUntil = Math.max(now, last.until) + ms;
    for (const chunk of part.chunks) browser.send(chunk);
    packet(turn, "played", {
      title: "Played from memory",
      ms,
      text: part.said.join(" "),
      facts: [
        ["Part", `${i + 1} of ${last.parts.length}`],
        ["Lasts", s1(ms)],
        ["New speech made", "None"],
      ],
    });
    total(turn, Date.now(), "command");
    loads(turn);
    onward(turn);
  }

  // After "play all", each part starts the next.
  function onward(turn) {
    if (!last?.all) return;
    if (last.at + 1 < last.parts.length) playPart(turn, last.at + 1);
    else if (last.coming) last.wanted = { i: last.at + 1, turn };
  }

  // The voice stopped, or is about to move: go by the part that was really playing.
  function settle() {
    if (!last) return;
    last.at = last.order.findLast((o) => o.from <= Date.now())?.i ?? last.at;
    last.order = [{ i: last.at, from: 0 }];
    last.until = replayUntil = 0;
    last.all = false;
    last.wanted = undefined;
  }

  function go(turn, i, all = false) {
    if (!last) return tell(turn, "There is nothing to play yet.");
    if (i < 0) return tell(turn, "That was the first part.");
    if (i >= last.parts.length && !last.coming)
      return tell(turn, last.parts.length > 1 ? "That was the last part." : "That was all of it.");
    last.all = all;
    if (i < last.parts.length) playPart(turn, i);
    else last.wanted = { i, turn };
  }

  // A part tapped on the page. Sound still being made is finished quietly first, and kept.
  function tapped(i) {
    if (!last?.parts[i]) return;
    settle();
    send({ t: "cut" });
    const turn = { u: 0, ran: {} };
    if (mouth?.part && !mouth.part.whole) mouth.then = () => go(turn, i);
    else go(turn, i);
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
    marks = BRAINS[choice.brain]?.marks !== false;
    instructions = marks ? `${asked}\n\n${FORMAT}` : asked;
    brain = mine = makeBrain({ ...choice, instructions, watch, state });
    mode();
  }

  const mode = () =>
    send(
      strict
        ? { t: "brain", label: "Deterministic", brain: "strict" }
        : { t: "brain", label: brain.label, brain: choice.brain, model: choice.model },
    );

  // A note stays open for a moment, so a pause for breath doesn't end it.
  function takeNote(turn, found, said) {
    noting = {
      turn,
      type: found.type,
      word: found.word,
      text: [found.text].filter(Boolean),
      said: [said],
      context: {
        brain:
          strict && choice.brain === "echo"
            ? "none"
            : `${choice.brain}${choice.model ? ` ${choice.model}` : ""}`,
        lastReply: last?.parts.map((p) => p.text),
        lastPartHeard: last ? last.at + 1 : undefined,
        justBefore: recent.slice(-6),
      },
    };
    if (!found.text) tell(turn, "Go ahead.");
    waitNote();
  }
  function waitNote() {
    clearTimeout(noting.timer);
    const wait = noting.text.length ? NOTE_MS : 10000;
    noting.timer = setTimeout(
      () => (utter && Date.now() - utter.start < 30000 ? waitNote() : closeNote()),
      wait,
    );
  }
  function closeNote(quietly) {
    if (!noting) return;
    const { turn, type, word, text, said, context, timer } = noting;
    clearTimeout(timer);
    noting = undefined;
    if (!text.length) return quietly || tell(turn, "Nothing saved.");
    saved = saveNote({ type, word, text: text.join(" "), said: said.join(" "), context });
    packet(turn, "noted", {
      title: `Saved: ${type}`,
      text: saved.text,
      raw: JSON.stringify(saved, null, 2),
      facts: [
        ["Saved in", "notes.jsonl, on the server"],
        ["Sent to a model", "No"],
      ],
    });
    send({ t: "noted" });
    if (!quietly) tell(turn, `${type[0].toUpperCase()}${type.slice(1)} saved.`);
  }

  // Deterministic, and nothing on the list matches: a tone, and nothing else changes.
  function missed(turn) {
    replayUntil = Math.max(replayUntil, soundUntil); // the voice plays on, so its echo still has to be known
    packet(turn, "missed", {
      title: "Not recognized",
      text: "No command matches these words, so nothing was done.",
      facts: [
        ["Played", "The misrecognition tone"],
        ["Sent to a model", "No"],
      ],
    });
    send({ t: "tone" });
  }

  function shush() {
    if (mouth)
      packet(mouth.turn, "cut", {
        title: "You talked over it",
        text: "The voice stopped so it could hear you.",
      });
    settle();
    mouth = undefined;
    soundUntil = 0;
    send({ t: "cut" });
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
    settle();
    if (command.id === "next") return go(turn, (last?.at ?? 0) + 1);
    if (command.id === "previous") return go(turn, (last?.at ?? 0) - 1);
    if (command.id === "all") return go(turn, (last?.at ?? 0) + 1, true);
    if (command.id === "repeat") return go(turn, last?.at ?? 0);
    if (command.id === "quiet") {
      queue.length = 0;
      if (running) dropping = brain?.turn;
      return send({ t: "cut" });
    }
    if (command.id === "scratch") {
      if (noting) {
        clearTimeout(noting.timer);
        noting = undefined;
        return tell(turn, "Dropped.");
      }
      if (!saved) return tell(turn, "There is no note to take back.");
      takeBack(saved.id);
      saved = undefined;
      send({ t: "noted" });
      return tell(turn, "Note taken back.");
    }
    if (command.id === "help")
      return tell(
        turn,
        "Start with suggestion, expectation, or unhappy to leave a note. You can also say go next, go previous, play all, repeat last, stop, how fast was that, switch to Claude, or end call.",
      );
    if (command.id === "strict") {
      strict = true;
      mode();
      return tell(turn, "Commands only.");
    }
    if (command.id === "fresh") {
      useBrain(choice);
      return tell(turn, "Starting over.");
    }
    if (command.id === "local") {
      strict = false;
      useBrain({ brain: "local", model: BRAINS.local.models[0] });
      return tell(turn, "A local model is thinking now.");
    }
    if (command.id === "tiny") {
      strict = false;
      useBrain({ brain: "tiny", model: BRAINS.tiny.models[0] });
      return tell(turn, "The tiny model is thinking now.");
    }
    if (command.id === "claude") {
      const back = strict && choice.brain === "claude";
      strict = false;
      if (back) mode();
      else useBrain({ brain: "claude", model: BRAINS.claude.models[0] });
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
      brainMs: turn.readyMs ?? turn.brainMs,
      firstMs: turn.firstMs,
      who,
    });
  }

  async function think() {
    if (running) return;
    running = true;
    while (queue.length && brain) {
      const { request, turn } = queue.shift();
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
          sofar = "",
          reading;
        // Speaks the first part as soon as it is whole, while the rest is still being written.
        const hear = (text, ended) => {
          const pieces = (marks ? text.split(BREAK) : text.split(/(?<=[^\d\s][.!?])\s+/)).map((p) =>
            p.trim(),
          );
          const done = (ended ? pieces : pieces.slice(0, -1)).filter(Boolean);
          if (!done.length || mine !== brain || (!reading && (queue.length || dropping === turn)))
            return;
          if (!reading) {
            turn.readyMs = Date.now() - started;
            speaking = { n, at: Date.now() };
            reading = last = {
              turn,
              parts: [],
              at: 0,
              order: [],
              until: 0,
              coming: true,
              brainMs: turn.readyMs,
            };
          }
          const had = reading.parts.length;
          for (const text of done.slice(had)) reading.parts.push({ text, chunks: [], said: [] });
          if (ended) reading.coming = false;
          if (had === reading.parts.length && !ended) return;
          const wanted = reading.wanted;
          if (!had) playPart(turn, 0);
          else if (wanted && reading.parts[wanted.i]) playPart(wanted.turn, wanted.i);
          else if (wanted && ended) {
            reading.wanted = undefined;
            if (!reading.all) tell(wanted.turn, "That was the last part.");
          } else parts();
        };
        mine.doing = { at: 0, words: 0 };
        const reply = await mine.reply(request, (piece) => {
          turn.firstMs = first ??= Date.now() - started;
          sofar += piece;
          hear(sofar, false);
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
        hear(reply, true);
        const newer = !reading;
        packet(turn, "reply", {
          title: "The reply",
          text: reply
            .split(BREAK)
            .map((p) => p.trim())
            .join("\n\n"),
          raw: reply,
          facts: newer
            ? [["Read out", "No, you had moved on"]]
            : [
                ["Parts", String(reading.parts.length)],
                ["First part ready after", s1(turn.readyMs)],
              ],
        });
        send({ t: "reply", n, reply, first, whole: turn.brainMs, newer });
        loads(turn);
      } catch (error) {
        mine.doing = undefined;
        if (last?.turn === turn) last.coming = false;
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
            ? "That model is busy with other work. Say switch to Claude to keep talking."
            : "That did not finish. Something went wrong on my side.",
        );
      }
    }
    running = false;
  }

  const events = {
    heard(text) {
      const now = Date.now();
      if (
        now < replayUntil + ECHO_MS &&
        isEcho(text, [...lately, ...(last?.parts.flatMap((p) => p.said) ?? [])])
      ) {
        held = false;
        return;
      } // the replay, heard by the mic
      handled = true;
      if (now < replayUntil) {
        if (strict) held = true;
        else {
          settle();
          send({ t: "cut" });
        }
      }
      send({ t: "heard", text });
    },
    said(text) {
      lately.push(text.trim());
      lately.splice(0, lately.length - 12);
      if (mouth) mouth.begun++;
      if (mouth?.part) {
        mouth.part.said.push(text.trim());
        send({ t: "said", text: text.trim() });
      }
    },
    audio(pcm) {
      if (mouth && !mouth.first) {
        mouth.first = Date.now();
        total(mouth.turn, mouth.first, mouth.turn === last?.turn ? brain?.label : "command");
        if (mouth.turn === last?.turn) last.total = mouth.turn.total;
      }
      if (speaking && mouth?.part) {
        send({ t: "sound", n: speaking.n, ms: Date.now() - speaking.at });
        speaking = undefined;
      }
      mouth?.part?.chunks.push(pcm);
      if (mouth?.then) return; // being finished quietly
      soundUntil = Math.max(soundUntil, Date.now()) + pcm.length / 48;
      if (mouth?.part && last) last.until = Math.max(last.until, Date.now()) + pcm.length / 48;
      if (browser.readyState === 1) browser.send(pcm);
    },
    cut() {
      if (strict) held = true;
      else shush();
    }, // in Deterministic, only a real command stops the voice
    work(request) {
      if (!handled) return; // an echo of a replay
      const turn = utter ?? newUtterance();
      const command = commandFor(request.request);
      const over = held;
      held = false;
      const said = request.request,
        was = (became) => {
          recent.push({ said, became });
          recent = recent.slice(-6);
        };
      if (command) {
        if (over) shush();
        if (command.id !== "scratch") closeNote(true);
        was(`command: ${command.say[0]}`);
        return obey(command, turn);
      }
      if (strict) {
        const found = noting ? undefined : noteFor(said);
        if (found) {
          if (over) shush();
          takeNote(turn, found, said);
          return was(`note: ${found.type}`);
        }
        if (noting) {
          if (over) shush();
          noting.text.push(said);
          noting.said.push(said);
          waitNote();
          return was("more of the note");
        }
        was("not recognized");
        return missed(turn);
      }
      was("sent to the brain");
      queue.push({ ...request, turn });
      void think();
    },
    closed(why) {
      note(`The speech server ended the call (${why}).`, "error");
      end();
    },
  };

  function end() {
    closeNote(true);
    session?.close();
    brain?.close();
    session = brain = mouth = last = utter = undefined;
    queue.length = 0;
    unwatch?.();
    send({ t: "ended" });
  }

  async function start(m) {
    if (session || brain) return;
    asked = String(m.instructions ?? "").slice(0, 4000);
    turns = 0;
    const from = Date.now();
    try {
      unwatch = watchLoad((now) => send({ t: "load", now }));
      note(
        "Starting speech to text and text to speech on the server. The first start takes up to half a minute.",
      );
      strict = m.brain === "strict";
      const known = /^[MF][1-5]$/;
      for (const k of ["talk", "rule"]) if (known.test(m.voices?.[k])) voices[k] = m.voices[k];
      useBrain({ brain: BRAINS[m.brain] ? m.brain : "echo", model: m.model });
      const opened = await openLocalVoice({ server: await speech.ready(), events, open });
      if (!brain || browser.readyState !== 1) return opened.close();
      session = opened;
      send({ t: "ready", brain: strict ? "Deterministic" : brain.label, ms: Date.now() - from });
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
    if (m.t === "go") tapped(m.i);
  });
  browser.on("close", end);
}
