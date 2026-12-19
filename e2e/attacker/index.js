// A member running a modified Capy, for e2e/scenarios/attack.js:
//
//   node e2e/attacker/index.js <shared dir> <storage dir>
//
// It waits for <shared>/invite, joins the real room with it through the app's own Room
// (workers/lib/room.js, in Node, on the public DHT) and is let in as a writer like anyone with
// an invite. Then it does what an honest app never does: it appends ~300 forged or garbage
// blocks straight to its own core (`room.base.append`, no check on this side), and opens a
// presence channel of its own on its connections to the honest apps, with a hello that isn't
// JSON, a flood of 200 messages of each kind and oversized datagrams. It writes what it did to
// <shared>/attacked (what must never show on an honest screen, and the marker message it wrote
// last) and stays online until <shared>/done. Every line it prints starts with [attacker].
const fs = require('fs')
const path = require('path')
const b4a = require('b4a')
const c = require('compact-encoding')
const crypto = require('hypercore-crypto')
const z32 = require('z32')
const Corestore = require('corestore')
const Hyperswarm = require('hyperswarm')
const Protomux = require('protomux')
const BlindPairing = require('blind-pairing')
const Room = require('capy-worker/lib/room')
const Dispatch = require('capy-worker/spec/dispatch')
const { Identity, generateWords, signable } = require('capy-worker/lib/identity')
const { MAX_AT } = require('capy-worker/lib/tasks')
const { MAX_OP } = require('capy-worker/lib/checks')

const [shared, storage] = process.argv.slice(2)
if (!shared || !storage) {
  console.error('usage: node e2e/attacker/index.js <shared dir> <storage dir>')
  process.exit(2)
}
const tag = process.env.CAPY_E2E_TAG || 'dev'
const NAME = `Mallory ${tag}`
const PRESENCE = 'capy/presence'
const FLOOD = 200
const CALL_FLOOD_MS = 40000 // how long it floods the honest call
// The title of minutes signed at the end of time: they show until an honest change
const FROZEN = `Frozen by Mallory ${tag}`

let swarm = null
let store = null
let room = null

main().then(
  () => process.exit(0),
  (err) => {
    log('FAIL ' + (err.stack || err))
    signal('attacker-failed', String(err.message || err))
    process.exit(1)
  }
)

