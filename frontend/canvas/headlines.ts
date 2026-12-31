// The headline of each slide but the front page: one line that says what the slide holds, made from what is on it.
import { frontRow, lineFor } from "./front.ts";
import { all, at, follow, textOf, write } from "./watch.ts";

const picked = (id: string) => at<HTMLSelectElement>(id).selectedOptions[0]?.textContent ?? "";
const spoken = (time: string) => time.replace(/ ms$/, " milliseconds").replace(/ s$/, " seconds");

function compared() {
  const rows = all<HTMLTableRowElement>("#compare tr");
  const turns = (row: HTMLTableRowElement) => Number(row.cells[4]?.textContent);
  const [most] = rows.toSorted((a, b) => turns(b) - turns(a));
  if (!most) return "No replies timed yet.";
  return `${most.cells[0].textContent} answers in ${spoken(most.cells[1].textContent ?? "")}.`;
}
/** The last reply before this one. Its row below leaves out what the headline says. */
function before() {
  const [last, ...others] = all("#earlier .turn").filter((row) => row.querySelector(".parts li"));
  for (const row of others) if (row.matches(".led")) row.classList.remove("led");
  if (last && !last.matches(".led")) last.classList.add("led");
  const topic = document.querySelector("#v-earlier .topic");
  write(topic, last ? `Before that, you said ${textOf(".said", last)}` : "Earlier");
  return lineFor(last) || "No earlier replies.";
}
function missed() {
  const first = textOf("#s-misses summary");
  if (first) return first;
  return at("s-kept").hidden ? "What it missed is not kept." : "Nothing missed.";
}
function thought() {
  const time = textOf(".brain:not(.live) .ms", frontRow());
  if (time) return `It thought for ${spoken(time)}.`;
  return at("mind").querySelector(".box") ? "What went in and came out." : "No thinking yet.";
}
function ran() {
  if (at("f-body").hidden) {
    const open = document.body.dataset.tab === "files"; // the folder is read only then
    return (open && at("f-say").textContent) || "The files that ran show here.";
  }
  return textOf("#f-trail li:not(.small) b") || "Nothing ran yet.";
}

/** Each slide's headline, and the elements it is made from. */
const LINES: Record<string, [from: string[], line: () => string]> = {
  "v-earlier": [["earlier"], before],
  "v-compare": [["compare"], compared],
  "v-sounds": [
    ["s-rows", "s-with"],
    () => {
      const start = at("s-with").hidden ? "" : textOf("#s-rows article b");
      return start ? `${start} twice to start talking.` : "Press Start to talk.";
    },
  ],
  "v-missed": [["s-misses", "s-kept"], missed],
  "v-voice": [["log", "flow"], () => lineFor(frontRow()) || "Nothing said yet."],
  "v-mind": [["mind", "flow"], thought],
  "side-files": [["f-trail", "f-body", "f-say"], ran],
  "v-commands": [["commands"], () => "“Go next” plays the next part."],
  "v-voices": [
    ["voice-talk", "to-brain"],
    () => `${picked("voice-talk").replace(" ", "\u00a0")} reads the replies.`,
  ],
  "v-brain": [["instructions"], () => "Tell the brain how to answer."],
};

export function showHeadlines(then: () => void) {
  for (const [id, [from, line]] of Object.entries(LINES)) {
    const place = document.querySelector(`#${id} .headline`);
    follow(from, () => {
      write(place, line());
      then();
    });
  }
  at("voice-talk").addEventListener("change", () =>
    write(document.querySelector("#v-voices .headline"), LINES["v-voices"][1]()),
  );
}
