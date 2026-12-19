// Every limit on what a person types or sends, as the worker holds it. This is the worker's own table
// (capy-worker's workers/lib/limits.js: TEXT, COUNT, BYTES, and how a text is counted), copied as it is because the window is ES modules
// with no bundler and can't require the worker's CommonJS; test/limits.js fails the day the two differ. The
// worker checks with these numbers before it signs and every device's apply checks with them, so
// a field held to them here never sends what would be refused.
// A text is counted in the unit apply counts it in: UTF-16 code units (String#length: a Latin or
// an Arabic letter is 1, most emoji 2) unless it says 'points' (code points). The window says
// what is left in that unit near the limit and how much is over past it (ui/limit.js), and never
// cuts what was typed.

// What a person types, by where they type it. max: the most, in `count`'s unit; min: the fewest
// (once trimmed); units: also at most this many UTF-16 units, for a text counted in points; line:
// one line (no control character, so no line break); lines: at most this many lines
export const TEXT = {
  // Profile: the nickname as the onboarding and Settings take it, counted in code points; a record's name is also at most 64 units (an older app allowed more)
  nickname: { min: 3, max: 24, count: 'points', units: 64, line: true },
  status: { max: 80 }, // a profile's status line
  contactName: { max: 64 }, // the name a contact's profile had, as the account keeps it
  roomName: { min: 1, max: 64, line: true }, // at creation and on a rename
  // Messages: a message's text, a caption, a thread reply, code in it is text too
  message: { min: 1, max: 4096 },
  mention: { max: 80 }, // one '@name' in a message's text
  sticker: { max: 32 }, // a sticker's name in the app's pack
  emoji: { max: 32 }, // one reaction: a flag, a keycap, a family of four
  pollQuestion: { min: 1, max: 140, line: true },
  pollOption: { min: 1, max: 60, line: true },
  // A room's polls: a message, its question and options sealed in its box
  roomPollQuestion: { min: 1, max: 300, line: true },
  roomPollOption: { min: 1, max: 100, line: true },
  meetingTitle: { min: 1, max: 120 },
  meetingDescription: { max: 2000 },
  agendaTitle: { min: 1, max: 120 },
  agendaNotes: { max: 500 },
  checkin: { max: 600, lines: 8 }, // each of Yesterday, Today and Blockers
  taskTitle: { min: 1, max: 300, line: true },
  taskOwner: { max: 64, line: true },
  taskDue: { max: 60, line: true },
  decision: { max: 300, line: true },
  // A call's shared notes: a block is one line
  noteBlock: { max: 500, line: true },
  // The canvas: the text of a shape, a sticky or a text; a comment; a checklist item
  // of a card (its labels are the canvas's own list); the problem card; a board saved to the
  // room's library. The element as a whole is at most
  // BYTES.canvasElement, which is what apply checks
  canvasText: { max: 4000 },
  canvasComment: { max: 1000 },
  canvasItem: { max: 140 },
  canvasProblem: { max: 2000 }, // an interview's problem card
  boardName: { min: 1, max: 80, line: true },
  // A line sent to every breakout group, over presence
  breakoutLine: { min: 1, max: 200, line: true },
  // Search & ask: one box, its words searched and its question asked; and the filters of
  // the Decisions and Files panels, which never leave the window
  ask: { min: 1, max: 1000 },
  filter: { max: 100 },
  // Feedback and bug reports: each field the person types
  feedback: { max: 4000 },
  // What someone adds to a report to the room's owner and admins (reports.js)
  reportNote: { max: 500 },
  // The Join field: what the window reads an invite out of (a link, a pasted line). The
  // invite itself is at most INVITE z32 characters
  join: { max: 4096 },
  // Names of things: a file's name in a message or in a room's Files, a folder's, and a
  // device's (the account's devices). A PDF presented in a call shows its name
  fileName: { min: 1, max: 200, line: true },
  deviceName: { min: 1, max: 40, line: true },
  deckName: { min: 1, max: 120 },
  // What a call's transcript and minutes hold: one utterance, its language, the minutes as
  // JSON and the model's name
  segment: { max: 2000 },
  segmentLang: { max: 8 },
  minutes: { max: 32 * 1024 },
  model: { max: 64 }
}

