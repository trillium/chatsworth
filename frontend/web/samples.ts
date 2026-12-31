// Sound samples on the page: the request of the moment with its time running, each round to play, keep or drop, and
// what a model still needs.
import type { Need, Sample, SampleBook, Sampling, Training } from "../../contract/samples.ts";
import { $, el } from "./dom.ts";
import { icon } from "./icons.ts";

type Call = {
  live: () => boolean;
  /** Starts a call, or does nothing in one. */
  begin: () => void;
  tell: (m: { t: "sample"; do: "start" | "stop" | "play"; id?: string }) => void;
};
let call: Call | undefined;
let begins = false; // a call was started for this
let clip: HTMLAudioElement | undefined;
let again: ReturnType<typeof setTimeout> | undefined;

const big = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const button = (text: string, picture: string, act: () => void) => {
  const made = el("button", ` ${text}`, "inline-flex items-center gap-2");
  made.type = "button";
  made.prepend(icon(picture));
  made.onclick = act;
  return made;
};

/** The request, large, and a bar that empties while the round goes on. */
export function showSampling(m: Sampling & { ago?: number }) {
  $("sampling").hidden = !m.on;
  $("sm-start").hidden = m.on;
  if (!m.on) return;
  const taking = m.phase === "record";
  $("sampling").dataset.phase = m.phase;
  $("sampling-state").textContent = taking ? `Now: ${m.name}` : `Next: ${m.name}`;
  $("sampling-text").textContent = m.text;
  const bar = $("sampling-bar");
  for (const old of bar.getAnimations()) old.cancel();
  bar.style.width = taking ? "0" : "100%";
  if (!taking) return;
  const run = bar.animate([{ width: "100%" }, { width: "0" }], { duration: m.seconds * 1000 });
  run.currentTime = m.ago ?? 0;
}

function play(sample: Sample) {
  if (call?.live()) return call.tell({ t: "sample", do: "play", id: sample.id });
  clip?.pause();
  clip = new Audio(`/samples/${sample.id}.wav`);
  void clip.play();
}

/** How loud the round was from start to end, with the sounds that were found in it marked. */
function strip({ levels, spans, seconds }: Sample) {
  const box = el(
    "div",
    "",
    "bg-soft relative my-2 flex h-14 items-center overflow-hidden rounded-lg",
  );
  box.setAttribute("aria-hidden", "true");
  const long = seconds * 1000;
  for (const [from, to] of spans) {
    const mark = el("i", "", "bg-good-soft absolute inset-y-0");
    mark.style.left = `${(from / long) * 100}%`;
    mark.style.width = `${((to - from) / long) * 100}%`;
    box.append(mark);
  }
  const most = Math.max(...levels, 0.02);
  for (const level of levels) {
    const bar = el("i", "", "bg-hi relative mx-px flex-1 rounded-xs");
    bar.style.height = `${Math.max(4, (level / most) * 92)}%`;
    box.append(bar);
  }
  return box;
}

function facts({ quality, spans, background, counts, seconds }: Sample) {
  const share = (part: number) => `${(part * 100).toFixed(part && part < 0.1 ? 1 : 0)}%`;
  const all = [
    `${seconds} s arrived`,
    quality.missing ? `${quality.missing} s missing` : "none missing",
    ...(background ? [] : [`${spans.length} heard, ${counts} s of sound`]),
    ...(background ? [] : [`stands out by ${quality.clear} dB`]),
    `quiet at ${quality.floor} dB`,
    `loudest ${quality.loudest} dB`,
    `${share(quality.clipped)} too loud`,
  ];
  return el("p", `${all.join(", ")}.`, "small mt-1 mb-2.5");
}

function show(sample: Sample) {
  const box = el("article", "", "box");
  const head = el("p", "", "my-0 flex flex-wrap items-baseline gap-x-2");
  const good = sample.why ? "text-warn" : "text-good";
  head.append(
    el("b", big(sample.name)),
    el("span", sample.why ?? "Came through well.", good),
    el("span", new Date(sample.at).toLocaleTimeString([], { timeStyle: "short" }), "small ml-auto"),
  );
  const row = el("div", "", "bar");
  row.append(button("Play", "play", () => play(sample)));
  if (sample.background || sample.spans.length) {
    const next = sample.keep ? "drop" : "keep";
    row.append(
      button(sample.keep ? "Drop" : "Keep", sample.keep ? "close" : "noted", () => {
        void change(`/samples/${sample.id}/${next}`);
      }),
    );
  }
  row.append(el("span", sample.keep ? "Goes into training." : "Left out of training.", "small"));
  box.append(head, strip(sample), facts(sample), row);
  return box;
}

