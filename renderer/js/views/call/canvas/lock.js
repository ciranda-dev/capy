import { BOARD } from './boards.js'
import { attempt, numberOf, textOf } from '../../../safe.js'
import { t } from '../../../i18n.js'

export function createLock({ me, who, readOnly, live, change, settle, selection, flash, onLock }) {
  let roomLock = null

  function meta() {
    return live(BOARD)
  }

  function boardLocked() {
    return !readOnly && (!!roomLock || !!meta()?.locked)
  }

  function lockedOut() {
    return !readOnly && !!roomLock && !roomLock.may
  }

  function toggleLock() {
    const locking = !boardLocked()
    if (locking || roomLock) onLock(locking)
    roomLock = locking ? { by: me.key, at: Date.now(), may: true } : null
    setMeta({ locked: locking })
    selection.clear()
    flash(
      locking
        ? t(
            'The board is locked: only you, the room’s owner and its admins can change or unlock it'
          )
        : t('The board is unlocked')
    )
  }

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
