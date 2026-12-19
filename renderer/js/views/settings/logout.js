// Leaving this computer. Not a tab: the "Log out" row at the bottom of Settings' menu
// opens a plain confirm, and "Log out and erase" sits at the bottom of Privacy & security, out
// of the way. "Log out": this computer forgets the 24 words and keeps everything else, so the
// same words open it again at once. "Log out and erase": first nothing here can open the
// account any more (its keys are destroyed), then all Capy kept of it here goes, the words last
// (workers/lib/erase.js). The rooms stay with the people in them and on your other devices, and
// the words bring them back from there.
// A device linked from another one has no words to forget: logging out there leaves
// the account for good and erases what it kept (its own key with it), so it can only come back as
// a new device, linked again; its confirms say so.
// Each confirm stays up, its button busy, from the click until
// the cover takes the window (views/leaving.js), which holds it until the worker answers and says
// so when it fails. The words aren't shown in the first run any more, so a Log out on a
// device whose words were never checked here offers "Save my words first", and a warning that
// says it plainly when they were never even shown (js/reminders.js)
import * as events from '../../events.js'
import { getMe, onMe } from '../../me.js'
import { t } from '../../i18n.js'
import { fitLabel } from '../../ui/fit.js'
import * as reminders from '../../reminders.js'
import { leave, onThisDevice as device } from '../leaving.js'
import { confirmDialog } from './dialog.js'
import { panel, rows, row, button, backupCheckedAt } from './ui.js'
import { getDevices } from './device-list.js'
import { wordsDeviceOf } from './device-facts.js'

// This device was linked from another one: it has no words of its own
const linkedHere = () => getMe()?.words === false

// the words never checked here (Check 3 words), and never shown here at all, for an
// identity whose path started here (the first run, which doesn't show them)
function wordsPath() {
  const me = getMe()
  const checked = Boolean(me && backupCheckedAt(me.key))
  return { checked, neverShown: Boolean(me) && reminders.neverShown(me.key, checked) }
}

const NEVER_SAVED = () =>
  t(
    'You haven’t saved your 24 words on this computer. After Log out nothing here can open this account again until they’re typed, and nobody can reset them.'
  )

// The menu's row: the confirm says what really happens, and a tick on the words guards it
export async function confirmLogout() {
  if (linkedHere()) return confirmLeave()
  const { checked, neverShown } = wordsPath()
  const held = await confirmDialog({
    title: t('Log out?'),
    body: [
      t('Capy forgets your 24 words {where}.', { where: device() }),
      t('Your rooms stay here and open again when you log in with the same words.')
    ],
    warning: neverShown
      ? NEVER_SAVED()
      : t('Without your 24 words, nobody can bring this account back. Not even us.'),
    check: t('I have my 24 words written down'),
    // never checked here: the words first, in Settings → Recovery words
    extra: checked
      ? null
      : {
          label: t('Save my words first'),
          onClick: () => events.emit('open-settings', { tab: 'recovery', intent: 'reveal' })
        },
    confirmLabel: t('Log out'),
    danger: true,
    hold: true
  })
  if (held) leave({ kind: 'logout', held })
}

// Log out on a linked device: it leaves the account and erases what it kept
async function confirmLeave() {
  const keeper = wordsDeviceOf(getDevices() || [])
  const held = await confirmDialog({
    title: t('Log out?'),
    body: [
      t(
        'This device leaves your account and erases what it kept. Your account stays on your other devices.'
      ),
      keeper
        ? t(
            'Your 24 words aren’t on this device, so it can’t come back as the same device: to use Capy here again, link it from {name}.',
            { name: keeper.name }
          )
        : t(
            'Your 24 words aren’t on this device, so it can’t come back as the same device: to use Capy here again, link it from the device that keeps your 24 words.'
          )
    ],
    confirmLabel: t('Log out and erase'),
    danger: true,
    hold: true
  })
  if (!held) return
  events.emit('erase-here', { key: getMe()?.key })
  leave({ kind: 'leave', held })
}

