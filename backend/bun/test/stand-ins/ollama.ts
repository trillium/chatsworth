// A stand-in for Ollama, for tests: it answers a chat as the test says, and keeps what it was asked.

/** What the page sends to /api/chat, as far as a test reads it. */
export type Asked = {
  model: string;
  messages: { role: string; content: string; tool_name?: string }[];
  tools?: { function: { name: string } }[];
};
type Answered = { content?: string; calls?: [name: string, args: object][]; error?: string };

/** A model that does the work: it files each thing said, and lists the topics when asked what there is. */
export function filing({ messages }: Asked): Answered {
  const last = messages.at(-1);
  if (last?.role === "tool") return { content: "" }; // like many models, it adds nothing after its calls
  const text = last?.content ?? "";
  if (/what do i have/i.test(text)) return { calls: [["topics", {}]] };
  return { calls: [["record", { text, topic: /cat/i.test(text) ? "cats" : "inbox" }]] };
}

export function standInOllama(answer: (asked: Asked) => Answered | Promise<Answered> = filing) {
  const asked: Asked[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      if (new URL(request.url).pathname === "/api/tags")
        return Response.json({ models: [{ name: "stand-in", size: 1 }] });
      if (new URL(request.url).pathname === "/api/ps") return Response.json({ models: [] });
      const body = (await request.json()) as Asked;
      if (!body.messages.length) return Response.json({ done: true }); // only loads the model
      asked.push(body);
      const { content = "", calls = [], error } = await answer(body);
      if (error) return Response.json({ error }, { status: 400 });
      const tool_calls = calls.map(([name, args], index) => ({
        type: "function",
        function: { index, name, arguments: args },
      }));
      return Response.json({
        message: { role: "assistant", content, ...(calls.length ? { tool_calls } : {}) },
        done: true,
        prompt_eval_count: 40,
        eval_count: 8,
      });
    },
  });
  return { url: `http://127.0.0.1:${server.port}`, asked, stop: () => server.stop(true) };
}
