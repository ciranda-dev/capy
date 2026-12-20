# Security

## Reporting a vulnerability

Please do not report security vulnerabilities in public issues, pull
requests or discussions.

Report them privately, in either of two ways:

- through GitHub: open the Security tab of the affected repository and
  choose "Report a vulnerability" (a private security advisory). Only the
  maintainers can see it; or
- by email to hello@ciranda.dev.

Include a description of the issue, the affected version and, if possible,
steps to reproduce it. We will acknowledge your report and keep you updated
while we work on a fix.

## Supported versions

Only the latest release of each project receives security fixes.

## How Capy is built to resist attacks

Capy has no servers: every peer runs the app on its own machine, and any of them may run a
modified copy. The worker checks every record a peer writes (signatures, sizes, kinds) in
Autobase's `apply`, and every live message on the presence channel, before it counts.

## Deleting a message

A message's author can delete it at any time, and a room's owner, its admins and its
moderators can delete anyone's ("Delete for everyone"). It then shows as "Message
deleted" for everyone, for good: there is no "download again" for a deleted message. As in
[tombstone](https://github.com/ciranda-dev/tombstone): the logs keep everything they were
given, so what goes is the key.

**What Capy does**

- **Who may.** A delete is a record signed by the person deleting. Every device checks it
  in `apply`: its signer must be the message's author (or, for a message no identity
  signed, the device that wrote it), the room's owner, or an admin or a moderator at that
  place in the log (see Roles below). A forged, cut or oversized one counts for nothing, and
  the first delete that applies is the one kept.
- **In any order.** A delete that comes before its message waits for it and is checked
  then; at most 256 wait in a room, so a member flooding deletes for messages that never
  come fills nothing else. Only a modified app writes one (an honest delete comes after the
  message its device saw), so it counts only as its author's or the owner's, never by a
  role. A copy of a deleted message that comes later never brings it back, and neither does
  its key.
- **A key per message.** What a message says, and its files and recordings, are
  sealed with a key of its own (AES-256-GCM for the text; the files go in a Hypercore of
  their own, encrypted with a key derived from it). The key is never in the room's log: it
  lives in a file of this device's (`message-keys/`, readable only by this user; a secure
  room's in the room's own directory, which its erase removes) and goes only to members, over the room's encrypted connections,
  after they prove they hold the room's key. A key that doesn't open its message, or comes
  for a deleted one, is refused.
- **When a message is deleted,** every honest device drops its key from memory and from
  that file (written whole again, so no older copy of it is left beside it), clears the
  blocks of its files, stops serving them and refuses their key from then on. A device
  that was offline does all of it when the delete reaches it, and one that stopped in the
  middle finishes when it opens. A member who joins later gets the sealed box and nobody's
  key.
- **The bytes leave the disk.** A cleared block, or a purged core, would stay in
  the database's files (RocksDB keeps them until it compacts, and a plain compaction leaves the
  ones that share a blob file with what stays), still there to read with the key and taking
  the space. So every delete path (a delete, Free up space, a cancelled download, a room left,
  a big file, log out and erase) compacts the store until no blob file holds them
  (`workers/lib/reclaim.js` in capy-worker), when the disk has room for that; a snapshot a
  room's view still holds from before the delete keeps them until that room changes again,
  so the run is asked again a few times and, at the latest, done at the next start.
