import { expect, test } from "bun:test";
import { makePast } from "../past.ts";

test("a page that joins is told of each thing once, the newest where only that counts", () => {
  const past = makePast();
  past.add({ t: "clicks", state: "idle", draft: "", writing: false });
  past.add({ t: "delta", n: 1, piece: "He" });
  past.add({ t: "delta", n: 2, piece: "So" });
  past.add({ t: "heard", text: "hello" });
  past.add({ t: "clicks", state: "review", draft: "hello", writing: false });
  past.add({ t: "reply", n: 1, reply: "Hello." });
  const all = past.all();
  expect(all.map((m) => m.t)).toEqual(["delta", "heard", "clicks", "reply"]);
  expect(all[2]).toMatchObject({ state: "review" });
  expect(all[0].ago).toBeGreaterThanOrEqual(0);
});
