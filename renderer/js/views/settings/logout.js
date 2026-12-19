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

const linkedHere = () => getMe()?.words === false

function wordsPath() {
  const me = getMe()
  const checked = Boolean(me && backupCheckedAt(me.key))
  return { checked, neverShown: Boolean(me) && reminders.neverShown(me.key, checked) }
}

const NEVER_SAVED = () =>
  t(
    'You haven’t saved your 24 words on this computer. After Log out nothing here can open this account again until they’re typed, and nobody can reset them.'
  )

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
  events.emit('erase-here', { key: getMe()?.key })
  leave({ kind: linked ? 'leave' : 'erase', held })
  return true
}
