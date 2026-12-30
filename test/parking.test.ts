import { expect, test } from "bun:test";
import { makeParking } from "../src/server/parking.ts";

const chat = () => {
  const one = {
    open: true,
    close() {
      one.open = false;
    },
  };
  return one;
};

test("a chat waits for its page, once, and is closed when nobody comes", async () => {
  const parking = makeParking<ReturnType<typeof chat>>(20);
  const [first, second] = [chat(), chat()];
  parking.leave("a", first);
  expect(parking.take("b")).toBeUndefined();
  expect(parking.take("a")).toBe(first);
  expect(parking.take("a")).toBeUndefined();
  parking.leave("a", first);
  parking.leave("a", second);
  expect(first.open).toBe(false);
  await Bun.sleep(40);
  expect(second.open).toBe(false);
  expect(parking.take("a")).toBeUndefined();
});