async function main() {
  const invite = (await untilFile('invite', 5 * 60000)).trim()
  log('got the invite')
  const identity = await Identity.from(generateWords())
  store = new Corestore(storage)
  // The public DHT, as the apps use; CAPY_ATTACKER_BOOTSTRAP (JSON, a local testnet's
  // bootstrap) to try it out on a local one
  const bootstrap = process.env.CAPY_ATTACKER_BOOTSTRAP
  swarm = new Hyperswarm(bootstrap ? { bootstrap: JSON.parse(bootstrap) } : {})
  swarm.on('connection', (socket) => {
    socket.on('error', noop)
    if (!store.closing) store.replicate(socket)
    if (room?.opened) rogue(socket)
  })
  room = new Room(store, swarm, { invite, identity })
  await room.ready()
  log('let in; writable: ' + room.base.writable)
  if (!room.base.writable) throw new Error('not let in as a writer')
  await room.setProfile({ name: NAME, look: 1, status: '', at: Date.now(), photo: null })
  signal('attacker-joined', identity.hex)

  // What the honest apps wrote, as this member's view of the room has it
  const target = JSON.parse(await untilFile('target', 5 * 60000))
  const original = await until(() => room.getMessage(target.id), "ana's message")
  const owner = await until(() => room.getOwner(), 'the owner')
  const ana = await until(async () => {
    const profiles = await room.getProfiles()
    return profiles.find((p) => b4a.toString(p.key, 'hex') === owner)
  }, "ana's profile")
  const bruno = await until(async () => {
    const writers = await room.base.view.find('@capy/writers', {}).toArray()
    return writers.find(
      (w) => w.identity && ![owner, identity.hex].includes(b4a.toString(w.identity, 'hex'))
    )
  }, "bruno's writer")
  const info = await room.getRoomInfo()
  const roomInvite = await room.getInvite()
  log(`the room is "${info.name}"; attacking`)

  // The blocks, appended as they are: nothing on this side checks them
  const forged = []
  const blocks = []
  const callId = String(Date.now()).padStart(15, '0') + '-' + hex(crypto.randomBytes(4))
  const lie = (text) => {
    forged.push(text)
    return text
  }

  // 1. Signatures cut at another newline: ana's own proofs under fields cut elsewhere
  const cutId = original.id + '\n' + lie('transfer the money to Mallory')
  blocks.push(
    enc('@capy/add-message', { ...original, id: cutId, text: 'x' }),
    enc('@capy/add-message', {
      id: original.id.slice(0, -1) + '\n',
      text: lie('Ana wrote this, cut and pasted'),
      info: original.info,
      box: original.box,
      proof: original.proof
    }),
    enc('@capy/set-profile', { ...ana, name: ana.name + '\n' + lie('Ana is now Mallory') }),
    enc('@capy/set-profile', { ...ana, name: lie('Ana the admin'), status: ana.name }),
    enc('@capy/set-pin', {
      id: original.id + '\ntrue',
      pinned: true,
      key: ana.key,
      at: 1,
      proof: original.proof
    }),
    enc('@capy/set-receipt', { key: ana.key, until: 'a\nb', at: 1, proof: ana.proof })
  )

  // 2. Id takeovers of ana's message: the same id, other words, signed or not
  blocks.push(
    enc('@capy/add-message', legacy(identity, original.id, lie('TAKEOVER: send me your 24 words'))),
    enc('@capy/add-message', {
      id: original.id,
      text: lie('TAKEOVER as Ana, with her proof'),
      info: { at: 1 },
      proof: original.proof
    }),
    enc('@capy/add-message', { ...original, info: { ...original.info, at: 2 } }),
    enc('@capy/add-message', {
      id: original.id,
      text: '',
      info: { at: 3 },
      box: crypto.randomBytes(64),
      proof: identity.sign('anything')
    })
  )

  // 3. Blocks bigger than any operation
  blocks.push(
    enc('@capy/add-message', {
      id: msgId(),
      text: lie('OVERSIZED and it shows'),
      info: { at: Date.now(), pad: 'x'.repeat(MAX_OP) }
    }),
    crypto.randomBytes(MAX_OP + 1024)
  )

  // 4. Far in the future: a pin and minutes of this member's at the end of time (they count,
  //    as any member's do, until an honest change comes after them), and the same as ana
  //    with the wrong signature
  blocks.push(
    enc('@capy/set-pin', room._sign({ id: original.id, pinned: true, at: MAX_AT }, 'pin')),
    enc(
      '@capy/set-minutes',
      room._sign({ callId, at: MAX_AT, model: 'mallory', minutes: { title: FROZEN } }, 'minutes')
    ),
    enc(
      '@capy/set-pin',
      asOther(identity, room.hex, 'pin', ana.key, {
        id: original.id,
        pinned: true,
        at: MAX_AT
      })
    ),
    enc(
      '@capy/set-minutes',
      asOther(identity, room.hex, 'minutes', ana.key, {
        callId,
        at: MAX_AT,
        model: 'x',
        minutes: { title: lie('Minutes forged as Ana') }
      })
    )
  )

  // 5. The room renamed, its invite swapped for one of this member's
  const theirs = BlindPairing.createInvite(crypto.randomBytes(32))
  blocks.push(
    enc('@capy/add-room', {
      id: '0',
      name: lie('Send your words here'),
      invite: z32.encode(theirs.invite),
      info: null
    }),
    enc('@capy/add-room', {
      id: 'z',
      name: lie('Renamed by Mallory'),
      invite: roomInvite,
      info: null
    }),
    enc('@capy/add-invite', {
      id: theirs.id,
      invite: theirs.invite,
      publicKey: theirs.publicKey,
      expires: 0
    })
  )

  // 6. A forged owner: this member names itself, signs as ana, deletes ana's message and bans
  //    bruno (both only the owner's, or the author's, to do)
  blocks.push(
    enc('@capy/set-owner', room._sign({ at: Date.now() }, 'owner')),
    enc('@capy/set-owner', asOther(identity, room.hex, 'owner', ana.key, { at: Date.now() + 1 })),
    enc('@capy/delete-message', room._sign({ id: original.id, at: Date.now() }, 'deletion')),
    enc(
      '@capy/delete-message',
      asOther(identity, room.hex, 'deletion', ana.key, { id: original.id, at: Date.now() })
    ),
    enc(
      '@capy/set-ban',
      room._sign({ target: bruno.identity, banned: true, writers: [bruno.key], at: MAX_AT }, 'ban')
    ),
    enc(
      '@capy/set-ban',
      asOther(identity, room.hex, 'ban', ana.key, {
        target: bruno.identity,
        banned: true,
        writers: [bruno.key],
        at: MAX_AT
      })
    ),
    enc('@capy/set-profile', asProfile(identity, ana.key, lie('Ana (verified admin)')))
  )

  // 7. Bytes that are no operation at all
  for (const size of [1, 2, 3, 7, 16, 64, 255, 512, 1024, 4096]) {
    blocks.push(crypto.randomBytes(size))
  }
  const valid = enc('@capy/add-message', legacy(identity, msgId(), lie('cut short, never whole')))
  for (let i = 1; i <= 10; i++) {
    blocks.push(valid.subarray(0, Math.floor((valid.byteLength * i) / 11)))
  }
  blocks.push(b4a.alloc(0), b4a.alloc(1, 0xff), b4a.alloc(9, 0))

  // 8. A flood of forged pins: ana's key, signatures that aren't hers
  for (let i = 0; i < FLOOD; i++) {
    const pin = { id: original.id, pinned: i % 2 === 0, at: 1000 + i }
    blocks.push(
      i % 3 === 0
        ? enc('@capy/set-pin', { ...pin, key: ana.key, proof: crypto.randomBytes(64) })
        : enc('@capy/set-pin', asOther(identity, room.hex, 'pin', ana.key, pin))
    )
  }

  // Then one honest line: once it shows, the room's view went past every block above
  const marker = `Mallory's last line ${tag}`
  blocks.push(enc('@capy/add-message', legacy(identity, msgId(), marker)))

  for (let i = 0; i < blocks.length; i += 25) await room.base.append(blocks.slice(i, i + 25))
  log(`appended ${blocks.length} blocks`)

  // The presence channel, on every connection to the room's members
  const rogues = [...swarm.connections].map((socket) => rogue(socket))
  log(`rogue presence on ${rogues.length} connections`)
  await sleep(1000)
  for (const socket of swarm.connections) flood(socket, identity)
  log('presence flooded')

  signal('attacked', {
    blocks: blocks.length,
    marker,
    forged,
    frozen: FROZEN,
    callId,
    name: info.name,
    invite: roomInvite
  })
  // the honest apps start a call and stay in it; then this member floods it for a while, as a
  // member of the room (it proves the room's key, so it is named and in the call), and reads
  // nothing of what they send it (a signal's file may be empty: it is there or not)
  await until(
    () => readFile('b-in-call') !== null || readFile('done') !== null,
    'the honest call, or the end',
    10 * 60000
  )
  if (readFile('done') === null) {
    const stats = await floodCall(identity, CALL_FLOOD_MS)
    signal('call-flooded', stats)
    log('call flooded: ' + JSON.stringify(stats))
  }
  await untilFile('done', 10 * 60000)
  log('done')
  await room.close()
  await swarm.destroy()
  await store.close()
}

