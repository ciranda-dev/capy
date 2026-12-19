const test = require('brittle')
const fs = require('fs')
const path = require('path')

// The window's last checks on what other people's apps send: renderer/js/media/guard.js (what goes
// to a decoder) and renderer/js/views/chat/drafts.js (what you typed survives a reload of the
// window). They are ES modules with no imports, so each is read and evaluated here with a stand-in
// window, as test/bus.js does

function load(file, names, window = {}) {
  const source = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', file), 'utf8')
  const body = source.replace(/^export /gm, '')
  // eslint-disable-next-line no-new-func
  return new Function('window', body + '\nreturn { ' + names.join(', ') + ' }')(window)
}

const guard = load('media/guard.js', ['vp8Size', 'decodable', 'MAX_SIDE', 'MAX_AREA'])

// A VP8 keyframe's first ten bytes, with the size it says (RFC 6386, 9.1)
function keyframe(width, height, start = [0x9d, 0x01, 0x2a]) {
  const bytes = new Uint8Array(20)
  bytes[0] = 0x10 // the frame tag, its low bit 0: a keyframe
  bytes.set(start, 3)
  bytes[6] = width & 0xff
  bytes[7] = (width >> 8) & 0x3f
  bytes[8] = height & 0xff
  bytes[9] = (height >> 8) & 0x3f
  return bytes
}

test('should read the size a VP8 keyframe says it has', (t) => {
  t.alike(guard.vp8Size(keyframe(1280, 720)), { width: 1280, height: 720 })
  t.is(guard.vp8Size(null), null)
  t.is(guard.vp8Size(new Uint8Array(4)), null, 'too short')
  const inter = keyframe(640, 360)
  inter[0] = 0x11
  t.is(guard.vp8Size(inter), null, 'an interframe has none')
  t.is(guard.vp8Size(keyframe(640, 360, [0, 0, 0])), null, 'no start code')
})

test('should send no keyframe of a size no app sends to the decoder', (t) => {
  t.ok(guard.decodable(keyframe(1280, 720), true), 'a camera')
  t.ok(guard.decodable(keyframe(1920, 1080), true), 'a screen')
  t.ok(guard.decodable(keyframe(1920, 3414), true), 'a portrait screen')
  t.absent(guard.decodable(keyframe(16383, 16383), true), 'a gigabyte of picture')
  t.absent(guard.decodable(keyframe(4096, 4096), true), 'within each side, past the area')
  t.absent(guard.decodable(keyframe(5000, 10), true), 'past a side')
  t.absent(guard.decodable(keyframe(0, 720), true), 'no width')
  t.absent(guard.decodable(new Uint8Array(3), true), 'a keyframe that says nothing')
  t.ok(guard.decodable(new Uint8Array(3), false), 'an interframe goes on')
  t.ok(guard.MAX_AREA <= guard.MAX_SIDE * guard.MAX_SIDE)
})

function storage({ broken = false } = {}) {
  const items = new Map()
  return {
    items,
    getItem: (key) => {
      if (broken) throw new Error('blocked')
      return items.has(key) ? items.get(key) : null
    },
    setItem: (key, value) => {
      if (broken) throw new Error('full')
      items.set(key, String(value))
    },
    removeItem: (key) => items.delete(key),
    get length() {
      return items.size
    },
    key: (i) => [...items.keys()][i] ?? null
  }
}

const NAMES = ['saveDraft', 'sending', 'arrived', 'draftOf', 'forget']

test('should keep what you typed in each room through a reload of the window', (t) => {
  const session = storage()
  const drafts = load('views/chat/drafts.js', NAMES, { sessionStorage: session })
  const room = { id: 'r1' }
  drafts.saveDraft(room, 'half a thought')
  t.is(session.items.get('capy:draft:r1'), 'half a thought', 'in the window’s session')
  // the window loads again: a new page reads the same session
  const again = load('views/chat/drafts.js', NAMES, { sessionStorage: session })
  t.is(again.draftOf(room), 'half a thought', 'and comes back')
  t.is(again.draftOf({ id: 'r2' }), '', 'each room its own')
  drafts.saveDraft(room, '')
  t.is(drafts.draftOf(room), '')
  drafts.saveDraft(null, 'x')
  t.is(drafts.draftOf(null), '')
  drafts.saveDraft(room, 'y'.repeat(20000))
  t.is(drafts.draftOf(room).length, 8192, 'never more than the composer holds')
})

