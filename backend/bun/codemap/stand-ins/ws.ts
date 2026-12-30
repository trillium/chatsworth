// ws, taking note of each address that the page opens a socket to.
import type { ClientRequestArgs } from "node:http";
import WebSocket, { type ClientOptions, WebSocketServer } from "ws";
import { ask } from "../programs.ts";

export { WebSocketServer };
export default class Watched extends WebSocket {
  constructor(address: string | URL, options?: ClientOptions | ClientRequestArgs) {
    super(address, options);
    const answer = ask(new URL(address), "opened a socket at");
    this.once("open", () => answer("answered"));
    this.once("error", (error) => answer(`broke off: ${error.message}`, true));
  }
}