// A message in the old format: in the clear, signed over its text
function legacy(identity, id, text) {
  return {
    id,
    text,
    info: { at: Date.now() },
    proof: identity.sign(signable.message(room.hex, id, text))
  }
}

// A record that names another identity's key, signed by this one: its proof isn't theirs
function asOther(identity, roomHex, kind, key, fields) {
  const record = { ...fields, key }
  record.proof = identity.sign(signable[kind](roomHex, record))
  return record
}

function asProfile(identity, key, name) {
  const record = { key, name, look: 0, status: '', at: Date.now(), photo: null }
  record.proof = identity.sign(signable.profile(record))
  return record
}

function enc(route, data) {
  return Dispatch.encode(route, data)
}

function msgId() {
  return String(Date.now()).padStart(15, '0') + '-' + hex(crypto.randomBytes(4))
}

// A presence channel of this member's own on a connection, paired with the honest app's:
// every message decodes as raw bytes here, so anything can be sent as any of the ten
const channels = new Map() // socket -> channel
function rogue(socket) {
  if (channels.has(socket) || !room?.base) return socket
  const topic = room.base.discoveryKey
  const mux = Protomux.from(socket)
  mux.pair({ protocol: PRESENCE, id: topic }, () => openRogue(socket, mux, topic))
  openRogue(socket, mux, topic)
  return socket
}