test('should keep a message sent while the worker was away until the room shows it', (t) => {
  const session = storage()
  const drafts = load('views/chat/drafts.js', NAMES, { sessionStorage: session })
  const room = { id: 'r1' }
  drafts.saveDraft(room, 'hello')
  drafts.sending(room, 'hello')
  t.is(session.items.get('capy:draft:r1'), undefined, 'no longer a draft')
  t.is(drafts.draftOf(room), 'hello', 'but kept as unsent')
  t.is(drafts.arrived(room, [{ text: 'other' }]), null, 'not yet there')
  t.is(drafts.arrived(room, 'nope'), null)
  t.is(drafts.arrived(null, []), null)
  t.is(drafts.arrived(room, [{ text: 'hello' }]), 'hello', 'there: let go of it')
  t.is(drafts.draftOf(room), '')
  t.is(drafts.arrived(room, [{ text: 'hello' }]), null, 'once')
  drafts.sending(null, 'x')
  drafts.saveDraft(room, 'gone')
  drafts.forget(room)
  drafts.forget(null)
  t.is(drafts.draftOf(room), '', 'a room forgotten keeps nothing')
})

test('should keep a secure room’s draft in the page only, and live with no storage', (t) => {
  const session = storage()
  const drafts = load('views/chat/drafts.js', NAMES, { sessionStorage: session })
  const secure = { id: 's1', secure: true }
  drafts.saveDraft(secure, 'between us')
  t.is(session.items.size, 0, 'nothing of a secure room in storage')
  t.is(drafts.draftOf(secure), 'between us', 'it stays while the page does')
  drafts.saveDraft(secure, '')
  t.is(drafts.draftOf(secure), '')

  const blocked = load('views/chat/drafts.js', NAMES, { sessionStorage: storage({ broken: true }) })
  blocked.saveDraft({ id: 'r' }, 'x')
  t.is(blocked.draftOf({ id: 'r' }), '', 'blocked storage: the composer keeps it alone')
  const none = load('views/chat/drafts.js', NAMES, {
    get sessionStorage() {
      throw new Error('no storage here')
    }
  })
  none.saveDraft({ id: 'r' }, 'x')
  t.is(none.draftOf({ id: 'r' }), '')
})

test('should keep each thread’s reply apart, and forget a room with its threads', (t) => {
  const session = storage()
  const drafts = load('views/chat/drafts.js', NAMES, { sessionStorage: session })
  const room = { id: 'r1' }
  const secure = { id: 's1', secure: true }
  drafts.saveDraft(room, 'in the room')
  drafts.saveDraft(room, 'in a thread', 'root-1')
  drafts.saveDraft(secure, 'a secure reply', 'root-2')
  t.is(drafts.draftOf(room), 'in the room')
  t.is(drafts.draftOf(room, 'root-1'), 'in a thread', 'each thread its own')
  t.is(drafts.draftOf(room, 'root-9'), '')
  t.is(drafts.draftOf(secure, 'root-2'), 'a secure reply')
  t.absent(
    [...session.items.keys()].some((key) => key.includes('s1')),
    'a secure room’s in memory'
  )
  drafts.sending(room, 'a reply', 'root-1')
  t.is(drafts.draftOf(room, 'root-1'), 'a reply', 'kept as unsent')
  t.is(drafts.arrived(room, [{ text: 'a reply' }], 'root-1'), 'a reply')
  drafts.saveDraft(room, 'again', 'root-1')
  drafts.saveDraft({ id: 'r10' }, 'another room')
  drafts.forget(room)
  drafts.forget(secure)
  t.is(drafts.draftOf(room), '')
  t.is(drafts.draftOf(room, 'root-1'), '', 'its threads too')
  t.is(drafts.draftOf(secure, 'root-2'), '')
  t.is(drafts.draftOf({ id: 'r10' }), 'another room', 'and nothing of a room whose id starts alike')
})

const CARRY = [...NAMES, 'carry', 'restoreCarried', 'dropCarried', 'forgetAll']

