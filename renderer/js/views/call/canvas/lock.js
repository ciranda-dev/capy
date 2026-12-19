// What the board is: its own element (its template, the flag older apps set to lock it, whether dots
// are on) and the room's lock of it, which every device enforces
import { BOARD } from './boards.js'
import { attempt, numberOf, textOf } from '../../../safe.js'
import { t } from '../../../i18n.js'

// onLock(locked) locks or unlocks the board for everyone
export function createLock({ me, who, readOnly, live, change, settle, selection, flash, onLock }) {
  let roomLock = null // the room's lock of the board, { by, at, may }, or null

  function meta() {
    return live(BOARD)
  }

  // Locked: by the room's lock, or the board's own flag older apps set, which only honest apps
  // respect and anyone takes off
  function boardLocked() {
    return !readOnly && (!!roomLock || !!meta()?.locked)
  }

  // Locked by the room for someone this identity isn't: whoever locked it, the room's owner or
  // an admin. Nothing of this device's goes on the board then
  function lockedOut() {
    return !readOnly && !!roomLock && !roomLock.may
  }

  function toggleLock() {
    const locking = !boardLocked()
    // the room's lock, which every device enforces; an unlock only of a lock it has
    if (locking || roomLock) onLock(locking)
    // as it will stand, until the room says so (setLock)
    roomLock = locking ? { by: me.key, at: Date.now(), may: true } : null
    setMeta({ locked: locking }) // and the flag older apps respect
    selection.clear()
    flash(
      locking
        ? t(
            'The board is locked: only you, the room’s owner and its admins can change or unlock it'
          )
        : t('The board is unlocked')
    )
  }

  // What the lock's row says under it: who may change and unlock a board that is locked
  function lockNote() {
    if (!roomLock) return t('Locked from an older version of Capy: anyone can unlock it')
    if (roomLock.by === me.key) {
      return t('Only you, the room’s owner and its admins can change or unlock it')
    }
    const named = attempt(() => who(roomLock.by)?.name, '')
    const name = textOf(named, 120) || t('Someone')
    return t(
      'Locked by {name}. Only they, the room’s owner and its admins can change or unlock it',
      { name }
    )
  }

  function setMeta(props) {
    const next = { type: 'board', template: '', locked: false, dots: false, ...meta(), ...props }
    change(BOARD, next)
    settle([BOARD])
  }

  function frozen(id) {
    return readOnly || boardLocked() || !!live(id)?.locked
  }

  // The room's lock as the worker says it: null, or { by, at, may }; false when it didn't change
  function setLock(lock) {
    const next =
      lock && typeof lock === 'object' && typeof lock.by === 'string'
        ? { by: lock.by, at: numberOf(lock.at, 0), may: lock.may === true }
        : null
    if (JSON.stringify(next) === JSON.stringify(roomLock)) return false
    roomLock = next
    return true
  }

  return { meta, boardLocked, lockedOut, toggleLock, lockNote, setMeta, frozen, setLock }
}