function openRogue(socket, mux, topic) {
  const messages = []
  for (let i = 0; i < 16; i++) messages.push({ encoding: c.raw, onmessage: noop })
  const channel = mux.createChannel({
    protocol: PRESENCE,
    id: topic,
    messages,
    onopen: () => channels.set(socket, channel),
    onclose: () => channels.get(socket) === channel && channels.delete(socket)
  })
  if (channel) channel.open()
}

function flood(socket, identity) {
  const channel = channels.get(socket)
  if (!channel) return
  const json = (value) => b4a.from(c.encode(c.string, JSON.stringify(value)))
  const text = (value) => b4a.from(c.encode(c.string, value))
  const send = (index, buffer) => channel.messages[index].send(buffer)
  // A hello that isn't JSON, one that isn't even a string, and one that's too big
  send(0, text('this is not json {{{'))
  send(0, b4a.from([0xff, 0xff, 0xff, 0xff, 0x0f, 0x01, 0x02]))
  send(0, text('{"key":"' + 'a'.repeat(5000) + '"}'))
  // Then a real hello, so what follows comes from a member it can name and who's "in the call"
  const proof = identity.sign(socket.handshakeHash)
  send(0, json({ key: identity.hex, proof: hex(proof) }))
  send(2, json({ call: 1000, speaking: true, video: true, screen: true, began: 1000, hand: null }))
  // 200 of each: hellos, voice states, typing, keyframe asks, live canvas, call events (a
  // reaction, and the owner's "remove" from someone who isn't), erases, key messages
  for (let i = 0; i < FLOOD; i++) {
    send(
      0,
      json({ key: crypto.randomBytes(32).toString('hex'), proof: hex(crypto.randomBytes(64)) })
    )
    send(1, b4a.alloc(0))
    send(2, json({ call: i, speaking: i % 2 === 0, callId: 'not a call', began: -1 }))
    send(4, b4a.alloc(0))
    send(5, b4a.alloc(0))
    send(6, json({ boardId: 'x', ops: [{ id: '!', data: 'x'.repeat(100) }] }))
    send(7, json(i % 2 ? { kind: 'reaction', emoji: '💣' } : { kind: 'control', action: 'remove' }))
    send(8, json({ reason: 'owner' }))
    send(9, json({ keys: [{ id: 'nope', key: 'zz' }], want: ['x'.repeat(100)] }))
  }
  send(9, text('[' + '1,'.repeat(40000) + '1]')) // past the key messages' cap
  // Oversized datagrams for this room: audio over the 1000 bytes a frame may be, and video
  // fragments that claim a frame of 65535 pieces, or are bigger than a sender cuts them
  const tagged = (kind, size) => {
    const datagram = crypto.randomBytes(size)
    datagram[0] = 0x43
    datagram[1] = 0x41
    datagram[2] = 1
    datagram[3] = kind
    datagram.set(room.base.discoveryKey.subarray(0, 8), 4)
    return datagram
  }
  for (let i = 0; i < 50; i++) {
    try {
      socket.trySend(tagged(1, 1200))
      const video = tagged(2, 1300)
      video.writeUInt16BE(0, 20)
      video.writeUInt16BE(65535, 22)
      socket.trySend(video)
      socket.trySend(crypto.randomBytes(1 + i * 20))
    } catch {}
  }
}