function showNeed({ name, have, need, times, rounds, background }: Need) {
  const done = have >= need;
  const row = el("li", "", "my-2");
  const head = el("p", "", "my-0 flex justify-between gap-3");
  const got = background ? "" : `${times} heard, `;
  const each = times ? have / times : 0;
  const more = !done && each ? `, about ${Math.ceil((need - have) / each)} more` : "";
  head.append(
    el("b", big(name)),
    el(
      "span",
      done
        ? `Enough, ${Math.round(have)} s`
        : `${got}${Math.floor(have)} of ${Math.ceil(need)} s${more}`,
      `tabular-nums text-sm ${done ? "text-good" : "text-dim"}`,
    ),
  );
  const meter = el("meter", "", "w-full");
  meter.max = need;
  meter.value = Math.min(have, need);
  meter.setAttribute("aria-label", `${name}, ${rounds} rounds`);
  row.append(head, meter);
  return row;
}

const RUNS: Record<string, string> = {
  queued: "Waiting for the trainer",
  training: "Training",
  packaging: "Almost done",
  done: "Trained",
  failed: "The training failed",
};
const runs = (training?: Training) =>
  Boolean(training && training.state !== "done" && training.state !== "failed");
const percent = (share: number) => `${Math.round(share * 100)}%`;

function showTraining(training: Training) {
  const { state, message, accuracy, per_sound = {}, model, labels } = training;
  const box = el("div", "", "box");
  const right = accuracy === undefined ? "" : `: right ${percent(accuracy)} of the time`;
  box.append(el("b", `${RUNS[state] ?? "Working"}${right}`));
  if (message && state !== "done") box.append(el("p", message, "my-1"));
  if (runs(training)) {
    const bar = el("progress", "", "w-full");
    if (training.progress !== undefined) bar.value = training.progress;
    box.append(bar);
  }
  const list = el("ul", "", "my-1 list-none p-0 text-sm");
  for (const label of Object.keys(per_sound).length ? Object.keys(per_sound) : labels) {
    const share = per_sound[label];
    const line = el("li", "", "flex justify-between");
    line.append(
      big(label.replaceAll("_", " ")),
      el("span", share === undefined ? "" : percent(share)),
    );
    list.append(line);
  }
  box.append(list);
  if (model) box.append(el("p", `The trainer keeps it as model ${model}.`, "small my-1"));
  return box;
}

function draw(book: SampleBook) {
  $("sm-needs").replaceChildren(...book.needs.map(showNeed));
  const list = book.samples.map(show);
  $("sm-list").replaceChildren(...(list.length ? list : [el("p", "None yet.", "small")]));
  $<HTMLButtonElement>("sm-train").disabled = !book.trainer || Boolean(book.waits);
  $("sm-waits").textContent = book.trainer
    ? (book.waits ?? "Every round marked “Goes into training” is sent to your trainer.")
    : "To train a model on them, name a trainer in the settings.";
  $("sm-training").replaceChildren(...(book.training ? [showTraining(book.training)] : []));
  clearTimeout(again);
  if (runs(book.training)) again = setTimeout(showSamples, 3000);
}

async function change(path: string) {
  const answer = await fetch(path, { method: "POST" });
  const book: SampleBook & { error?: string } = await answer.json();
  if (book.error === undefined) return draw(book);
  $("sm-waits").textContent = book.error;
}
export async function showSamples() {
  if (document.body.dataset.tab !== "sounds") return;
  draw(await (await fetch("/samples.json")).json());
}

/** A call is on: the one that the button asked for, or another. */
export function samplesReady() {
  if (begins) call?.tell({ t: "sample", do: "start" });
  begins = false;
}
/** The call is over, and its rounds with it. */
export function samplesOver() {
  begins = false;
  showSampling({ t: "sampling", on: false, text: "" });
}

export function connectSamples(now: Call) {
  call = now;
  $("sm-start").onclick = () => {
    if (now.live()) return now.tell({ t: "sample", do: "start" });
    begins = true;
    now.begin();
  };
  $("sampling-stop").onclick = () => now.tell({ t: "sample", do: "stop" });
  $("sm-train").onclick = () => {
    $<HTMLButtonElement>("sm-train").disabled = true;
    $("sm-waits").textContent = "Sending them…";
    void change("/samples/train");
  };
}
