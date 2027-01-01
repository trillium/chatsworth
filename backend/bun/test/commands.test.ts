import { expect, test } from "bun:test";
import { COMMANDS, commandFor } from "../commands.ts";

test("every way to say a command finds that command", () => {
  for (const command of COMMANDS)
    for (const say of command.say) expect(commandFor(say)?.id).toBe(command.id);
});

test("hosted on and hosted off are commands, and every command has its help category", () => {
  expect(commandFor("Hosted on.")?.id).toBe("hosted on");
  expect(commandFor("hosted off")?.id).toBe("hosted off");
  expect(COMMANDS.filter((command) => !command.category)).toEqual([]);
});

test("a full stop, a capital or a polite word changes nothing", () => {
  expect(commandFor("Go next.")?.id).toBe("next");
  expect(commandFor("Repeat last!")?.id).toBe("repeat");
});

test("a sentence that only holds a command is no command", () => {
  expect(commandFor("When does the next bus go next to the park?")).toBeUndefined();
  expect(commandFor("Tell me how a stop works")).toBeUndefined();
});