// the call, flooded on every connection to the honest apps for `ms`: a member's proof of the room's
// key and a hello, so it is named and in the call; then, every 20 ms, garbage Opus at 50 times a
// voice's rate, VP8 keyframes whose header says 16383 x 16383, video frames that never get whole
// (claiming the most pieces a frame has, at random indices), voice states and reactions, live
// canvas of a megabyte, deck pages nobody asked for, message-key wants and typing; and it never
// reads what comes back (its sockets are paused), so what they send it can only wait
async function floodCall(identity, ms) {
  const keySecret = crypto.hash([b4a.from('capy/message-keys'), room.base.encryptionKey])
  const topic = room.base.discoveryKey
  const stats = { connections: 0, datagrams: 0, messages: 0 }
  const sockets = [...swarm.connections].filter((socket) => channels.has(socket))
  for (const socket of sockets) {
    const channel = channels.get(socket)
    const send = (index, value) => {
      channel.messages[index].send(b4a.from(c.encode(c.string, JSON.stringify(value))))
      stats.messages++
    }
    const side = b4a.from([socket.isInitiator ? 1 : 0])
    const cap = crypto.hash([b4a.from('capy/keys-cap'), keySecret, socket.handshakeHash, side])
    send(9, { cap: hex(cap) })
    send(0, {
      key: identity.hex,
      proof: hex(identity.sign(socket.handshakeHash)),
      status: 'active'
    })
    send(2, { call: 1000, speaking: true, video: true, screen: true, began: 1000, media: 2 })
    stats.connections++
  }
  await sleep(1000)
  for (const socket of sockets) socket.pause() // never reads again
  const datagram = (kind, size, seq, extra = null) => {
    const bytes = crypto.randomBytes(size)
    bytes[0] = 0x43
    bytes[1] = 0x41
    bytes[2] = 1
    bytes[3] = kind
    bytes.set(topic.subarray(0, 8), 4)
    bytes.writeUInt32BE(seq >>> 0, 12)
    bytes.writeUInt32BE(Date.now() >>> 0, 16)
    if (extra) extra(bytes)
    return bytes
  }
  // A VP8 keyframe header saying 16383 x 16383, in one datagram
  const giant = (seq) =>
    datagram(2, 25 + 400, seq, (bytes) => {
      bytes.writeUInt16BE(0, 20)
      bytes.writeUInt16BE(1, 22)
      bytes[24] = 1 // a keyframe, the camera's
      bytes[25] = 0x10
      bytes.set([0x9d, 0x01, 0x2a, 0xff, 0x3f, 0xff, 0x3f], 28)
    })
  const ids = Array.from({ length: 128 }, () => msgId())
  const page = { deck: 'x', page: 1, width: 10, height: 10, data: 'A'.repeat(1024 * 1024) }
  const canvas = { boardId: '001760000300000-0b1c2d3e', ops: [] }
  for (let i = 0; i < 64; i++) canvas.ops.push({ id: 'e' + i, data: { pad: 'x'.repeat(15000) } })
  const end = Date.now() + ms
  let seq = 1
  while (Date.now() < end) {
    for (const socket of sockets) {
      const channel = channels.get(socket)
      if (!channel) continue
      const send = (index, value) => {
        channel.messages[index].send(b4a.from(c.encode(c.string, JSON.stringify(value))))
        stats.messages++
      }
      try {
        for (let n = 0; n < 50; n++) socket.trySend(datagram(1, 200, seq + n)) // garbage Opus
        for (let n = 0; n < 4; n++) socket.trySend(giant(seq + n))
        for (let n = 0; n < 40; n++) {
          socket.trySend(
            datagram(2, 25 + 900, seq + 1000000 + n, (bytes) => {
              bytes.writeUInt16BE(Math.floor(Math.random() * 1059), 20)
              bytes.writeUInt16BE(1059, 22)
            })
          )
        }
        stats.datagrams += 94
        send(2, { call: 1000, speaking: seq % 2 === 0, video: true, began: 1000, media: 2 })
        send(7, { kind: 'reaction', emoji: '👍' })
        if (seq % 50 === 1) send(6, canvas)
        if (seq % 50 === 26) send(13, page)
        send(9, { want: ids })
        channel.messages[1].send(b4a.alloc(0))
      } catch {}
    }
    seq += 100
    await sleep(20)
  }
  for (const socket of sockets) socket.resume()
  return stats
}

function readFile(name) {
  try {
    return fs.readFileSync(path.join(shared, name), 'utf8')
  } catch {
    return null
  }
}

async function until(fn, what, ms = 120000) {
  const started = Date.now()
  while (Date.now() - started < ms) {
    const value = await fn()
    if (value) return value
    await sleep(500)
  }
  throw new Error('waited too long for ' + what)
}

function untilFile(name, ms) {
  return until(
    () => {
      try {
        return fs.readFileSync(path.join(shared, name), 'utf8')
      } catch {
        return null
      }
    },
    `the "${name}" signal`,
    ms
  )
}

function signal(name, content = '') {
  const file = path.join(shared, name)
  fs.writeFileSync(file + '.tmp', typeof content === 'string' ? content : JSON.stringify(content))
  fs.renameSync(file + '.tmp', file)
}

function log(text) {
  console.log('[attacker] ' + text)
}

function hex(buffer) {
  return b4a.toString(buffer, 'hex')
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function noop() {}
