// One call: browser mic -> speech server -> brain -> speech server -> browser speaker.
import WebSocket from "ws";
import { openLocalVoice } from "../speech/voice.ts";
import { meaningful } from "../speech/words.ts";
import { BRAINS, makeBrain } from "./brain.js";

export function call(browser, speech) {
  let session,
    brain,
    instructions = "",
    turns = 0,
    running = false,
    lastHeard = "",
    speaking;
  const queue = [];
  const send = (message) => browser.readyState === 1 && browser.send(JSON.stringify(message));
  const note = (text, kind = "note") => send({ t: "note", kind, text });

  // The same socket the voice session opens, with a listener that reports what crosses it.
  const open = (url, headers) => {
    const socket = new WebSocket(url, { headers });
    if (url.endsWith("/listen"))
      socket.on("message", (data) => {
        let m;
        try {
          m = JSON.parse(String(data));
        } catch {
          return;
        }
        if (m.type !== "final") return;
        const text = String(m.text ?? "").trim();
        lastHeard = "";
        setImmediate(() => {
          if (lastHeard === text) return;
          note(
            `Speech to text wrote “${text}”, and it was dropped: ${meaningful(text) ? "it sounded like the voice hearing itself" : "no real word in it"}.`,
            "dropped",
          );
        });
      });
    return socket;
  };

  async function think() {
    if (running) return;
    running = true;
    while (queue.length && brain) {
      const { id, request } = queue.shift();
      const n = ++turns;
      const started = Date.now();
      send({
        t: "sent",
        n,
        to: brain.label,
        instructions,
        earlier: [...brain.context],
        earlierTurns: n - 1,
        latest: request,
      });
      try {
        let first;
        const reply = await brain.reply(request, (piece) => {
          first ??= Date.now() - started;
          send({ t: "delta", n, piece });
        });
        const newer = queue.length > 0;
        send({ t: "reply", n, reply, first, whole: Date.now() - started, newer });
        if (!newer) speaking = { n, at: Date.now() };
        session?.sendResult(id, reply, !newer);
      } catch (error) {
        send({ t: "reply", n, reply: "", error: error.message });
        session?.sendResult(id, "That did not finish. Something went wrong on my side.", true);
      }
    }
    running = false;
  }

  const events = {
    heard(text) {
      lastHeard = text;
      send({ t: "heard", text });
    },
    said(text) {
      send({ t: "said", text: text.trim() });
    },
    audio(pcm) {
      if (speaking) {
        send({ t: "sound", n: speaking.n, ms: Date.now() - speaking.at });
        speaking = undefined;
      }
      if (browser.readyState === 1) browser.send(pcm);
    },
    cut() {
      send({ t: "cut" });
    },
    work(request) {
      queue.push(request);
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
    session = brain = undefined;
    queue.length = 0;
    send({ t: "ended" });
  }

  async function start(choice) {
    if (session || brain) return;
    instructions = String(choice.instructions ?? "").slice(0, 4000);
    turns = 0;
    try {
      note(
        "Starting speech to text and text to speech on the server. The first start takes up to half a minute.",
      );
      brain = makeBrain({
        brain: BRAINS[choice.brain] ? choice.brain : "echo",
        model: choice.model,
        instructions,
        watch: (e) => send({ t: "mind", n: turns, at: Date.now(), ...e }),
      });
      const server = await speech.ready();
      const opened = await openLocalVoice({ server, events, open });
      if (!brain || browser.readyState !== 1) return opened.close();
      session = opened;
      send({ t: "ready", brain: brain.label });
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