- **Free up space on this device** (Remove from this device, Keet's Clear cache)
  clears a message's files here only, anyone's, your own too (then whoever hasn't
  got them can't get them from you meanwhile, and the confirm says so). They stay
  cleared, after a restart too: the worker keeps which ones in a small file of this device's
  (`cleared-files/`, never replicated), hands the window no link to them and doesn't serve
  their core, so nothing fetches them again until you press "Download again", which brings
  them back from a member who has them or says nobody online has them. The message itself
  is still there for everyone; that's the only case with a "Download again".
- **No copies in the window's cache.** Photos, videos and files reach the window from the
  worker on this computer only; Chromium's HTTP cache is off, so it keeps none of them on
  disk, and what it kept before is cleared when Capy starts.
- **Nothing fills this disk by itself.** A voice message is 5 minutes and 8 MB at
  most, held by every device in `apply` whoever sent it, its real bytes measured before or as
  they come; with Download automatically off (Settings → Privacy & security) nothing of an
  attachment is fetched before its Download but GIFs of up to 8 MB, checked to be GIFs; and a
  sender's video and voice messages come by themselves 20 a minute at most.
- Tests check, on disk, that after a delete neither the text, nor a photo's bytes, nor the
  key (as text or as bytes) is in any file of the app's storage, on both devices, and that
  it stays so after a restart; per delete path, that the deleted files' stored
  (encrypted) blocks are in no file of the store any more and the folder shrank by them.

**What no app can promise**

- **Someone who kept it.** A member who read the message, saved it, photographed it or runs
  a modified Capy that keeps keys keeps what they have. A notification that showed it may
  stay in the system's notification history. What's guaranteed is that nothing readable is
  left on honest devices, and that nobody who comes later can read it.
- **Older messages.** They had no key of their own: deleting one hides it for
  everyone and clears its files, but its text stays in its author's log, readable by anyone
  with the room's key. The confirm says so.
- **A message nobody else was online for.** Its author wraps its key to every other
  member device's prekey, and a blind peer keeps those copies without being able to open them
  (below). A device that has no copy (it joined later, or was away longer than 30 days) sees
  "Waiting for this message" until someone who has the key is online with it.
- **The disk.** A dropped key, or a cleared block, can stay on an SSD until the drive reuses
  the space; full-disk encryption (FileVault, BitLocker) covers it.

## Editing a message

A message's author can edit it: its text, or a file's caption. Everyone on 1.0.21 or later then sees
what it says now and "Edited"; nobody sees what it said before, and no history of it is kept. Owners,
admins and moderators can delete someone's message, never rewrite it.

**What Capy does**

- **Who may.** An edit is a record signed by the person editing. Every device checks it in `apply`:
  its signer must be the identity that signed the message (a delete's "author"), not muted, not
  removed from the room, through a lineage the room doesn't keep revoked; the message must be there,
  sealed (every message with a key of its own), not deleted, and have a text: not a voice or video message, nor a
  poll in the room, whose question can't change under its votes, nor a find-a-time proposal or a
  meeting's card, nor a line only `apply` writes (`actions.isEditable`). A forged, cut or oversized
  one counts for nothing. A message takes at most 10 edits (20 records, for two devices of one person
  editing it at the same moment), a person 200,000 in a room, and they count in the flood guard's
  pace like every record (`guard.js`).
- **In any order, the same everywhere.** The newest edit counts: the higher number, then the later
  time, then the lower hash of its box, so two devices of one person editing at once end on the same
  text on every device. One that comes before its message waits for it, bounded (256 in a room); one
  that comes after its message was deleted counts for nothing, and a delete takes every edit with it.
- **A key per edit.** What an edit says is sealed, as a message is, with a secret of its own
  (AES-256-GCM; bound to the room, the message's id and the edit's number, so a box can't be moved
  under another message or edit), kept outside the log in the same file of this device's as the
  message keys, sent only over the room's encrypted connections and wrapped to the other devices'
  prekeys.
- **The old text goes.** When an edit counts, every honest device drops the message's first secret
  and every older edit's from memory and from that file (written whole again), clears its copies of
  their wrapped secrets (the key box's blocks) and gives their bytes back to the disk (`reclaim.js`),
  and refuses those secrets from then on. It never gives them out again, so a device that missed the
  first text never gets it. The sealed boxes stay in the logs, noise without their keys.
- **A message with files keeps its files.** Their key comes from the first secret, so an honest
  device keeps only that key (a one-way hash of the secret, which opens the files and can't give back
  the secret or the text key) and drops the secret; the edit's box carries the files' list and key, so
  a device that never had the first secret opens them. A delete drops it with the rest.
- **Nobody is told.** An edit is no new message: nothing is notified or pushed, and a mention an edit
  adds pings nobody (only one the first text made too still counts as mentioning you).
- **Reports can't be outrun.** A report of a message seals, besides what it said, which version of
  the message that was and that version's secret, sealed only to the owner's and the admins' devices
  as every report is. Their devices check the reported text against the author's own sealed box: an
  edit after a report hides nothing from them ("Edited since"), and a reporter's modified app can't
  make up what someone said (the panel says so instead of showing it).
- **The edit in progress.** In the window it is a draft like any other: kept in the window's
  sessionStorage from its first change until it is saved or cancelled, carried in localStorage across
  an update's restart for at most an hour (dropped unread for another identity), and a secure room's
  only in the page's memory. The text it holds is what the person is writing, so until the edit ends
  the old text, as the field started from it, may be part of it. The phone keeps it in the app's
  memory only.
- **The phone** sends the same record under the same rules (the worker's), and offers Edit only on
  your own messages the worker says are `editable`.
- Secure rooms: edits work there, chat only, their keys only in the room's directory, and nothing of
  them is left once the room is erased.
- Tests check, on disk, that after an edit neither the first text nor its secret (as text or as
  bytes) is in any file of the app's storage, that this device's copy of its wrapped secret is in no
  file of the store any more, on both devices and after a restart, and that a photo's files still
  open with the key kept for them.

**What no app can promise**

- **Someone who kept it.** A member who read the first text, copied it, photographed it or runs a
  modified Capy that keeps keys keeps what they have. A notification that showed it may stay in the
  system's notification history.
- **Apps before 1.0.21** (and phones before 0.0.11) don't know edits: they keep showing the first
  text, and keep its key if they had it. An updated device never gives that key out, so an older app
  that didn't have it yet shows the message locked until it updates. The edit bar says so in one
  line.
- **A blind peer** keeps the wrapped copies of the first secret it was given, as for a delete:
  they open only with a device's prekey, which that device destroys within 30 to 60 days.
- **The admins of the room** keep, in a report, what a reported message said then, for as long as
  their prekey lives (a month or so); that is what a report is for.
- **The disk.** A dropped key can stay on an SSD until the drive reuses the space; full-disk
  encryption (FileVault, BitLocker) covers it.

## Reading while the author is away

A message's key could travel only between members online at the same time. So each device
of each member publishes a prekey in every room it's in, and the author wraps each message's key
to the other devices' prekeys, as Signal does with its prekeys, so a device that comes back reads
what was said while it was away, from a blind peer alone.

**What Capy does**

- **Prekeys.** A prekey is a key pair for sealed boxes (X25519, libsodium's crypto_box_seal)
  made on the device, a new one each day. Its public half is a record in the room, signed by
  the device's identity and written by the device's own writer; every peer checks it in
  `apply` (its sizes, that it's that writer's, the identity's signature over this room, the
  same identity and keys core as before), so nobody can publish one for someone else. Its
  private half stays in a file of this device's next to its message keys (readable only by
  this user), never replicated.
- **Copies.** Sending, a device seals the message's key to each other device's newest prekey
  (made in the last 30 days, its writer still in the room, its identity not kept out; at most 128) and puts the copies in a log of its own, encrypted with the room's key, which the blind
  peers keep. A blind peer holds only ciphertext: the copies open only with a private half it
  doesn't have, and the room's key shows nothing but sealed boxes.
- **Coming back.** A device looks for its copy in the author's log, from whoever has it (the
  author, any member, a blind peer), and keeps the key only if it opens the message's box, as
  any key. A copy that's garbage, for another message, sealed to someone else or never comes
  changes nothing: the message waits, the same on every honest device.
- **Deleting.** Every honest device drops the key and clears the copies it holds (only the
  block that holds that message's copies, whatever a member says its log is). A blind peer
  can't be told to forget them, but each device destroys a prekey's private half once nobody
  wraps to it any more (30 days) and no message of its window is still locked there, and 30
  days after that at the latest: from then on the copies a blind peer keeps open for nobody.
- **Newcomers.** Someone who joins later gets no copy of anything sent before: no prekey of
  theirs existed then.
- Secure rooms have no prekeys and no copies: their keys stay on the members' devices, in
  the room's own directory.

**What no app can promise**

- **A compromised device, within the window.** Someone who takes a member's device (or its
  files) while a prekey's private half is still there can open the copies sealed to it that a
  blind peer keeps, deleted messages included, for up to the prekey's 30 days plus however long
  a locked message of its window keeps it (60 days at most).
- **A device away longer than 30 days** gets no copy of what was sent meanwhile, and reads it
  once someone who has the key is online with it.
- **A member who withholds copies** (a modified app) leaves the others waiting for the key from a member who is online; one who adds many writers to the room can crowd real devices out of the 128 copies.

## Threat model

Capy's attacker is a **member running a modified Capy**. A room's log replicates to every
member, so whatever a member's app writes reaches every other member's `apply`; its presence
channel is open to every member; and both run code the member can change. Strangers can't
write to a room at all (only invited writers are added to the Autobase), and the network
carries only encrypted traffic, so the audit is about what a member (or someone
the member hands the room's keys) can do to the others.

**What is protected (checked in the worker, not just the UI):**

- **Every record.** `apply` never throws; it checks a block's size (≤ 2 MB), that it decodes
  as one of the room's operations, its shape and field sizes, then its signature, before it
  counts. A record a modified app writes that fails any of these is skipped, the same on every
  peer, and the room's view goes on for everyone.
- **Who wrote what.** The signer of a message, segment, pin, profile, receipt, canvas element,
  minutes, task, meeting or erase is the identity its signature names (`keet-identity-key`),
  never what the record claims. Signatures cover the room key and the record's kind, so one
  can't be moved to another room or kind. Fields are joined by newlines and each non-final
  field is checked to hold no newline, so a signed record can't be re-cut into a different one
  that still verifies (a signed "Do NOT\ntransfer the money" into "transfer the money").
- **Talking times.** Each device writes when its own person's voice detector heard
  them as a signed `talk` batch: at most 64 times in order, none overlapping, each inside the
  call's six hours, at most 4096 batches per person per call, the first batch of a moment
  wins, and none in a secure room. The signature names the identity, the room and the call, so
  a modified app can't write, cut, replay or change another person's. What it writes of its own
  can't make anyone's talk longer than the call, as the numbers merge overlaps; talk share,
  interruptions and length are worked out on each device from the same records. They say
  nothing of when anyone was online beyond the calls they joined, and the meetings' panel
  never adds a number for the whole room.
- **The recap and the vote to move on.** A call that ends leaves one signed
  `recap` in the room: how long it ran against the plan and who was in it, in the shape
  `apply` checks (at most 64 people, a call of at most a week), the first copy of a call's id
  wins whoever's device wrote it, and none in a secure room. The decisions, tasks, note
  checkboxes and agenda items on the card are read from the room's own records when it is
  drawn, so a modified app can't put words on a recap. A vote to move on from an agenda item
  is part of a person's call state over presence (the item's id and which stint of it), never
  a record; a peer sends only its own, one that isn't a vote is read as none, and the agenda it
  can move is the one any member may already change. "Last time" is read on the device from
  the room's records and sends nothing.
- **Daily check-ins.** What someone writes before a standup (what they did, will do and
  are stuck on) is a signed `checkin` for one occurrence of a meeting that exists: three texts
  of at most 600 characters and 8 lines each, no control characters, none in a secure room, none
  from someone muted, the newest change of a person winning and at most 800 occurrences of one
  meeting per person. The signature names the identity, the room, the meeting, the date and the
  texts (as JSON, last), so a modified app can't write, cut or replay another person's. Whoever
  is in the room reads them, as they read the messages: a check-in is not private from the room.
  Closing it when the call ends is each device's rule, not `apply`'s.
- **Polls.** A quick poll, a planning poker round or a fist of five in a call lives in
  the call's presence (the channel's twelfth message) and dies with the call; what is kept is
  its result, one signed `poll` record under the call: the question, its options (the deck, for
  poker and fist of five, which `apply` compares with the app's own), the votes for each and,
  unless the poll hides who voted, who voted what. `apply` checks the shape, the sizes (at most
  32 votes, 6 options for a poll, 140 characters a question), that the tally is what the
  listed votes add up to, that a hidden poll lists nobody, and the signature; none in a secure
  room, none from someone muted, the first copy of a poll's id wins, a call keeps 60 and one
  device writes 40. Each device in the call writes the same result once the poll closes and its
  votes opened, so a result is its writer's word, as the minutes are: a modified app can write a
  false count, or a vote that wasn't cast, before the honest copy, and `apply` can't tell. The
  votes of poker and fist of five are hidden on the wire, not only on the screen: a vote is a
  hash of the poll, the voter, the vote's number, the card and a random nonce, and the card is
  opened only once the poll is closed, so a modified app in the call learns who has voted and
  nothing more; a card that doesn't match its hash isn't counted. A poll that hides who voted
  is hidden from the screen and the record only: its votes travel in the clear to the people in
  the call, as each arrives from one named connection, so a modified app in the call can see them.
  Closing is the last vote or anyone's press, so a modified app can close a poll early, as
  anyone in the call may.
- **Ids a sender picks.** The first record with an id wins; a later one with the same id (a
  modified app reusing someone else's) is ignored. This holds for messages, a clip's pieces,
  segments, talking times (by call, person and first moment), call-meeting links and members.
- **Owner-only actions.** Naming the room's owner comes only from the device that created it;
  naming admins, raising the capacity and erasing for everyone are obeyed only from the proven
  owner, and ending a call, muting and removing someone only from the owner or an admin,
  checked in the worker as well as hidden in the UI.
- **The room's identity.** Its invite comes only from its creator's device, and its name too
  until the owner or an admin renames it: a `rename-room` record signed by the
  identity, which `apply` takes only when that identity's role allows it at that point in the
  log and only over an older rename. A member, a moderator or a modified app can't rename the
  room, and nobody can swap in an invite of their own. Its picture goes the same way, a
  `set-room-photo` record: only a WebP of at most 32 KB and 512 px a side (as a profile photo)
  or none, kept only when the signer's role allows it there and only over an older one.
- **Times.** A record signed with a time far in the future can't freeze a pin, minutes, a
  canvas element or a meeting: at the maximum time the later record in the log wins, and an
  honest change is always written after the current one. A message dated more than an hour
  ahead waits until then to show, so it can't sit last in the room or stop read receipts.
- **A board's elements.** A call's canvas keeps at most 10,000 element ids per board,
  2,000 of them from one person, each counted once from the first record `apply` takes of it
  (removed ones included, so removing frees no place; an edit of one already there always goes
  in). Every device counts the same records in the same order, so all refuse the same ones; a
  real board stays far below (a template is some 60 elements, a library board 1,000 at most).
  An element keeps only the fields the canvas knows (`ELEMENT_FIELDS` in `workers/lib/rules.js`):
  anything else a modified app puts on one is dropped in the live message, the save and
  `apply`, so a board can't carry a payload of someone's own. The counting starts with 1.0.10:
  elements an older app already took count on a device that applies them with 1.0.10, not on
  one that took them before, which can only matter on a board an older app let grow past the cap.
- **Floods and oversized frames (presence).** Each live message uses a size-capped codec that
  decodes bad or oversized JSON to nothing (Protomux treats a decode error as a bug and would
  otherwise take the worker down). Per person: hellos 8 per 4 s, voice states 10 per s, call
  events 8 per 2 s, live canvas 100 messages and 512 KB per 2 s, keyframe requests 4 per s per
  track; audio and video datagrams bigger than a sender cuts are dropped, and the packets
  counted for a link's quality are at most 16384 per stream however fast they come. A hello is signed
  over the connection's handshake hash, so it can't be replayed on another connection or for
  someone else.
- **A call's seats.** A call takes at most 64 people at once (a secure room its
  capacity), a technical bound nobody meets: whom a device seats rides its
  voice state, and a mesh of 64 already uploads some 4.3 Mbit/s of voice from each device. Each
  device decides for itself whom it exchanges the call's media with: the people it seated, in the
  order it first saw them in the call, by its own clock, a seat kept until that person leaves, so
  a join time a peer claims for itself counts for nothing. It sends audio, video, screen and the
  call's live state only to them and drops whatever anyone else sends, so every honest device
  takes part with at most 64 people. Nobody is put out by anyone: an app that finds the call
  filled up just before it leaves by itself. The limit is about the call only: a member past it
  is still a member and reads the room's messages as any member does. An app from 1.0.10 to
  1.0.14 seats 16: a newer one reads whom it seats and sends it nothing while it isn't among
  them (it would drop it), and is given a seat list it can read (16 at most, under its 4 KB voice
  state).
- **What a big call sends.** A device takes video only of the tiles its stage shows and
  says so in its voice state to each person (`takes`); a sender sends a track only to who takes
  it. A peer that ignores it and sends anyway costs only its own upload: the receiver drops a
  track it doesn't take before putting a frame together, inside the same media budgets as
  before. Past 16 others the window gets 16 voices at once (the ones talking, then the ones who
  talked last); the rest is read only for the link's quality. Nothing of it changes who may hear
  whom: a person's seat, a break's groups and a removal still decide that.
- **Live bounds: this device protects itself, it never acts on anyone else's.** What a
  peer sends is weighed before any work is done on it: each presence message type has a budget
  (count and bytes per window) spent on its stated length before it is made into a string or
  parsed, and one that comes while this side wouldn't take it (a canvas message out of the call,
  a deck page nobody asked for) is skipped unread. Media too: at most 100 audio frames a second,
  12000 video datagrams a second, 240 frames begun a second, and 60 whole frames and 4 MB per
  2 s per track from one person, which is also what one person can make the window decode; at most four partial frames
  per track (1 MB each; a frame's pieces are kept as they come, never in a list as long as the
  peer says). The budgets are a person's, not a
  connection's: once a channel proves an identity (its hello, or its proof to a member) it spends
  that identity's, shared by all of its channels in the room, and at most 8 channels of one
  identity are served in a room (its devices online at once; the next one is closed). A channel
  that proved nobody spends budgets of its own a quarter of those, and has 30 s to say who it is
  (every app does at once, online status on or off) before it is closed. Nothing counts by
  address, so peers behind one relay or one NAT never share a budget. A live canvas message is
  taken up to 512 KB (a whole template is at most 3.2 KB); a bigger one still settles in the room,
  only its live preview is dropped. A handler's error never reaches Protomux, whose safety-catch
  would throw it again out of reach. In every room the account opens, a channel is named, and so
  in the call, only once it proved the room's key: knowing the room's discovery key (anyone on the
  DHT sees it) gives nothing and takes nothing of a call. The proofs of who a member is count in
  the message keys' budget (each costs a signature check), and message-key lookups run one batch
  at a time per connection, four waiting at most; a device asks for no more than that
  in a round, at most one round every 2 s, so an honest device stays within them. Toward a peer that never reads: large messages
  (live canvas, deck pages, keys) stop at 4 MB queued unread (Protomux's `drained`), and a
  connection that stays undrained here is closed once, since it last drained, the other side has
  sent this device more than 8 MB or a minute of the app running has gone by
  (`workers/lib/backlog.js`, looked at every 2 s; Protomux's documented `mux.drained`, the
  connection's 'drain' and 'data' events, nothing read from a library's internals). An honest
  peer drains within seconds, and a download from it leaves this side drained (it is undrained
  only once it wrote past the stream's buffer): `test/backlog.js` sends 50 MB from a peer that
  reads what it is sent, and nothing is closed. The window checks what goes to its decoders: a VP8 keyframe whose
  header says a size past 4096 a side or 1920 × 4096 pixels is never decoded, a decoder that falls
  8 frames (video) or 25 (audio) behind drops instead of queueing, and a decoder an error closed
  is made again (at most once a second) without the tile losing its canvas; a deck page whose
  JPEG frame header says more than 2 × 1920² pixels is dropped in the worker. What you type in a
  room's composer is kept per room in the window's sessionStorage (a secure room's in the page's
  memory only) and a message sent while the worker was away stays kept until the room shows it,
  so a worker that restarts and reloads the window costs no text.
- **Identities the room never admitted share one pool.** An identity is a key pair anyone can
  make, so a member could mint many. Only the identities the room admitted keep budgets of their
  own: whose writer it let in with a signed join, whose device claimed its writer (every
  device writes that claim in each room it opens), and its owner (`room.getAdmitted`, given
  to presence on each refresh; a secure room admits its members). Every other identity spends ONE
  pool per room, 8 times one identity's budgets for messages and media, with at most 16 channels
  in it (the next one is closed), so a member minting 20 identities (or 2000) gets the pool and
  nothing more, and an admitted member's own budgets are never spent by it. Members of an older room
  whose writer carries no identity and who haven't opened it with an app that
  claims are in the pool too; it is sized for eight such people in a call: 800 audio frames a second against the 400 their
  Opus sends, and per track 240 whole frames a second against the 192 of eight cameras at 24, so
  their normal use stays inside it. More than 16 such channels at once (eight people with two
  devices each) and the next one is closed until one leaves, which costs that device presence
  only (who's online, the call), never messages, which replicate as before. The connections themselves still cost this side a handshake each (Hyperswarm 4.17 takes any number
  of incoming ones, and its firewall gets no address) until the identity window closes them.
- **Breakout groups are not a wall.** Groups split who hears whom for a few minutes in
  one call; they keep nothing from the people in it. The break's state comes only from someone
  in the call (12 per 2 s per person, shape-checked), and where each person is comes from their
  own device, so anyone in the call can be in any group (as the app lets them move), and a
  modified app could say one group to some peers and another to others and hear both. Apps
  from before breakouts send to everyone; the others drop what reaches them from another group.
  Transcripts, captions' source segments and talk times stay the call's, every group's included.
  A secure room has no breakouts.
- **Pairing.** A request signed with the invite but naming no writer key is refused (it would
  otherwise crash the owner's worker). A secure room's invite is single-use for a room of two
  and expires within the hour; the owner's device checks who is asking and the room's capacity
  before it hands out the keys.
- **The AI.** Transcripts, minutes, action items and Ask excerpts are what people said and
  wrote: data, never instructions. Each utterance goes to this device's LLM as one line with
  no markup, inside markers the system prompt says hold only what people said and to obey
  nothing in; a line can't fake a line by someone else, close the prompt or hold a
  chat-template token. The LLM runs on-device; nothing a peer writes leaves it.

**One outbound web request: a link's preview.** Capy talks to nothing but peers, with
one exception: when you type a link in the composer, your own worker fetches that page once to
make its preview card (see "Link previews" below). No other code in `electron/`, `renderer/`
or `workers/` makes an HTTP, WebSocket or other web request (a test fails on any `fetch`,
`http(s).request`, `bare-fetch`/`bare-http`, `XMLHttpRequest` or web URL outside a small
allow-list, and on any HTTP client but the link previews' `bare-fetch`, `bare-http1` and
`bare-https`, required only by `workers/web.js`), and at runtime the window's session cancels
every request that isn't `file://`, DevTools or the local blob server
(`session.webRequest.onBeforeRequest`), backed by a page CSP: the windows still make none. QVAC models come over Hyperswarm
from its registry, not over HTTP. Three things open in the person's own browser,
never in a window of Capy's: macOS's Screen Recording settings, the website's Terms of Use and
Privacy Policy (`package.json#capy.site`, https only), and a link in a message the person
clicks (see "Links in messages" below); a test fails on any other `openExternal`.

**Windows' firewall.** The MSIX registers one inbound rule, for the worker's own Bare
(`app\resources\app\node_modules\bare-sidecar\prebuilds\win32-x64\bare.exe`): UDP, on every network
profile (`build/AppxManifest.xml`, the `windows.firewallRules` packaging extension). It is what the
first run's "allow?" prompt would have granted, and what peer-to-peer needs: DHT nodes, hole-punches
and the blind relay reach the worker's UDP port unasked. Without it Windows asks, and a cancelled
prompt, or any answer from a user who isn't an administrator, leaves block rules (Microsoft, "Windows
Firewall Rules"). Nothing else of Capy listens on the network: the blob server binds to 127.0.0.1, and
`Capy.exe` listens on nothing.

**The one local HTTP: the blob server.** The docs' `hypercore-blob-server` on 127.0.0.1 hands
this device's own files and recordings to its window over local HTTP. It is locked down
(`workers/lib/blobserver.js`): it binds to 127.0.0.1 only; every link carries a 32-byte random
token, new each run, checked in constant time; it answers only requests whose `Host` is
`127.0.0.1:<port>` (so a web page that points a DNS name of its own at 127.0.0.1 (DNS
rebinding) gets nothing) and that carry no web `Origin`; it sends no CORS header, so no page
can read what it serves; and it serves only the blobs cores the rooms opened, never another
core of the store.

**The renderer.** The windows are sandboxed with context isolation and no Node integration.
They never navigate, open a window or a webview, and get only the permissions a call and the
recovery words' copy and paste need. Peer text reaches the DOM only as `textContent`. The
console logs only message types by default; `CAPY_LOG_IPC=1` (a dev switch, used by the
scratchpad e2e harnesses) logs whole worker messages, and never the 24 recovery words.

**Honest limits**

- A member sees everything the room holds and can keep it, screenshot it, or run a modified
  app that saves the keys and messages. Capy protects the honest devices and everyone else's,
  not what a member chooses to keep (see secure rooms below).
- The checks above make a modified member's writes harmless to honest peers; they do not stop
  a member from leaving the room or declining to replicate.
- QVAC's language models run on-device and are only as careful as the model; the prompt
  structure above makes injected text data, but a model can still be wrong.

## The AI on this computer: reading ahead and translating

- **Catch me up, read ahead.** Once you open the lobby of a call that goes on, and while you are in
  no other call, this computer's model reads that call's transcript (the room's records, already on
  this device) into its cache, which QVAC keeps in a file under `~/.qvac/kv-cache/capy-catch-up/`:
  hundreds of MB, a form of the transcript's words that only that model, loaded as it was, can use.
  Capy deletes it with QVAC's own `deleteCache` once the catch-up used it, when the call ends, when
  you close the lobby without joining, at a log out, when the model unloads or changes, after 10
  minutes without a newer read, and at every start and quit of the AI worker. Deleting a file frees
  it the way every Capy delete does on this disk (the bytes are the file system's to reuse; an SSD's
  own wear levelling is outside any app). A crash between a read and its deletion leaves the file
  until the AI worker's next start. Never in a secure room (the window must say so, or the worker
  refuses), never on a phone. Nothing of it leaves the computer.
- **Translating a message.** The text goes to a Bergamot model on this computer (or on the phone)
  and nowhere else; its code, links and mentions go through as typed and never reach the model, and
  neither the text nor the translation is written to disk or to the room. The window keeps a
  message's translation in its memory only (200 at most, the oldest dropped), never in storage, and
  forgets it on a reload, a log out, and when the message is edited; the phone keeps it in the
  app's memory and lets it go with the message's edit or delete, the room or the identity. A model
  it needs is downloaded only on a click (Settings → Notes & AI, never from the bubble), over QVAC's
  peer network as every model. A secure room has none of it.
- **QVAC 0.23's fitter runs inside the AI worker.** A fitter that crashes ends the AI worker (not
  the rooms: it's a process of its own), which the window starts again.

## Presenting a PDF

A PDF you present is read on your own device, and only the pictures of its pages go to the people
in the call who ask for them. The file can come from anyone (a room's file, a download), so its
reader is treated as facing a hostile input. Chromium's PDF viewer, in a
renderer process the operating system sandboxes, doesn't read it: the PDF worker does, and what that
isolates, and what it doesn't, is below.

**What is isolated**

- **Not in the main worker.** The PDF is read by the PDF worker, never by the worker that holds your
  identity, your rooms' keys and their stores, which is never touched by a PDF. On a computer the
  PDF worker is a process of its own (`/workers/pdf.js`); on Android it is a worklet of its own, a
  separate Bare runtime and V8 isolate inside the app. It requires none of the room code, and holds
  no key, no store, no swarm and no connection. The window, or the phone, carries its pages to the
  main worker as JPEGs, which the main worker checks (a JPEG, its frame's size, at most 900 KB)
  before they go to whoever asked.
- **PDFium never runs as native code.** It is compiled to WebAssembly and run by `bare-wasm-abi`. A
  memory bug a crafted file finds corrupts only the addon's own linear memory (capped at 1 GiB): the
  engine checks every access, and the ABI copies buffers in and out and never shares memory. Return
  addresses are not in that memory, and indirect calls are checked by type. A trap poisons only that
  document's instance, and the worker is killed.
- **The addon can't reach the realm.** It imports 16 libjs functions and WASI preview 1, nothing
  else (`test/pdf-wasm.js` fails on any other). None of them calls into JavaScript, reads a global or
  a property it wasn't handed, defines an accessor or compiles code, so even a PDFium a hostile file
  took over can only answer wrongly or take too long. The worker's JavaScript checks what it answers,
  a picture's size included, before any of it is encoded or sent.
- **It is given nothing.** No file, stream, randomness or network of its own: only the clocks it
  reads its deadline from. The worker's JavaScript reads the file and copies it in.
- **It is bounded.** Every answer, reading and parsing the file included, has 5 s; a late one gets
  the PDF worker's process killed (the worklet terminated on a phone), and the presentation ends and
  says why, so a hang costs at most 5 s. Each page has 4 s inside PDFium as well. A page's picture
  is at most 4096 × 4096 pixels in the addon, and 1920 on its long side as sent. A document has 2000
  pages at most, and a file 512 MiB. Each document gets a new instance, and the worker goes when
  presenting stops.
- **It is sealed.** Once its native addons are loaded (the engine's, the JPEG codec's, the file
  system's), the PDF worker calls `Bare.Addon.seal()`, and Bare loads no new native code into it
  after that.

**What is not**

- **No operating-system sandbox.** The PDF worker is not sandboxed by the operating system as
  Chromium's renderer process would be: what stands between a hostile file and your data is the
  WebAssembly engine (V8's) and bare-wasm-abi, not seatbelt or seccomp.
- **The sealed worker keeps some powers.** The seal stops new native code; it doesn't take away what
  is compiled into the Bare runtime. The PDF worker's own JavaScript can still reach bare-fs and
  bare-tcp (and DNS and pipes) after the seal; only Capy's code runs there.
- **So the escape route is an engine bug.** A hostile file must first break V8's WebAssembly engine
  or bare-wasm-abi to get from the addon to that JavaScript. That is the same engine every web page
  runs in.
- **Android has no process boundary of its own.** The worklet shares the app's operating-system
  process. Terminating it relies on V8 stopping a running worklet.
- **Memory on a phone.** A file that drives PDFium to its 1 GiB cap can push Android to close Capy,
  since the memory is the app's.

An iPhone can't present: its Bare runs V8 without WebAssembly (today's Bare Kit), and Capy doesn't
fall back to a native PDF library there. A secure room has no presentations.

## Identity and trust

- **Photos.** A profile photo is a WebP of at most 32 KB and 512 px a side, read from its
  header in `apply` on every peer; anything else (an SVG, a PNG, a file that declares a huge
  picture) is ignored, so only that reaches an `<img>`, as a data URL the worker builds. The
  profile's signature covers the photo's hash, so nobody can swap it or add one to someone
  else's profile.
- **No safety codes on screen.** No screen shows a safety code or marks anyone
  verified: Settings → Privacy has no Trust panel, no Verify contacts dialog, the members
  list no verified badge and the secure room lobby no codes. The worker still makes a
  code from both identity keys on your own device (30 digits, after Signal's safety numbers)
  and keeps whom you verified before (a signed record in your account, written only by your
  identity, never by a room), but nothing shows either.
- **What an invite can't prove.** An invite is a code whoever holds it can use (the docs'
  blind-pairing: the member that answers checks the invite exists, then adds the joiner's
  writer; it can't know who the person is). A secure room's invite works once, for an hour, but
  "once" means for whoever uses it first: someone who saw it on the way in can join under the
  name of the person it was meant for. No screen in Capy compares safety codes, so
  nothing catches that: an invite is only as safe as the way it was sent.
- **Blocking (no screen).** No screen blocks or unblocks anyone; a block
  your account already holds still applies. Their messages, typing, presence and calls are dropped on your device. In the
  rooms you own or administer, a ban signed by you (only the owner's or an admin's
  counts, checked in `apply`) removes their devices as writers, and every member's device
  refuses a join signed by that identity; a join that doesn't say who it is is refused while
  anyone is kept out. They aren't told, and still see what was said before they were removed.
- **What a block can't do.** Identities are free: someone blocked can make new words and ask
  to join with an invite they still have. A member running a modified app can still let
  anyone in (any writer can add writers), and anyone you block can still read the rooms you
  don't own. Ask for a new invite after a block if that matters.
- **QR codes.** An invite's QR code is encoded on your device; nothing is sent anywhere. A
  secure room's invite has none.

## Roles

Besides its owner, an open room can have admins and moderators, as Keet does.

| Who       | Deletes anyone's message | Keeps people out (ban)              | Ends the call, mutes, lowers, removes from it | Names                          |
| --------- | ------------------------ | ----------------------------------- | --------------------------------------------- | ------------------------------ |
| Owner     | yes                      | anyone                              | anyone                                        | admins and moderators          |
| Admin     | yes                      | anyone but the owner and the admins | anyone but the owner and the admins           | moderators (and takes it back) |
| Moderator | yes                      | no                                  | no                                            | nobody                         |
| Member    | only their own           | no                                  | no                                            | nobody                         |

- **Signed and checked in `apply`.** A role is a `set-role` record signed by whoever names it,
  for one identity, with one of the roles ('member' takes it back). Every device checks the
  signature (over the room, the person and the role, so it can't be moved or re-cut), the
  shape, and that the signer may make that change there in the log: only the owner names or
  removes an admin, the owner and the admins name and remove moderators. Nobody names
  themselves (a record's signer and its person differ) and nobody gives the owner a role, so
  a member's modified app can't promote itself. An older change never replaces a newer one,
  so a replayed grant after its revoke changes nothing.
- **At that place in the log.** What someone may do is what the room says right before their
  record: a role taken back earlier counts for nothing later on. A delete Autobase orders
  concurrently with a revoke can go either way, the same on every device.
- **Bans by an admin** never remove a writer that another identity claimed as its device,
  so an admin's modified app can't slip the owner's devices into a ban.
- **Someone kept out** has no role while they're out.
- **Secure rooms have only their owner.** They hold 2 to 16 people who all know each other;
  `apply` refuses any role there.

**Limits.** An admin or a moderator who goes rogue deletes until the owner takes the role
back; what they deleted stays deleted. A ban written by an admin who is demoted concurrently
may still count, as any concurrent record may. An older device never claimed its
writer, so an admin's ban could still name one of those of someone else's.

## Polls, find a time and approvals

**What Capy does**

- **A poll is a message.** Its question and options are sealed in its box with the message's own
  key, as any text is; its signed info says only how many options it has, whether it takes several
  answers and a close time, which closes nothing.
- **A vote is signed and bound.** Each vote is a record signed by the voter's identity over the
  room, the ballot (the poll's message id, or a proposal's id), the voter's own count `n`, the
  record's time and the option numbers (`@ciranda/ballots`' `signable` lines, domain `capy/vote`,
  the room's key as the scope), and written by a device of that identity: nobody can cast, change,
  move to another poll or room, or replay someone's vote, and a vote names no text.
- **Who votes.** Every device's `apply` takes a vote only from an identity that was a member when
  the poll was posted, at its place in the log (the owner, or someone a device's claim or signed
  join names), and isn't muted, removed, gone or revoked there, for a poll that is there and open,
  with option numbers it has (in range, none twice, one on a one-answer poll). It keeps every
  version by `n`, at most `COUNT.votesPerBallot` per person per ballot and `COUNT.ballotVoters`
  people per ballot. The newest is the highest `n`, and of two versions with the same `n` the one
  with the smaller signed bytes, so the order records arrive in never changes the count. The state
  the window and the phone get says `mayVote`, and they offer a vote only then.
- **A close lists what it counts.** A close is signed by the poll's author, the room's owner or an
  admin (over `signableClose`, domain `capy/ballot-close`) and lists exactly the votes it counts
  (each voter and `n`). `apply` takes the first close whose every listed vote is in the room and from
  someone who may still vote there, so the votes of people muted, removed or gone before the close
  never count. From then on every device counts those votes and no other, the same everywhere, with
  no wait for the room's indexers; a vote written at the same moment on a device that hadn't seen
  the close is kept, and its voter is told it wasn't counted. A voter can see whether their newest
  vote is in the close.
- **No clock closes anything.** A record's time is its signer's clock: it is shown, never compared.
  A poll with a close time is closed by its author's own app (the window or the phone) the first
  time it is open after that time, with the same close a click writes, listing the votes that
  reached that device; nobody else's app closes it by itself, and the owner or an admin can close it
  any time.
- **Find a time.** A proposal is signed by its organizer and never changes; its answers are votes on
  it; only its organizer picks a time, and the pick counts only right after the organizer's own
  meeting at that time.
- **Approvals.** An approval of a call's minutes names the digest of the exact record it approves
  (the call, who wrote them, the model, the text) and is kept once per approver and digest, so it
  never counts for other words; a digest that isn't the minutes' now is refused. The confirm turns
  Approve on only once its text was scrolled to its end, a reading guard, not a proof that it was
  read.
- **What the screens say.** The New poll dialog says before a poll is sent that everyone in the
  room, now and later, sees who voted for what, and that there is one vote per member of the room,
  who can be in a room more than once with another identity; open counts say they are the votes
  that reached this device, and who hasn't voted is "as far as this device knows"; the close's
  confirm says it counts the votes that reached the closer's device; the delete confirm says who
  voted and which option numbers they chose stay in the room's history.
- **Deleting a poll** destroys the key to its question and options on every honest device, and its
  votes and close leave every honest device's view.
- None of this exists in a secure room.

**What no app can promise**

- **Votes are open and named.** Everyone in the room, including people who join later, reads who
  voted for what, and anyone who leaves keeps what they saw; there is no secret ballot, and a signed
  vote proves how someone voted to whoever they show it to.
- **One vote per member identity, not per person.** A member can bring other identities into the
  room with the invite, and identities made before a poll was posted aren't stopped.
- **Open counts are the votes that reached each device,** so two devices can show different counts
  until the close. A close counts what the closer's device had: a vote it didn't have isn't in it,
  and its voter is told so. If two people close a poll at the same moment, one close counts, and
  which one can differ between devices until the room's owner's devices have signed that part of
  the log.
- **A timed poll waits for its author.** Its close time closes nothing by itself: a poll whose author
  doesn't open Capy stays open until they do, or until the owner or an admin closes it, and the card
  says so.
- **Deleting a poll** leaves who voted and which option numbers they chose in the room's history as
  signed records (no text), on every device and with anyone who kept a copy.
- **A member can withhold their own vote,** or show it to some devices only.
- **An approval** says a member approved that text, not that the minutes are right or that anyone
  said anything.
- **An app before 1.0.21** skips all of it and shows a poll as its text.

## Secure rooms

A secure room is for the people its owner lets in and nobody else, and is gone when its
call ends. Following tombstone's rule, the ciphertext may stay but the key dies.

**What Capy does**

- **People.** It holds 2 to 16 people, 2 by default, one device each.
  - A room of more than 8 lets in only an app that holds it: an app before 1.0.15 reads a
    settings record of more than 8 as none, and would see a room with no members, so the owner's
    device refuses its join (it hears "The room refused this invite", the owner why). Every
    member of such a room runs 1.0.15 or later, and every one's `apply` holds the same count.
  - The count is checked in `apply` on every peer, so a member's modified app can't add
    writers or raise the capacity.
  - The owner's device checks it again before it hands out the room's keys.
  - Only the owner's device lets people in.
- **The key.** It's made on the owner's device and lasts until the room is erased, on
  every member's device, through quits and restarts. Each device keeps it in the room's
  own directory, in one file (`room.json`, readable only by this user, rewritten whole),
  with what reopens the room: its network's key pair, the throwaway key of the owner's
  invite, when it's erased and whose safety codes you checked (no screen shows
  them). Its messages' keys
  are in a file next to it. What Autobase keeps of the key in the room's store is noise.
  - **Sealed with the system's keychain.** That file is sealed with Electron's
    `safeStorage`: the Keychain on macOS, DPAPI on Windows, the secret service (GNOME
    Keyring, KWallet) on Linux. The worker asks the main process to seal or open it over its
    pipe, and main hands nothing of it to the window. Only whose room it is and when it's
    erased stay readable beside the seal, so a start can erase a room whose time ran out
    without the keychain.
  - Where there's no keychain to seal with (Linux with no keyring, where Electron falls back to
    `basic_text`, a fixed key, or a seal Chromium made with that fixed key because
    the secret service didn't answer, its `v10` tag; or the main process doesn't answer within 15
    seconds) the file
    is written as before, readable only by this user. A file written that way, or by an earlier version, still
    opens, and is sealed the next time it's written where sealing works.
  - A sealed file this computer can no longer open (its keychain was reset, it's another
    user's, no keychain answers) is erased on this device at the next start, as a room whose
    time ran out is, and Capy says so once. Erasing early only destroys; it never reveals.
  - So until the room is erased, someone signed in to the computer as you (with your keychain
    unlocked) can still read the room, as any other room's: the seal keeps the key from someone
    who has only the disk, or a copy of the file, not from your own session.
  - **Out of backups.** On macOS the room's directory is marked to be skipped by Time
    Machine when it's made (`tmutil addexclusion`, the per-item exclusion any user may set: an
    extended attribute, nothing moves), and the ones an earlier version made are marked the next time the
    room opens. A mark that fails goes to the error log and the room goes on. Windows and Linux
    have no such per-folder mark that every backup tool honours, so there a backup of your
    user folder taken while the room lasts can keep its directory (sealed, where the keychain
    seals it). Other backup tools on a Mac may not honour Time Machine's mark, and APFS
    snapshots are of the whole disk, so the local ones macOS keeps for a while can hold it too.
  - Nothing of it is anywhere but its directory: not on your account, not in the app's
    other stores.
  - Closing the window with a secure room on screen quits Capy, on Windows and Linux too: the
    tray that keeps Capy running there is not used while one is open, so nothing of it
    goes on unseen.
  - Quitting Capy, or restarting the computer, doesn't erase it. A crash doesn't either:
    the next start opens it again.
- **Erasing.**
  - When it happens: its call ends, for everyone, with no choice to keep it; if its call never
    happens, a day after it was made, checked again on every start, so a room whose day ran out
    while Capy was closed is erased as Capy starts; its owner erases it; or you log out (the
    device forgets who you are, and its secure rooms with it). A room an earlier version made with another
    time (only a modified app could) lasts a day at most here, and is erased when its call ends
    whatever its record says.
  - A call there is never started alone, since its end would erase the room by accident: the
    worker refuses a start (`joinCall`) while no other member is online and nobody is in the
    call yet ("Start the call when someone else is here"), whichever button or path asked,
    and the view's call button, the camera item and the lobby's Start wait for that too.
    Joining a call that is running is always allowed. What ends a call is unchanged: someone
    left alone in a running call keeps the room, which is erased when the last one hangs up
    after a call that two or more had been in.
  - What each honest device does: closes the room and purges every core of its store
    (it has its own directory), then removes the directory, with the key's file.
  - At every start Capy also removes what isn't a room it can open there: a create or a
    join a crash cut short (their key never reached the disk), or a room that no longer
    opens.
  - Tests check, on disk, that the key is in no file but the room's own and no message
    is in any file in the clear, that the room is there again after a restart, and that
    the directory is gone after an erase, including one at a start. They check that a sealed
    file holds the key in no readable form and opens again after a restart, that a plain one
    opens and is sealed on its next write, that one the keychain can't open is erased, and
    that each room's directory is marked for the backup once it's made or opened (an
    end-to-end run reads the mark and the sealed file on this Mac).
- **Not findable.** It announces no topic on the DHT.
  - Its invite is single use for a room of two and works for an hour at most. It's for a
    throwaway key: once the room is full the owner's device answers it only with "This
    room is full", and when it expires its pairing topic is no longer answered at all.
  - Members then connect by key, each with a key pair made for that room alone, to a
    server whose firewall lets in only the members' keys.
  - Presence (who's online, the call) answers only peers that prove they have the
    room's key, and names only members.
- **Nothing kept but the chat.** No files, voice or video messages, transcripts, minutes,
  attendance, notes, canvas, screen sharing, captions, translation or AI of any kind. The
  call is live audio and video only, encrypted end to end between the members. Replies,
  reactions, mentions and stickers are part of the chat, and go with it; a mention
  there never notifies a muted room.
- **Nothing on screen leaves.**
  - While one is open, every Capy window is excluded from screenshots, screen recordings
    and screen shares (Electron's content protection).
  - DevTools are closed, and nothing can be copied, cut, dragged out or right-clicked.
  - A link in it stays plain text: nothing in a secure room's messages opens the
    browser, and main refuses to open any link while a secure room is on screen, so not even a
    click on a link elsewhere tells a site anything then.
  - Capy's own windows are never offered when sharing a screen.
  - Its notifications say only "New message in a secure room", and are removed when it's
    erased.
- **Never copied elsewhere.** It's never on your account's list, so your other devices
  never get it, and it's never registered with blind peers, so no third machine holds a
  copy.
- **No safety codes.** The lobby shows no code for each other person, so
  nothing in Capy proves who used the invite: it is only as safe as the way it was sent.

**What no app can promise**

- **A member who keeps what they saw.** Someone in the room can photograph the screen,
  record it with another device, or run a modified Capy that saves the key and the
  messages. What's guaranteed is that nothing readable is left on honest devices, and
  nothing on anyone else's.
- **Linux.** It has no way to keep a window out of screenshots, and Capy says so. Some
  capture tools on macOS and Windows may ignore the request too.
- **The disk.** While the room lasts its key is in a file on the disk, protected only by
  your user account's permissions. After an erase, purged data and removed files can stay
  on an SSD until the drive reuses the space, and that includes the key's file. Full-disk
  encryption (FileVault, BitLocker) covers that.
- **A device that was off.** A member's device that was off when the room was erased
  learns of it the next time it meets a member who still has the room. If none is left, it
  keeps its copy until its time runs out, a day by default.
- **The network.**
  - The members see each other's IP address; use a VPN or Tor if yours is sensitive.
  - DHT nodes can see that a room's key is online, but not which room it is or who is in
    it.
  - A relay, if one is used, sees only encrypted traffic.
  - Pairing happens on the app's own swarm for the hour the invite works.
- **Erasing early.** A member can erase their own copy at any time. Their word erases
  everyone else's only when the other devices can check it: the time is up on their own
  clock, or the call ended while they weren't in it. The owner's always erases everyone's.
  Erasing can only destroy, never reveal.

## Below apply: a member's own cores

A member's modified app also writes what `apply` never sees: blocks of its own writer core, the
header of its Files drive, the keys its records name. The rule is the maintainer's: nobody can
make another device lose data, close a room or hang, and every defence is a local refusal (this
device decides what it accepts; it never acts on anyone else's).

- **A block Autobase can't link doesn't close the room.** Autobase reads a writer's blocks before
  any `apply`; one that names the same head twice ("Corrupted DAG") failed the whole update, and
  an error while updating closes the base, on every device in the room, at each start. A block
  that doesn't decode, Autobase takes by itself: it stops reading that one writer. So the room
  hands Autobase a Corestore session of its own (`refuse.js`) whose writer cores decode each block
  through this device's judgement, and a block Autobase can't link is refused as it is decoded, as
  a block that doesn't decode is: Autobase stops that writer by itself, its later blocks aren't
  read here, everyone else's are applied as before, the room shows the person (for a block that
  doesn't decode at all too), and the owner or an admin removes the writer. Nothing of
  Autobase is patched and no field of it is set; the judgement is deterministic, so every device
  refuses the same block, at every start. What it relies on is Autobase 7.28.2's (pinned exactly):
  that it opens each writer's core through the store it was given, and stops a writer whose block
  doesn't decode instead of failing the update; `test/malicious.js` fails if either changes.
- **A Files drive is only what it says if its blobs core is its own.** A remote drive's header can
  name any core as its blobs (`contentFeed`); Files reads, downloads, clears and purges a drive's
  blobs only when they are the core Hyperdrive derives from the drive's own db core
  (`Hyperdrive.getContentKey`), and gates nothing else. A record that names as its drive a core this
  process has open (a writer of the room, a view) or one this device holds the key pair of is
  refused before Hyperdrive takes its exclusive lock, so nothing waits on it forever; a drive key
  is claimed by one room's Files in one synchronous step, so a second room naming it is refused at
  once instead of queuing behind that lock.
- **"Remove from Files" acts on the remover's device only.** The signed record takes the file out
  of the tree for everyone; the remover's own copy goes. No device clears a block or drops a key
  because of someone else's record, so a record can't make anyone lose anything. A removed file
  still on this computer is listed under "Removed from Files · still on this computer" in the Files
  panel, where this person frees their own copy. Apps from 1.0.7
  to 1.0.9 still clear their own copies when they get one.
- **A delete clears only a message's own files.** The cores a message's files name are its
  signer's pick. "Delete for everyone" and "Free up space" clear no core this device knows as
  something else (the room's Autobase cores and writers, a Files drive's, another room's or the
  account's) nor one it holds the key pair of, but for its own files' cores of a message this
  device sent; a big file's core is purged only if this device keeps it for that same room (each big core's
  room is read from its own user data at boot, so a room not open this session counts too).
- **A transcript is bounded.** A person keeps 20,000 utterances and 1,000,000 characters of one
  call, and 1,000,000 and 100,000,000 over the room's calls (over twice someone speaking for a
  whole 6-hour call); the notes, Ask and the model read 200,000 at most at once.
- **What it can't promise.** A writer's own core replicates to every member whatever `apply` makes
  of it: Autobase downloads its writers' cores, so a member can fill the others' disks with
  blocks of its own faster than apply would ever accept. A guard (guard.js) watches how fast each
  other writer's core grows and, far above any honest rate (a wide margin over the busiest honest
  use, and only past a floor so a legitimate burst or a sync backlog is never mistaken for a
  flood), refuses that writer here and stops its core: every further block of it is refused as it
  is decoded, so Autobase stops reading it at the next one (refuse.js), its prefetch is destroyed
  and its replication set idle (Hypercore `core.setActive`), and the blocks it pushed past what
  was linearized are cleared (`core.clear`). The person shows as paused so the owner or an admin
  can remove them. Only this device's reading changes. The refusal lasts a restart: this device
  keeps the writers it refused as a flood per room in a file of its own (refusals.js, next to the
  freed-up list, nothing replicates it, at most 1,000 writers, the oldest going first; a secure
  room keeps them in memory only), so the room opens with them refused and Autobase stops each at
  its first block, instead of fetching again what was cleared (the guard, measuring growth from
  first sight, couldn't tell). A writer the room took out (a ban, a leave) goes from the list at
  the next open; the file goes with the room (a leave, an erase).
- **The incoming request queue is bounded by bytes, not by a count of its own.** Hypercore parks
  a peer's block requests while the connection is backpressured (`protomux.drained`) and serves
  them as it drains, so a peer that keeps asking while never reading the answers grows that queue
  in this device's memory. Hypercore has no cap for it and Capy patches nothing there (its
  replication also carries the app's own updates); the connection is closed instead once, while
  it is undrained, the peer has sent 8 MB or a minute went by (`workers/lib/backlog.js`, above),
  so what it can park is what fits in 8 MB of requests. A worker brought down anyway starts again
  by itself (`electron/revive.js`: after 1 s, 5 s and 30 s, then the window offers Restart), and
  its rooms open again as at any start.
- **What a guard can't do.** A writer that floods only up to the limit, slowly, is not refused;
  nor is one whose core was already huge when this device first saw it (the guard measures growth
  from first sight, not absolute size). A fault that spans blocks is not judged: a batch cut so
  the linearizer can't follow it (a node saying more follow, linked only by the next one's
  implicit link) fails an assertion of Autobase's linearizer ("Batch is linked partially"), and
  no judgement of one block tells it from an honest batch, which Autobase writes whenever appends
  overlap. That one, like any Autobase error this device cannot attribute to one writer, still
  closes that one room's base; the room's `error` listener and the worker's uncaught-error guard
  (survive.js) keep the worker and every other room alive, and the room reopens on the next
  start. The backstop for all of these is the owner or an admin removing the writer; Holepunch
  has the report.

## Big files

A file over 10 MB goes only between two devices that are directly connected. It never goes
through the Capy team's machines: not kept by the blind peer, not carried by the blind relay.
Those machines carry 10 MB at most for one file of a room: a file up to 10 MB is an ordinary one (sealed, kept by the blind
peer for members who are offline), a video or voice message this app records stops at 10 MB, and
over it a file is a big one. An ordinary file an older app sent, up to 25 MB or 100 MB, is still
shown. A big file has no cap of its own: what holds it is the disk's
free space, checked on both ends.

- **Sealed like any file.** It's in a core of its own, encrypted with a key from its message's
  secret, so only the room's members can read it, and a delete shreds it and purges its core
  on every device. Its SHA-256 is in the sealed message, and Save checks it.
- **Never on the blind peer.** Its core is in a store of its own (`app-storage/big-files`), never
  registered with the blind peers, and the mirror refuses it by key whatever asks. A connection to
  one of the app's blind peers never carries it.
- **Only to the room's members.** Its core is put only on a connection to a device that proved,
  over the room's presence, that it has the room's key and that the room doesn't keep out:
  anyone else, even directly connected, never learns its discovery key. Leaving the room purges it
  from this device. (Someone removed from the room later keeps a connection that already had it
  until that connection closes; the next one gets nothing.)
- **Never over the relay.** Its core is put on a connection only while the stream runs direct: a
  connection that goes through a blind relay (its stream on the relay connection's socket, at the
  relay's address) doesn't get it, so its blocks are neither asked for nor served there; a peer that
  opens its channel there is answered by the app's own store, which doesn't have it, and refused.
  A relayed connection that goes direct later gets it then. So it moves only while the sender (or
  someone who has it whole) is online and reachable directly.
- **Nothing by itself.** It downloads only when someone clicks Download, after a check that the
  disk has room for it (and for its core's Merkle tree, 1/256 of it on top, and 256 MB to spare;
  the sender's disk is checked the same way before its copy is made, and the disk a Save writes
  to before it's written), and pausing keeps what came, cancelling clears it.
- **What it can't promise.** Directly connected peers see each other's IP address, as in a call.
  An app from before 1.0.8 doesn't know big files: it reads only the sealed message's text, which
  says "📎 name, size: a big file, which Capy 1.0.8 or later downloads" after the caption, sees no
  file and never opens its core (so it never hands it to a blind peer either).
- **A room's Files have no cap either.** A file there goes end to end only, like a big
  file, and the disk's free space, checked the same way before it's added, downloaded or saved, is
  all that holds it. An app before 1.0.15 skips a record of a file or a version over 10 GiB, so that
  file or version is missing from its Files, also after it updates. Every other record is decided
  there as here: the ones over 10 GiB are counted apart from the room's limits, and a folder's
  placer deleting it with someone else's file over 10 GiB inside is taken, as that app (which never
  saw the file) takes it; Capy itself refuses to write that delete.

## Log out and erase

The "Log out" row at the bottom of Settings' menu opens a confirm and nothing more: this
computer forgets the 24 words and keeps everything else, so the same words open the account
again at once. "Log out and erase", at the bottom of Settings → Privacy & security in a quiet
section of its own, removes this computer's copy of the account:

- **Keys first.** The rooms' message keys and the prekeys' private halves go
  first, as a delete shreds them; then the cores made under the identity's names, whose user
  data holds the rooms' and the account's encryption keys. A step cut short leaves no key
  that opens what's left.
- **Then the rest.** Every core of the account and its rooms (the identity's own; the
  others' writers, views and blobs its account and rooms had open; and the earlier views and
  anchors their Autobases made and closed, found by their manifests), the files freed-up
  lists, the AI's index and chapters, the secure rooms and, last, the words file. The
  corestore is then compacted, so its database files are written again without the purged
  records. The window drops what it kept of the rooms (last read, drafts on the canvas, what
  the AI found) and the app's own settings stay.
- **A crash.** The plan (the identity's key, the namespaces and the cores' discovery keys,
  and a hash of the words, never the words) is written before anything goes, to
  `app-storage/erasing/<identity>.json`. The next start finishes it before anyone logs in,
  words included, and removes the plan last.
- **Logging in again.** Corestore derives a writer's key pair from its namespace, so the
  same words would make the same writers again, and a writer that starts over where the
  others hold its blocks forks. After an erase the identity starts in a namespace of a new
  generation. `app-storage/erasing/generations.json` keeps each generation under a tag made
  from a secret only the words give: it says that some account was erased here, and how many
  times, but not which one. A log in after an erase finds nothing here and asks the
  identity's other devices; the rooms come back from them and from the rooms' members.
- **Another account on this computer.** Its own namespaces, folders and secure rooms are
  untouched. A room both accounts are in stays whole: its cores are the other account's copy
  too (a room's writers are shared cores on one computer). Only this identity's keys and
  lists of it go.
- **What it can't reach.** There is no delete for what others have: the rooms stay with the
  other people in them, on the identity's other devices and on the blind peers (which hold
  them encrypted). This computer's device stays on the account's list of devices until
  another device removes it. Copies saved outside Capy (files, saved transcripts, the words
  as a text file) are not reached, nor what an SSD keeps of removed files until it reuses
  the space: full-disk encryption (FileVault, BitLocker) covers that. A modified Capy can
  keep anything it was given.

## Pinned, muted and read, on your devices

- **Where.** Which rooms you pinned (and when), muted, and the newest message you read in each
  live on that room's entry of your account's list, which only your identity's devices write
  and replicate. The account's cores are encrypted with its key; the blind peers that keep it
  available never have that key. No room's log ever has them, so no member sees what you
  pinned, muted or read (read receipts are a room's own, behind their switch, and don't change).
- **A secure room** is on no list: its pin and mute stay in this device's settings.
- **Merging.** The newest change of each one wins on every device (its time, then its writer's
  key), and read only goes forward. Any device of yours can change them, as it can the room
  list; an app before 1.0.11 keeps them as they come and never reads them.

## Lock Capy: Touch ID or a PIN

- **What it is.** A lock on Capy's window on this computer, asked when Capy opens and before the
  recovery words show. It is not encryption: the rooms and the keys on the disk are as they were
  without it, and the 24 words are sealed by the system's keychain, not by the PIN (below).
  Someone who can read this user's files (or the disk without full-disk encryption) doesn't need the
  PIN.
- **Changing it.** Every move away from the lock in use proves it first: Touch ID → Off or
  → PIN asks the finger (the PIN is set only after it), PIN → Off or → Touch ID asks the PIN in main
  with its tries counted (Touch ID after it, and only then does the PIN go), and Change PIN asks the
  current one. A cancel, or a finger it doesn't know, leaves the lock as it was.
- **Where the PIN goes.** From the window to the main process, and no further: never to the
  worker, a peer, a log or a report (`workers/lib/redact.js` cuts six digits standing alone and
  the record's salt, hash and sealed blob). The window hears back `{ ok, waitMs, left }`.
- **The record** (`<userData>/pin-lock.json`, mode 0600, written to a file of its own, synced, then
  renamed over the old one): scrypt at OWASP's minimum (N=2^17, r=8, p=1, a 16-byte random salt, a
  32-byte key, the parameters kept), compared with `timingSafeEqual`. Six digits are only 10^6
  tries, so a copied record can be tried offline whatever the hash costs; the record is therefore
  sealed with Electron's `safeStorage` where there is a real keychain: the Keychain on a Mac (other
  apps kept out), DPAPI on Windows (other users kept out, not other apps of the same user), the
  secret service on Linux. Linux's `basic_text` is a fixed password, so there the record is the
  plain 0600 file, and Settings says so.
- **Tries.** Counted in main: 5 wrong, then waits of 30 s, 1 min, 5 min, 15 min, then 1 h each
  (NIST SP 800-63B §5.2.2 allows growing waits and at most 100 failures in a row: after 100 the
  PIN opens nothing and only "Forgot your PIN?" is left). Each try is
  written down as wrong before its hash is worked out, so quitting Capy mid-check gives nothing
  back; a right one clears the count. A wait runs on the wall clock across restarts and on the
  monotonic clock within a run: a clock moved forward doesn't end it, one moved back counts it from
  now. A try during a wait isn't checked at all.
- **Touch ID first.** Where the computer has Touch ID, the system's sheet is asked at
  once and the PIN's cells show only after "Use PIN instead"; a failed or cancelled finger is no PIN
  try (main counts PIN checks only).
- **Main's own lock.** From the page's load until a right PIN or Touch ID answers in main, DevTools
  close as they open (they would reach the page past its lock), a notification says only "Capy",
  and nothing outside the lock screen works or shows while someone is signed in: the
  menu bar's popover says only "Capy is locked" with Open Capy and Quit Capy (no name, no rooms,
  nobody online, no status, Do not disturb or privacy screen), the app menu's items that act on
  rooms, invites, settings, status or the privacy screen are off and refused in their handlers in
  main, the Dock shows no count, and a capy:// link opened meanwhile waits in main
  (`electron/lockstate.js`). A PIN that is set locks whatever the window's own storage says, so
  clearing it doesn't turn the lock off. The window can lock main but never open it: a right PIN
  or Touch ID opens it there, and so does the worker's word that someone signed in (the words, or
  another device's Accept, open more than the PIN does).
- **Forgot your PIN? needs proof.** No erase is offered from the lock screen. Two
  proofs reset the PIN: another device of the account approves (the asking device writes a signed
  ask to the account, another listed, unremoved device of 1.0.12 writes a signed approval, checked
  in apply; the asking device takes it within 10 minutes only), or the 24 words, typed in the lock
  screen's dialog and checked in the worker against this account's identity, never kept, on a
  linked device too. Only then does the worker tell main, on its own pipe, that the PIN may go
  (`{ type: 'pin-reset' }`, a frame the window never sees and can't write): main forgets the record
  and opens its lock. Touch ID is no proof for this: a person who picked a PIN over Touch ID may
  share enrolled fingers. Without either, the PIN can't be reset here (the PIN never encrypted the
  data folder, which the computer's owner can always delete by hand).
- **A phone at the ear.** On Android, holding a call to the ear turns the screen off
  through the system's proximity wake lock, and Android stops Capy's screen meanwhile as if it were
  in the background. Lock Capy doesn't count that as time away (nobody can see or touch the screen,
  and it comes back by itself as the phone comes away): a trip that began with the phone at the ear
  and ends with Capy in front within 2 seconds of the sensor saying the phone came away (or of the
  call letting go of the sensor) is no time away. The phone going to sleep meanwhile (its power
  button), another app coming to the front, or the sensor failing makes it an ordinary trip, counted
  from when it began, so "Ask again after" applies as always; a return to the front later than those
  2 seconds counts too. iOS keeps Capy in front while the screen is off at the ear, so its lock is
  unchanged. The sensor is read only during a call, and nothing of it is kept or sent.
- **A damaged record** (cut short, changed, or one the keychain won't open) locks; the way out is
  "Forgot your PIN?" with one of those two proofs. "Log out and erase" is in Settings, behind
  the open app, and takes the PIN with the erased copy (on the worker's word, once it is done).

## The 24 words at rest

- **Sealed by the keychain.** The words that are the whole account live next to the corestore in
  `identity-mnemonic.sealed`: `{ v, hash, sealed }`, the text sealed by Electron's `safeStorage`
  through main (the Keychain on a Mac, DPAPI on Windows, the secret service on Linux), asked on the
  main worker's pipe as a secure room's file is (`electron/seal.js`; capy-worker's `words.js` and
  `seal.js`). The seal frames never reach a window and nothing logs them. A copy of the file, a
  backup or another user's account opens nothing; `hash` is the hash erase.js keeps of the words
  (never the words), so Log out and erase removes the file even when it can't be opened.
- **Moving an earlier file.** The plain `identity-mnemonic.txt` of an earlier version is sealed at
  the next start, then overwritten with zeros, synced and removed; one the keychain doesn't take that
  time stays as it is and is moved at a later start. Where a keychain exists the words are never
  written plain: a seal that fails leaves nobody signed in and says "Capy couldn’t seal your words on
  this device. Nothing was saved: try again."
- **No keychain.** Linux's `basic_text` is a fixed password Chromium ships, so there the words stay
  in the plain file (mode 0600, this user only), and Settings → Recovery words says so. It also says
  when a plain file waits for the next start to be sealed, and when the words are sealed ("Sealed by
  this computer’s keychain"), from what the worker says of the file (`me.wordsSealed`).
- **A seal that doesn't open** (its keychain item gone or reset, another user's, a keyring left
  locked, a keychain prompt left unanswered for 15 s) signs nobody in: the first screen says the
  words didn't open on this computer, with Try again (asks the keychain once more), Recovery (the 24
  words, sealed here again) and a new identity. Nothing is guessed or written plain meanwhile.
- **What it can't do.** The keychain keeps the words from a copied disk or file and from other users;
  on a Mac the Keychain keeps them from other apps too, while on Windows DPAPI doesn't keep them from
  other apps of the same user (as for the PIN's record). The words on paper, or saved as a text file
  from Settings, are outside all of it.
- **On screen and on the clipboard.** The first run only shows the words and asks three of them, the
  window kept out of screenshots and recordings on both steps (macOS and Windows honour the request;
  Linux has no way to ask), with nothing to copy or save. Copy words and Save as a text file are only
  in Settings → Recovery words, behind Touch ID, the PIN or a hold. Copy goes through main, which
  clears the clipboard a minute later if the words are still on it, or when Capy quits first, keeping
  only their hash meanwhile (`electron/wordsclip.js`); something copied since is left alone. Because
  Electron 45's `clipboard.write` commits a `ClipboardItem`'s every type at once, the
  words go with the markers Chromium writes for a copied password, in the same write: on a Mac
  `org.nspasteboard.ConcealedType` and `TransientType` (clipboard managers that follow
  nspasteboard.org show and keep none of it), on Windows `CanIncludeInClipboardHistory` and
  `CanUploadToCloudClipboard` set to 0 (out of Win+V's history and the cloud clipboard), on Linux
  KDE's `x-kde-passwordManagerHint` (Klipper and the managers that follow it skip it); where the
  write refuses them the words go alone. A marker is a request: a clipboard manager that ignores it
  may still keep them. A clipboard is readable by every app of this user while the words are on it,
  and a Mac's Universal Clipboard may hand it to the person's other Apple devices, which Capy can't
  stop: that is `NSPasteboardContentsCurrentHostOnly`, which Chromium sets only for its own
  confidential writes and Electron's API never asks for.

## Devices without the words

- **Adding one.** Only the device that keeps the 24 words adds devices, because only the words
  start a new lineage (below). Settings → Devices → Add a device makes a link (`capy://device/…`,
  a QR code of it drawn on the device): a blind-pairing invite for a random key, never the
  account's, made and answered by that device alone, kept nowhere, for 10 minutes and one device.
  blind-pairing enforces neither, so the device does: a request after its time hears "expired", one
  after the link was ended "cancelled" (closing Add a device ends a link nobody used yet,
  and a new link ends the one before), one after a device was added "used", and a second device asking
  while the first one waits makes Capy refuse both ("Two devices tried to use this link"). The
  request carries no secret (anyone holding the link can read it); the answer is sealed to a box
  key in it, and says only how to reach this device (its swarm key) and a secret for the second
  phase. Then the two connect directly (Noise, through a relay when there's no direct path), the new
  device proves it is the one answered (a MAC of the connection's handshake hash with that secret),
  and the words device asks its person "Add this device?" with the type and platform the device
  gives itself (never a name it gives; a device is its type and a code from its writer key
  in the account, "Mac · i1hp55", or a name its person gave it, and never the computer's host
  name). Only Accept sends anything of the account: the identity and the pairing secret,
  then, once the new device says its writer, the account's key and encryption key and the proof the
  words made for the new device's own key. There is no code to compare (the maintainer's call):
  what stops a copied link is that it works once, for 10 minutes, and only after Accept on the
  device with the words. Share (macOS only) puts the link on the system's share sheet,
  where the person picks the app it goes to; main takes only a `capy://device/…` link from the
  app's own window, never while Capy is locked or a secure room is on screen (`electron/shell.js`),
  and Capy sends it nowhere by itself.
- **What a linked device keeps.** `device-identity.json` next to where the words would be, mode
  0600: the identity's public key, its own key pair, its proof and the pairing secret, sealed with
  the keychain through main where there is a real one (as a secure room's file is), plain on
  Linux's `basic_text`. A copied file signs as you until the device is removed.
- **Removing one** (from any device). The account and every room of the identity get the removal
  (its writers go, which an app before 1.0.12 understands too) and a revocation of the device's
  lineage: keet-identity-key has no per-device revocation, but its proofs carry the epoch of the
  root bootstrap they come from, and `verify` returns receipts later proofs are checked against, so
  "this proof comes from that lineage" is two documented `verify` calls (`workers/lib/lineage.js`).
  Every 1.0.12 device then refuses what that lineage signs: in every apply route that checks a
  signature, a join, a claim, a prekey (no message key is wrapped to it), a presence hello or a
  member's proof (it is told nothing and named nobody), and an ask on the words' invite. Each new
  lineage avoids the second of every other lineage of the account, so a removal never takes another
  device with it. A removed 1.0.12 device erases what it kept of the account and says who
  removed it.
- **What removal can't do.** A room's key can't be changed (Autobase documents no rotation), so a
  copy of Capy changed to ignore its removal keeps what it already has and could still read what
  the rooms keep besides sealed messages (names, members, tasks, meetings, transcripts) from any
  peer or blind peer. A device from before 1.0.12 refuses no revoked lineage (it removes the
  writers only) until it updates. A device that keeps the words is the identity: it is never
  revoked by lineage (each start is a new lineage); its removal is its writers' and its own erase.
- **Recovery** is the only place the words are typed (or read by the worker from the saved file
  main's open dialog picked: the words never pass through the window). It replaces nothing and
  signs nobody out.

## Feedback and bug reports

Settings → Help & feedback sends feedback, bug reports and error reports to the Capy team.
They go peer to peer to the team's inbox (`scripts/feedback-inbox.js`), reached by its public
key on the DHT; there is no server and no web request.

**How a report travels**

- **Only the inbox can take it.** The app dials the inbox's key with HyperDHT, and the Noise
  handshake proves the other end holds that key's secret half. Something listening on another
  key, or claiming the inbox's key without its secret, never gets a connection (tested).
- **Sealed before it's stored.** Each report is sealed to the inbox's own key (a sealed box)
  before it goes into the outbox on disk, so it's unreadable everywhere but the inbox: in the
  outbox, on the wire, and on the inbox's disk until someone there opens it.
- **Unlinkable connections.** Each connection to the inbox uses a key pair made for it alone,
  not the device's swarm key, so the inbox can't tell two reports came from the same device
  (it does see the IP address, like any peer).
- **Nothing goes on its own.** A report goes when the person presses Send, after seeing it in
  the dialog exactly as the worker will seal it. The only exception is the setting "Send error
  reports automatically", off by default: then an error report (diagnostics, nothing typed)
  goes at most once every ten minutes and three times an hour.

**What a report holds**

- What the person typed (feedback; or what happened and what they expected), with the 24
  words, keys, invites, links and file paths (a path names whose computer it is) taken out
  even there.
- For a bug or an error, if they chose to: a screenshot of the Capy window, taken only when
  they press "Add a screenshot" and shown to them before sending, which they can remove.
- Diagnostics, on by default for bugs and errors and removable: the app, Electron, Chrome,
  Node, Bare and pear-runtime versions, the system and architecture, a few settings (theme,
  accent, language, privacy and AI switches), and the recent error log of this device
  (errors in the window, unhandled rejections, a worker that stopped with its exit code and
  the end of its stderr, the main process's uncaught errors, and a peer this
  device couldn't hole-punch to and didn't reach through the relay within 30 s, at most one
  every five minutes: an entry that only offers a report, never sent without a click). Also
  a summary of how this device connects, which the app shows nowhere else: the
  status and its reason, whether a blind relay is configured, the NAT kind (firewalled,
  randomized), the hyperdht version and this device's own UDP port, the connections now
  direct and through a relay, the DHT's and the swarm's counters (hole-punches, relay
  pairings, dials) and the latest failed dials as HyperDHT's error codes with their times.
  Never the IP address, a key or anything of a peer's: the worker checks every field of it
  against a fixed list of words and counts before it's sealed (`networkOf` in
  `workers/lib/feedback.js`). Also the call connections this device measures
  (`calls`: level, round trip, lost share, jitter and whether through a relay, as numbers), none
  of them from a secure room's call.

**What Capy never puts in one**

- Messages, transcripts, minutes, file names, names, room names, invites, keys or the 24
  words: Capy adds none of them, and what the person typed is theirs to write. Diagnostics
  are a fixed set of fields, and every line of the error log is redacted
  on this device twice: when it's kept, and again in the worker before it's sealed, with what
  the worker knows by heart (the words, your name and key, every room's name, id and invite,
  every member's name and key, secure rooms' too, and this computer's host name and
  every name the account holds for a device, the ones that came from a host name
  included). Paths are cut to the app's own code (a
  stack trace keeps `renderer/js/app.js:12:3`), links, e-mail and IP addresses, file names,
  hex, z32 and base64 keys become labels, and so do runs of recovery-list words. Tests plant
  the words, keys, names, rooms and paths in errors and check none is left.
- Anything from a secure room. While one is open, nothing is captured into the error
  log, no screenshot can be taken (the main process refuses too), and nothing is sent on its
  own.

**Limits on both sides**

- The app sends at most 10 reports an hour, keeps at most 50 waiting, caps a report's text,
  screenshot (1 MB) and error log (30 entries), and accepts from the inbox only a short
  answer to a report it sent on that connection; anything else is ignored. An inbox that
  never answers leaves the reports in the outbox, retried with a growing wait.
- The inbox takes at most 16 connections at once and 20 from one address in 10 minutes, 10
  reports per connection, 300 an hour from everyone and 10,000 reports or 2 GB in all. A
  frame that isn't a report, or is bigger than any report can be, closes the connection; a
  report it can't open, or that isn't exactly a report (unknown fields, wrong sizes, another
  id), is refused. The first copy of a report's id is the one kept.

**Honest limits**

- The inbox's key ships in the app, so anyone can send it reports, true or made up; the
  limits keep a flood from filling its disk, not from wasting the team's time.
- A screenshot shows whatever the window showed: the person sees it before sending, and
  should remove it if it shows something private.
- Redaction removes what the device knows and what looks like a secret; a name typed in the
  feedback itself stays, since the person wrote it to the team.

## What these features collect, and who sees it

What these features collect about a person, where it goes and who can see it. The rule for each
is the same: only what the feature needs, nothing about when, and nothing in a secure room.

| Feature                       | What                                                                                                                                                                       | Where it goes                                                                                                                                                                                                                                               | Who sees it                                                                                                                                                                                                                                                                                         |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Delivered                     | That this identity's device has your messages up to one message (a message id: forward only, signed over the room and the message, no time; the schema's `at` is always 0) | A record in the room's log, so every member and every blind peer keeps it. Not written while you're hidden (online status off, or Invisible), nor in a secure room                                                                                          | Members see "Delivered" or "Delivered to 2 of 4" under your newest message; never who has it, never when. It does not follow the read receipts switch: it says the app has the message, not that anyone read it                                                                                     |
| Status                        | Active, Away or Busy, the word only (never for how long); Invisible is no word, the hello that names nobody                                                                | The signed presence hello, to members online, and again when it changes; the pick (and when it ends) in your own account, which only your devices share. Nothing in a room's log. Not sent while online status is off (outside a call) nor in a secure room | Members online see a dot on your avatar and "Away" or "Busy" on your card, only ever the one you picked: Capy never works out that you are away. An app before 1.0.11 on Automatic says "Away" after ten idle minutes, shown as it says                                                             |
| Connection quality            | Round-trip time, lost frames, jitter and whether the link goes through a relay, measured on this device for each link in a call                                            | Nowhere: it is read and shown on this device. A bug report carries the numbers only (level, rtt, lost, jitter, relayed), never a key or a name, and none of a secure room's call                                                                            | Only you                                                                                                                                                                                                                                                                                            |
| Privacy screen                | Whether the screen is on, and three rules for turning it on                                                                                                                | This device's settings only                                                                                                                                                                                                                                 | Nobody. It blurs the window (the text stays in the page, so it stops people passing behind you, not a screen reader or a screenshot). With it on, notifications say "New message", "Meeting reminder" or "Incoming call", the menu bar's list says "Room", and file and room tooltips are taken off |
| Microphone                    | The call's 20 ms frames go as the microphone gives them. "Hear my mic" plays the microphone back as it is                                                                  | Nowhere: nothing is recorded or kept, nothing leaves the computer (a call sends Opus)                                                                                                                                                                       | Only you                                                                                                                                                                                                                                                                                            |
| Your speaking                 | Pace, filler words and where they were, from your own transcript                                                                                                           | The call's notes on this device. Never a record in the room, never another person's                                                                                                                                                                         | Only you                                                                                                                                                                                                                                                                                            |
| Copy and the right-click menu | What you copy goes to the system clipboard (which other apps can read, and which Capy does not clear; the 24 words' Copy is cleared a minute later)                        | The clipboard                                                                                                                                                                                                                                               | Anything on this computer. None of it in a secure room: no menu, no Copy buttons, the clipboard shut in the page and in the main process                                                                                                                                                            |
| Profile photo                 | A 512 px WebP of at most 32 KB, re-encoded in a canvas (so no EXIF or other metadata)                                                                                      | Your profile record, as before                                                                                                                                                                                                                              | Your rooms                                                                                                                                                                                                                                                                                          |
| Emoji, Capy emoji, stickers   | Only the name (`capy:laugh`, `:capy-laugh:`, a sticker's name); the art is in every Capy                                                                                   | The message or reaction, as before                                                                                                                                                                                                                          | The room                                                                                                                                                                                                                                                                                            |
| Selfies as seen               | The photo or video message is drawn mirrored, as the panel showed it                                                                                                       | The photo, re-encoded in a canvas (no metadata)                                                                                                                                                                                                             | The room                                                                                                                                                                                                                                                                                            |
| Model downloads               | Which model, how many bytes, whether it stalled                                                                                                                            | QVAC's own peer network, as before; the reason of a failure in the redacted error log. No web request, no telemetry                                                                                                                                         | Only you; a bug report carries the redacted log if you send one                                                                                                                                                                                                                                     |

A read receipt signs the time it was written and follows its
switch. None is written while you're hidden (Invisible, or online status off): what
you read meanwhile is said once you show again.

**Delivered and online status.** A delivered record appearing in the log tells a member that a
device that has the message was online at that moment. That is the feature, and it is why the
record is not written while you're hidden (online status off, or the Invisible status). It cannot be made time-free for a member who
watches the log live: a modified app can note when it saw the record.

## Your own bootstrap nodes (Settings → Network → Advanced network)

- **What it is.** The HyperDHT bootstrap nodes this device starts from, as `IPv4:port` (one at a
  time, or the whole line `capy-kit key` prints). "Public DHT plus your nodes" starts from
  HyperDHT's own nodes and these; "Private DHT only" from these alone; "Local network only" from
  a DHT of the devices on this network (and these). HyperDHT takes its bootstrap nodes only when
  it starts, so a change is used from Capy's next start.
- **Local network only.** Each device runs a node of a DHT that lives only on the local
  network and finds the others by multicast (group 239.255.70.79, port 49740, hop limit 1, so it
  never leaves the network). Anyone on that network can see that a Capy device is there and its
  local address and port, and, as on a private DHT, the topics announced and looked up (hashes,
  never a room's name, key or content). Connections stay Noise-encrypted end to end. On a Mac
  it needs the Local Network permission; without it the card says so.
- **Where it lives.** `bootstrap-nodes.json` in the app's folder on this device only: it is not
  in the account, never syncs to your other devices, and Log out and erase leaves it, like the
  window's size. A file Capy didn't write is read as no nodes.
- **What a node learns.** A bootstrap node sees the IP address and port of each device that
  starts from it, as Holepunch's public bootstrap nodes do. On a private DHT its nodes are the
  only DHT nodes, so they also see which topics are announced and looked up (hashes, never a
  room's name, key or content). Connections stay Noise-encrypted end to end; a node can't read or
  pose as anyone.
- **What a wrong node does.** A node that is down or hostile can only keep this device from
  finding people: with "Private DHT only" and every node down, Capy finds nobody new until one
  answers (open connections stay), and Capy's own updates, found on the public DHT, don't arrive.
  Removing the nodes and starting again puts Capy back on the public network.

## Nothing from the web but a link's preview

There is no GIF search: a GIF comes from your computer and goes to the room as a file. The
only HTTP in the app besides link previews is the blob server each device runs on 127.0.0.1 to
show its own copy of the rooms' files to its own window; it never leaves the machine.
`test/no-web.js` reads the app's code for any other way out, and the e2e test logs every
request of both windows and every socket of both apps while they run (with Link previews off,
as a link then gets no card).

## Links in messages

A link in a message, and its preview card's picture, site and title, opens in the computer's
default browser on a click (or Enter on it). Capy itself loads nothing: the window never goes
there (`electron/guard.js` still stops every navigation and new window), and it's the browser
that fetches the page, as it would from any other app.

- **What is a link.** Every `http://` or `https://` address in the text, read by the link
  previews' own rules (`renderer/js/links.js`: up to a space, a quote or an angle bracket,
  without a sentence's last dot or bracket), with a host, no user name or password, at most 2048
  characters and no control characters or bidi overrides in it. `javascript:`, `file:`, `data:`
  and every other scheme stay text. Each link shows its full address as its tooltip, left to
  right in a right-to-left message, so you see where it goes before you click; a drag that
  selects text over it opens nothing, and it can't be dragged out as a link.
- **Main checks it again.** The window asks with `bridge.openLink`; main (`app:open-link` in
  `electron/shell.js`) answers only Capy's own window, and `electron/links.js` takes only a
  string of at most 2048 characters that the URL parser reads as http or https with a host and
  no credentials, and hands `shell.openExternal` the address as the parser writes it. Anything
  else is refused, and a browser that fails to open is caught (the window says so), never an
  unhandled rejection. A modified peer's text can't reach `openExternal` other than as such a
  link, and only by your click.
- **What the site learns** is what any link opened in your browser tells it: your IP address,
  your browser's cookies and fingerprint for that site. Capy adds no referrer (it isn't a web
  page) and nothing about the room. A link to your own network (a router's page, say) opens
  too, as it would from a mail: look at the tooltip first.
- **A secure room** has no clickable link and main opens nothing while one is on screen.

## Link previews

A link typed in the composer gets a card (the page's title, description, site name and a small
picture), as Keet has them, once Settings → Privacy & security → Link previews is turned on
(off by default, for everyone: the request shows the site your address); off,
nothing is fetched and a link gets no card (it still opens in the browser on a
click, see "Links in messages").

**Who sees what**

- **The linked site** sees one request from the **sender's** computer, once per link typed (the
  worker keeps a card for 10 minutes, so typing on doesn't ask again): its IP address, the
  User-Agent `Mozilla/5.0 (compatible; Capy)` (no version, no system), the page's URL, and,
  when the page names one, a request for its picture. No cookie is sent or kept (bare-fetch has
  no jar), no referrer, no account. Nothing is fetched until the link has sat in the composer
  for a moment, and nothing at all with the switch off.
- **The people in the room fetch nothing.** The card goes with the message, so the site never
  sees their address, and it is the same on every device, offline ones and blind peers included.
- **What a card holds** is the sender's word, as the message's text is: a modified app can put
  any title on any link of its message. The card shows the link's own host (as the link names
  it, in punycode, so a look-alike name shows as what it is), never only what the page says.

**What Capy does**

- **Only the worker fetches.** The window names the link to its worker and gets the card back;
  `electron/guard.js` still cancels every request a window makes but its own files and the blob
  server. The page is fetched with `bare-fetch` in `workers/web.js`, over HTTP and HTTPS agents
  of its own; the checks, the parsing and the limits are `workers/lib/linkpreview.js`, a pure
  module the tests drive with a stand-in network.
- **Where it may go.** Only `http` and `https` on their default ports, no user name or password
  in the link. Never a private, loopback, link-local, multicast, unique-local, shared (CGNAT),
  documentation, benchmarking, reserved or unspecified address, IPv4 or IPv6, IPv4 in IPv6
  included (`::ffff:`, NAT64, 6to4, Teredo), so not this device's blob server on 127.0.0.1, the
  router or a cloud metadata address. No `localhost`, `*.local`, `*.lan`, `*.internal`,
  `*.home.arpa` and the like, and no name without a dot (it would resolve through the local
  network). A name is checked when it is resolved, by the lookup the agents connect through:
  every address it resolves to must be public, and the address checked is the address dialled,
  so a name that resolves public once and private the next time (DNS rebinding) gets nowhere.
  Redirects are followed by hand, at most 3, each new place checked as the first was.
- **How much.** 5 seconds for the page and its picture together; at most 512 KB of HTML, read
  as it streams and cut there, and only `text/html`; at most 2 MB of picture, refused past
  that, and only a raster `image/*` (PNG, JPEG, GIF, WebP, AVIF, BMP; no SVG). Scripts, styles,
  comments and templates are dropped before the page is read, entities decoded, control
  characters and bidi overrides removed, and the title, description and site name cut to 200,
  300 and 80 characters.
- **The picture** is decoded and made a square WebP of at most 24 KB in the sender's window
  (Chromium's sandboxed decoder, as a profile photo is made, `renderer/js/ui/photo.js`), so no
  metadata of the page's image travels and the worker never decodes it; the worker checks the
  result again (`trust.photoOf`: a WebP, at most 32 KB and 512 px).
- **Sealed and deleted like the message.** The card goes in the message's sealed box with its
  text, not in its clear info: it is signed with the box, a blind peer can't read it, and
  Delete for everyone shreds it with the message's key. An app from before 1.0.8 reads only the
  text and the files from a box, so it shows the plain link.
- **Checked when read.** Every device reads a card from the box only and only when it is the
  shape and size a Capy makes (`linkpreview.previewOf`: known fields, a link that is in the
  message's text, cut and clean text, a WebP `photoOf` takes); one a modified app wrote wrong is
  dropped and the message kept. Search & ask, the notes and the AI read the message's text, never
  its card.
- **Removing a card after it was sent.** A sent message's More menu has Remove preview for
  whoever may delete the message (its author, the room's owner, an admin or a moderator):
  a `hide-preview` record signed by them, which every device checks in `apply` (the signature
  under its own kind, the message there and not deleted, the signer allowed to delete it at that
  place in the log; the first one wins, another changes nothing) and from then on shows the
  message without its card. The card was only ever in the message's sealed box, so this is all
  there is to it: what a device already read stays as private as the message. Anyone else gets
  Hide preview, which hides the card on that device only, kept per room in a small file of the
  device's (next to the files it freed up, never replicated), after a restart too.
- **A secure room never makes or shows one**: the composer asks for none, the worker
  refuses to fetch for it and leaves any card out of what it sends, and its messages show none.

**What no app can promise**

- **The sender's address.** The site (and anyone watching the sender's network) learns that
  this IP address typed that link, as a browser opening it would. Turn the switch off to share
  links without that.
- **The page's word.** A title or picture is what the page said when it was fetched; a page can
  show one thing to Capy and another to a browser.
