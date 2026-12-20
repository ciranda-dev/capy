# Capy for AI tools

An AI tool on your computer, such as Claude Code, can read the Capy rooms you share with it: their messages, call
transcripts, minutes, decisions and tasks. It reads them through an MCP server inside Capy's own app. It can never write
to a room, and it never sees a room you did not share.

## Share a room

Every room starts off. To share one, open the room's menu in the sidebar (right-click it), choose **AI tools…** and turn
on **Let AI tools read this room**. A secure room can't be shared.

Sharing is for this computer only: your other devices share nothing, and the others in the room are not told. What they
say is theirs too, so share a room only with a tool they would agree to.

## Connect an AI tool

**Settings → Privacy & security → AI tools** shows the exact command for your computer, with a Copy button. On macOS it
reads:

```sh
claude mcp add capy -- /Applications/Capy.app/Contents/MacOS/Capy --mcp
```

On Windows the command is the app execution alias Capy installs, `%LOCALAPPDATA%\Microsoft\WindowsApps\capy.exe`, since
the folder the app itself lives in can't be started by other apps and changes with each version.

Add `--scope user` to have Capy in every project. Any other MCP client that starts a server over stdio takes the same
two things, Capy's binary as the command and `--mcp` as its argument:

```json
{
  "mcpServers": {
    "capy": { "command": "/Applications/Capy.app/Contents/MacOS/Capy", "args": ["--mcp"] }
  }
}
```

Capy has to be open, with at least one room shared. Otherwise the server says so and stops.

## See and stop access

**Settings → Privacy & security → AI tools** lists the rooms you share, the AI tools reading now and their last reads.
**Stop sharing** turns one room off; **Stop sharing every room** turns them all off and disconnects every tool at once.
A room you leave or erase stops being shared, so joining it again shares nothing.

## How it works

The running Capy listens on a private local channel (a socket in your Capy folder that only you can open, or a named
pipe on Windows) while at least one room is shared, and nowhere else: nothing goes to the network. Each time it starts
listening it makes a new token and writes it in a file only you can read. `Capy --mcp` reads that token, says it first,
then joins the AI tool's stdin and stdout to the channel. A client that doesn't say the token is cut off. Any program
that runs on this computer as you could read the same file, so share rooms only while you use them. Lock Capy does not
stop it: a tool you connected still reads the rooms you share while Capy is locked.

## Tools

Every tool only reads. Times are ISO 8601; `moment` is the time into a call, such as `12:05`.

| Tool             | Arguments                    | Answer                                                                                         |
| ---------------- | ---------------------------- | ---------------------------------------------------------------------------------------------- |
| `list_rooms`     | none                         | `{ rooms: [{ roomId, name }] }`                                                                |
| `search`         | `query`, `roomId` (optional) | `{ results: [{ roomId, room, kind, at, from, text, messageId \| callId, moment }], more }`     |
| `list_calls`     | `roomId`                     | `{ calls: [{ callId, title, startedAt, endedAt, people }] }`                                   |
| `get_call_notes` | `roomId`, `callId`           | `{ callId, startedAt, endedAt, people, minutes, decisions, tasks, transcript, transcriptCut }` |
| `list_decisions` | `roomId`                     | `{ decisions: [{ callId, call, at, moment, by, text }] }`                                      |
| `list_tasks`     | `roomId`, `open` (optional)  | `{ tasks: [{ title, owner, due, done, callId }] }`                                             |

`search` finds every word of the query, in any case and accent, newest first; `kind` is `message`, `transcript`,
`minutes` or `decision`, and `text` is a snippet around the match. In `get_call_notes`, `minutes` is `null` until
someone made them; Capy's on-device AI writes them, and `approvedBy` names the people who approved them. The transcript
holds a call's first 2,000 lines.

An error is a tool result with `isError` and a sentence that says what to change, such as using a `roomId` from
`list_rooms`.