// The quiet section at the bottom of Privacy & security: one row and its button, which turns
// into "Erasing…" while the worker erases (the width of the longer label, so nothing moves)
export function erasePanel() {
  const label = fitLabel([t('Log out and erase'), t('Erasing…')])
  const erase = button('', 'btn btn--danger')
  erase.append(label.element)
  erase.addEventListener('click', confirmErase)

  const section = panel(
    {
      title: t('Erase this computer’s copy'),
      description: t(
        'For when this computer is leaving your hands. Everything Capy kept for this account here goes; your rooms stay with the other people in them and on your other devices.'
      ),
      tone: 'danger'
    },
    rows(
      row({
        icon: 'trash',
        tone: 'danger',
        title: t('Log out and erase'),
        description: t('Removes everything Capy kept for this account on this computer.'),
        actions: [erase]
      })
    )
  )

  async function confirmErase() {
    if (!(await confirmEraseHere())) return
    erase.disabled = true
    label.show(t('Erasing…'))
  }

  // Logged out (or in again), or a log out that failed and was left: the button is as it was
  const reset = () => {
    erase.disabled = false
    label.show(t('Log out and erase'))
  }
  onMe(reset)
  events.on('leaving-ended', ({ ok } = {}) => {
    if (!ok) reset()
  })

  return section
}

// The same on a linked device: no words to remove or to come back with, and no tick
function linkedErase() {
  return {
    title: t('Log out and erase this computer’s copy?'),
    body: [
      t(
        'Capy first destroys what opens this account {where}, then removes everything it kept of it here: every room, message and file, its secure rooms and this device’s own key.',
        { where: device() }
      ),
      t(
        'Nothing is removed anywhere else: your rooms stay with the other people in them and on your other devices. To use Capy here again, link this computer from the device that keeps your 24 words.'
      ),
      t(
        'Not reached: copies you saved outside Capy, and what the disk keeps of removed files until it reuses the space (full-disk encryption covers that). Other accounts on this computer stay as they are.'
      )
    ],
    warning: t(
      'This device leaves your account for good: it can come back only as a new device, linked again.'
    ),
    confirmLabel: t('Log out and erase'),
    danger: true,
    hold: true
  }
}

// The erase's confirm, and the erase once confirmed, from the panel above (never from the
// lock screen, whose "Forgot your PIN?" asks for proof instead). True when the erase started. Its
// PIN goes with it: the worker tells main once the erase is done (electron/lockstate.js)
export async function confirmEraseHere() {
  const linked = linkedHere()
  const { neverShown } = wordsPath()
  const held = await confirmDialog(
    linked
      ? linkedErase()
      : {
          title: t('Log out and erase this computer’s copy?'),
          body: [
            t(
              'Capy first destroys what opens this account {where}, then removes everything it kept of it here: every room, message and file, its secure rooms and your 24 words.',
              { where: device() }
            ),
            t(
              'Nothing is removed anywhere else: your rooms stay with the other people in them and on your other devices. Log in with the same words and they come back from there.'
            ),
            t(
              'Not reached: copies you saved outside Capy, and what the disk keeps of removed files until it reuses the space (full-disk encryption covers that). Other accounts on this computer stay as they are.'
            )
          ],
          warning: neverShown
            ? NEVER_SAVED()
            : t(
                'Without your 24 words, nothing brings this account back to this computer. Not even us.'
              ),
          check: t('I have my 24 words written down'),
          confirmLabel: t('Log out and erase'),
          danger: true,
          hold: true
        }
  )
  if (!held) return false
  // What the window kept of this identity's rooms goes with it (views/chat.js)
  events.emit('erase-here', { key: getMe()?.key })
  leave({ kind: linked ? 'leave' : 'erase', held })
  return true
}
