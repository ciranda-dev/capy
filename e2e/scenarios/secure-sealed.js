// A secure room's file sealed with the system's keychain, and its directory out of the system's
// backup. ana creates a secure room and sends a message: its room.json on disk is the sealed form
// (Electron's safeStorage, the Keychain on this Mac), with no key of the room in it in the clear,
// and its directory carries Time Machine's exclusion. Capy quits and starts again on the same
// storage: the room opens again from the sealed file, its message is there, a new one lands, and
// the file is still sealed
const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')
const kit = require('../lib/kit')

const ROOM = (h) => `Sealed ${h.tag}`
const BEFORE = (h) => `Before the restart ${h.tag}`
const AFTER = (h) => `After the restart ${h.tag}`
const EXCLUDE = 'com.apple.metadata:com_apple_backup_excludeItem'

module.exports = {
  order: 61,
  plan: [['ana'], ['ana-again']],
  timeout: 300000,
  speech: false,
  roles: {
    async ana(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.newRoomMenu('Create a secure room')
      await h.until(() => !!document.getElementById('create-capacity'), 'the secure room dialog')
      await h.type('#create-name', ROOM(h))
      await h.clickSelector('.modal-dialog button[type=submit].btn--primary')
      await h.roomOpen(ROOM(h))
      const roomId = await kit.roomIdOf(h, ROOM(h))
      h.signal('room-id', roomId)
      await h.sendMessage(BEFORE(h))
      await h.expectMessage(BEFORE(h))
      sealed(h, roomId)
      await outOfBackups(h, roomId)
    },

    async 'ana-again'(h) {
      h.check((await h.booted()) === 'main', 'opens signed in')
      const roomId = (await h.untilFile('room-id')).trim()
      await h.poll(
        () => (kit.latest(h, 'rooms')?.rooms || []).some((room) => room.id === roomId),
        'the secure room on the list again',
        60000
      )
      h.check(true, 'the secure room opened again from its sealed file')
      await h.openRoom(ROOM(h))
      await h.expectMessage(BEFORE(h), 60000)
      await h.sendMessage(AFTER(h))
      await h.expectMessage(AFTER(h))
      sealed(h, roomId)
      await outOfBackups(h, roomId)
    }
  }
}

function dirOf(h, roomId) {
  return path.join(h.storage, 'app-storage', 'secure-rooms', roomId)
}

// room.json is the sealed form: whose room and when it's erased, and the rest sealed
function sealed(h, roomId) {
  const text = fs.readFileSync(path.join(dirOf(h, roomId), 'room.json'), 'utf8')
  const saved = JSON.parse(text)
  h.check(saved.v === 2 && typeof saved.sealed === 'string', 'room.json is sealed (v 2)')
  h.check(
    !('key' in saved) && !('secretKey' in saved) && !text.includes('"key"'),
    'and holds no key of the room in the clear'
  )
}

// The directory carries Time Machine's exclusion (a Mac). This run's storage is under the
// system's temporary folder, which Time Machine skips anyway, so it's the mark that is checked
async function outOfBackups(h, roomId) {
  if (process.platform !== 'darwin') return h.check(true, 'no backup mark off a Mac')
  const dir = dirOf(h, roomId)
  const mark = await h.poll(() => {
    try {
      const attributes = execFileSync('xattr', ['-l', dir]).toString()
      return attributes.includes(EXCLUDE) && attributes
    } catch {
      return false
    }
  }, "the directory's backup exclusion")
  h.check(mark.includes('com.apple.backupd'), 'its directory is kept out of Time Machine')
}
