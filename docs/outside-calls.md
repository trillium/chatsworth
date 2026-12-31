# Calls that another app holds

An app that can hold a voice call can give this page's rules to it. The app keeps the microphone and the speaker. The
page's server hears, speaks, and decides everything else: commands, clicks, drafts, parts, notes and which brain answers.
The app's own agent, the **first mate**, is one of those brains.

Every page that is open joins the call by itself, on any device, and shows it live. Its buttons act on that call. It opens
no microphone and plays no voice, a page that opens partway is told what already happened, and closing one ends nothing.

## The connection

The app opens a WebSocket to `/outside` on the page's address, for one call. Closing it hangs up. A web page can't open
it: a connection that names an origin is refused. Anyone on your network who can open the page can also hold a call.

Sound goes both ways as binary messages, 16-bit mono: 16 kHz from the app, 24 kHz to it. The rest is JSON. `FromApp` and
`ToApp` in `contract/messages.ts` hold the exact types.

| From the app | What it says                                                                                                      |
| ------------ | ----------------------------------------------------------------------------------------------------------------- |
| `start`      | first, once                                                                                                       |
| `result`     | what came of the `work` with this `id`. `outcome` is `answered`, `failed` or `slow`; `speak` false keeps it quiet |
| `earlier`    | the answer to a request that was `slow` before                                                                    |

| To the app      | What it says                                                                                        |
| --------------- | --------------------------------------------------------------------------------------------------- |
| `ready`         | the call is on. `filter` false asks for the microphone as it is, since a filter can wipe out clicks |
| `heard`, `said` | your words, and what is read out                                                                    |
| `cut`           | stop what is playing                                                                                |
| `work`          | a request for the first mate, under an `id`                                                         |
| `end`           | you hung up here                                                                                    |

An app should pass over a message that it does not know.

## How such a call begins

Such a call begins with your picks, as made on any page: who answers and its model, whether your words count all the time or
only by clicks, the boost for sounds, the voices and the instructions. The server keeps them in `data/picks.json`. Until you
pick who answers, an app's call asks the first mate.

Set `"warm": true` in the settings if your app gives up on a call that takes long to begin: the speech program then starts
with the page, and not with the first call.

## The first mate

A request goes out as soon as you said it, also while an earlier one is still open. An answer waits until neither you nor
the voice is talking. It is read in parts, like any reply, and "stop" drops the ones still to come. "Switch to first mate"
and "switch to Claude" change who answers, within the call.