// How many of a thing go in one message, one record or one place
export const COUNT = {
  filesPerMessage: 10, // photos, videos and files one message shares
  mentionsPerMessage: 20, // people one message mentions
  reactionsPerMessage: 20, // different emoji one device puts on one message
  agendaItems: 30, // items of a meeting's agenda
  pollOptionsMin: 2,
  pollOptionsMax: 6, // a poll's options
  pollVoters: 32, // people one poll counts
  checklistItems: 20, // items of one card's checklist on the canvas
  noteBlocks: 200, // lines a call's notes show
  noteRecords: 300, // and blocks it keeps, removed ones included
  noteOps: 50, // blocks in one save
  noteEdits: 5000, // changes one person makes to one call's notes
  canvasElements: 10000, // elements of one board
  canvasPerAuthor: 2000, // and of them one person's
  canvasOps: 200, // elements in one live message or one save
  savedBoards: 200, // boards one person keeps in a room's library
  savedBoardElements: 1000, // elements one saved board keeps
  decisionsPerCall: 100, // decisions one person marks in one call
  pollsPerCall: 60, // poll results one call keeps
  pollsPerWriter: 40, // and of them one person's devices write
  checkinsPerMeeting: 800, // occurrences of one meeting a person has a check-in for
  talkBatches: 4096, // batches of when one person talked, in one call
  talkIntervals: 64, // times in one batch
  callSegments: 20000, // utterances of one person in one call
  callChars: 1000000, // and their characters
  personSegments: 1000000, // utterances of one person in all of a room's calls
  personChars: 100 * 1000 * 1000, // and their characters
  roomFiles: 20000, // files and folders a room's Files keeps, removed ones included
  fileVersions: 100, // versions of one file
  folderDepth: 32, // folders inside folders
  uploadFiles: 5000, // files in one upload to a room's Files
  banWriters: 16, // devices one removal from a room names
  revocations: 64, // lineages one identity's removals revoke in one base
  voicePieces: 600, // pieces of one voice message
  reportCopies: 128, // devices of the owner and admins one report is sealed to
  // A room's poll's options, a find-a-time proposal's times, the votes one person writes on
  // one ballot (changes included: its `n`), the people one ballot counts (and so its close lists),
  // and the versions of one call's minutes one person approves
  roomPollOptionsMin: 2,
  roomPollOptionsMax: 10,
  proposalSlotsMin: 2,
  proposalSlotsMax: 8,
  votesPerBallot: 100,
  ballotVoters: 4096,
  approvalVersions: 100,
  editsPerMessage: 10 // times its author edits one message
}

// Sizes in bytes (or pixels, or ms, as named). The window's file and video message limits
// come from here (files.js, gifs.js, recorder.js), so they say and hold the worker's numbers
export const BYTES = {
  block: 2 * 1024 * 1024, // one block of a room's log: apply skips a bigger one
  photo: 32 * 1024, // a profile's or a room's photo, a WebP
  photoSide: 512, // px, on each side
  // One file of an ordinary message: the most the team's machines carry for one file of a room. Over it a file is a big one.
  // What older apps sent, up to olderFile, every device still shows
  file: 10e6,
  olderFile: 100 * 1024 * 1024, // one file another app shared earlier, still shown
  // One big file, alone in its message, and one file of a room's Files. No cap of its own: the disk's free space holds them,
  // which the worker checks where they are sent, downloaded and saved. This is only the most a size can be
  // counted exactly in a number (2^53 − 1 bytes, about 9 PB)
  bigFile: Number.MAX_SAFE_INTEGER,
  clip: 10e6, // one video or voice message as recorded
  voiceMs: 5 * 60 * 1000, // ms of one voice message
  voice: 8 * 1000 * 1000, // bytes of one voice message's pieces
  // One file of a room's Files as an older app takes it: its apply skips a record
  // of a bigger file or version, which the worker counts apart so it decides every other record
  // as those apps do
  olderRoomFile: 10 * 1024 * 1024 * 1024,
  screenshot: 1024 * 1024, // a bug report's screenshot
  meeting: 64 * 1024, // characters of a meeting, a change of one occurrence or a call's agenda, as JSON
  canvasElement: 16 * 1024, // characters of one canvas element's data, as JSON
  proof: 4096, // a signature with its chain
  report: 4096, // what one report says, sealed
  // A PDF presented in a call, read on the presenter's own device by the worker (pdf.js). Only the pictures of its pages
  // leave the device
  deckFile: 512 * 1024 * 1024
}

// The length of `text` in `count`'s unit ('units', the default, or 'points')
export function lengthOf(text, count = 'units') {
  if (typeof text !== 'string') return 0
  if (count !== 'points') return text.length
  let points = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    // a high surrogate followed by a low one is one code point
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) i++
    }
    points++
  }
  return points
}

// How much of `limit` (a TEXT entry) `text` uses: { left, over }, in the limit's unit. left is
// what may still be typed (0 at the limit), over how much is past it (0 when it fits). A text
// counted in points that also has a units cap is held to both: what is left is the smaller
export function measure(text, limit) {
  const value = typeof text === 'string' ? text : ''
  let left = limit.max - lengthOf(value, limit.count)
  if (limit.units !== undefined) left = Math.min(left, limit.units - value.length)
  return { left: Math.max(0, left), over: Math.max(0, -left) }
}

const CONTROL = /[\u0000-\u001f\u007f]/
const LINE_CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f]/

// Whether `text` keeps to `limit` as apply reads it: a string, at most max (and units) long, at
// least min long once trimmed, one line when it says so (no control character), at most `lines`
// lines when it says so (no control character but the line break)
export function fits(text, limit) {
  if (typeof text !== 'string') return false
  if (measure(text, limit).over > 0) return false
  if (limit.min !== undefined && lengthOf(text.trim(), limit.count) < limit.min) return false
  if (limit.line && CONTROL.test(text)) return false
  if (limit.lines !== undefined) {
    if (LINE_CONTROL.test(text) || text.split('\n').length > limit.lines) return false
  }
  return true
}
