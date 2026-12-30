// A stand-in for a click detector: it counts the sound it gets, and names sounds at fixed seconds.
const PLAN = [
  { t: 2, near: "cluck", power: 6, prob: 0.6 },
  { t: 4, sound: "cluck", power: 20, prob: 0.99 },
  { t: 4.6, sound: "cluck", power: 21, prob: 0.98 },
  { t: 12, sound: "tongue-click", power: 30, prob: 0.99 },
  { t: 16, sound: "tongue-click", power: 28, prob: 0.97 },
];

let bytes = 0;
for await (const chunk of process.stdin) {
  bytes += chunk.length;
  while (PLAN[0] && PLAN[0].t <= bytes / 32000) console.log(JSON.stringify(PLAN.shift()));
}

export {};