test('should carry the drafts through an update restart, for the same identity only', (t) => {
  const local = storage()
  const before = storage()
  const drafts = load('views/chat/drafts.js', CARRY, {
    sessionStorage: before,
    localStorage: local
  })
  const room = { id: 'r1' }
  const secure = { id: 's1', secure: true }
  drafts.saveDraft(room, 'half a thought')
  drafts.saveDraft(room, 'a reply', 'root-1')
  drafts.saveDraft(secure, 'between us')
  t.is(drafts.carry('ana', 1000), true, 'right before the update goes in')
  const carried = JSON.parse(local.items.get('capy:drafts-carried'))
  t.is(carried.identity, 'ana')
  t.alike(Object.keys(carried.drafts).sort(), ['capy:draft:r1', 'capy:draft:r1:root-1'])
  t.absent(JSON.stringify(carried).includes('between us'), 'never a secure room’s')

  // Capy is back: a new window, a new session
  const after = storage()
  const back = load('views/chat/drafts.js', CARRY, { sessionStorage: after, localStorage: local })
  t.is(back.restoreCarried('ana', 1000 + 5000), 2)
  t.is(back.draftOf(room), 'half a thought', 'what you were writing is there again')
  t.is(back.draftOf(room, 'root-1'), 'a reply')
  t.is(local.items.has('capy:drafts-carried'), false, 'and the carried copy is gone')
  t.is(back.restoreCarried('ana', 9000), 0, 'once')

  // someone else here, or too late: dropped unread
  drafts.carry('ana', 1000)
  t.is(back.restoreCarried('bo', 2000), 0, 'another identity gets nothing')
  t.is(local.items.has('capy:drafts-carried'), false)
  drafts.carry('ana', 1000)
  t.is(back.restoreCarried('ana', 1000 + 61 * 60 * 1000), 0, 'over an hour later: gone')
  drafts.carry('ana', 5000)
  t.is(back.restoreCarried('ana', 1000), 0, 'from the future: not trusted')
  // what the window has already wins
  const kept = storage()
  const busy = load('views/chat/drafts.js', CARRY, { sessionStorage: kept, localStorage: local })
  busy.saveDraft(room, 'newer')
  drafts.carry('ana', 1000)
  t.is(busy.restoreCarried('ana', 2000), 1)
  t.is(busy.draftOf(room), 'newer')
  // an update that didn't go in carries nothing
  drafts.carry('ana', 1000)
  drafts.dropCarried()
  t.is(local.items.has('capy:drafts-carried'), false)
  // nothing to carry, no identity, odd copies, no storage
  const empty = load('views/chat/drafts.js', CARRY, {
    sessionStorage: storage(),
    localStorage: local
  })
  t.is(empty.carry('ana', 1), false, 'nothing written')
  t.is(drafts.carry('', 1), false, 'nobody')
  local.items.set(
    'capy:drafts-carried',
    '{"identity":"ana","at":1,"drafts":{"other":"x","capy:draft:r9":5}}'
  )
  t.is(empty.restoreCarried('ana', 2), 0, 'only drafts, only text')
  local.items.set('capy:drafts-carried', 'not json')
  t.is(empty.restoreCarried('ana', 2), 0)
  t.is(empty.restoreCarried('ana', 2), 0, 'nothing carried')
  const full = load('views/chat/drafts.js', CARRY, {
    sessionStorage: before,
    localStorage: storage({ broken: true })
  })
  t.is(full.carry('ana', 1), false, 'full: the drafts stay with the window')
  t.is(full.restoreCarried('ana', 1), 0)
  full.dropCarried()
})

test('should keep no draft through a log out', (t) => {
  const local = storage()
  const session = storage()
  const drafts = load('views/chat/drafts.js', CARRY, {
    sessionStorage: session,
    localStorage: local
  })
  drafts.saveDraft({ id: 'r1' }, 'mine')
  drafts.saveDraft({ id: 's1', secure: true }, 'secret')
  drafts.carry('ana', 1)
  session.items.set('capy:other', 'a setting')
  drafts.forgetAll()
  t.is(drafts.draftOf({ id: 'r1' }), '')
  t.is(drafts.draftOf({ id: 's1', secure: true }), '')
  t.is(local.items.has('capy:drafts-carried'), false)
  t.is(session.items.get('capy:other'), 'a setting', 'only drafts go')
  const blocked = load('views/chat/drafts.js', CARRY, {
    get sessionStorage() {
      throw new Error('no storage here')
    }
  })
  blocked.forgetAll()
})
