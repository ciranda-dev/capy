import * as bus from '../../bus.js'
import * as settings from '../../settings.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { confirmDialog, guardPane } from './dialog.js'
import { attempt, each, safely } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { fitLabel } from '../../ui/fit.js'
import { el, append, hero, pill, panel, rows, row, button, capyTip, tile } from './ui.js'
import { getDevices, onDevices, askDevices } from './device-list.js'
import { openDeviceLink, askLinkState } from './device-link.js'
import { openWatchLink } from './watch-link.js'
import { openRename } from './device-rename.js'
import { confirmForgetWords } from './recovery.js'
import {
  iconOf,
  lineOf,
  ordered,
  addStateOf,
  wordsDeviceOf,
  removeTextOf,
  REMOVE_FOOT,
  signInsOf,
  twoWordsOf,
  dateOf
} from './device-facts.js'

export const id = 'devices'
export const label = () => t('Devices')
export const blurb = () => t("Where you're logged in")
export const navIcon = 'laptop'
export const tone = 3

const NOTICES = 'deviceNotices'

export const render = guardPane(build)

function build(root) {
  let devices = getDevices()

  const notices = el('div', 'dev-notices')
  const top = hero({ eyebrow: t('Devices'), title: t('Devices'), lede: '' })
  const lede = top.copy.querySelector('.set-hero__lede')
  const list = rows()
  const cleanup = button(t('Remove the ones never opened'), 'btn')
  cleanup.addEventListener(
    'click',
    safely(() => confirmCleanup())
  )

  const addLine = el('p', 'set-card__desc set-card__desc--2')
  addLine.id = 'devices-add-line'
  const add = button('', 'btn btn--primary')
  add.append(icon('plus'), el('span', '', t('Add a device')))
  add.addEventListener(
    'click',
    safely(() => openDeviceLink())
  )
  const watch = button(t('Add a watch'), 'btn')
  watch.addEventListener(
    'click',
    safely(() => openWatchLink())
  )
  const watchLine = el('div', 'set-item__sub')
  watchLine.id = 'devices-watch-line'
  const watchRow = row({
    icon: 'watch',
    tone: 3,
    title: t('Apple Watch'),
    description: t('On the watch, open Capy: it shows four digits and six letters.'),
    actions: [watch]
  })
  watchRow.querySelector('.set-item__info')?.append(watchLine)
  const addPanel = panel(
    { title: t('Add a device') },
    rows(
      row({
        icon: 'qr',
        tone: 3,
        title: t('Show a code or a link'),
        description: t('On the new device: I already use Capy → Link to my account.'),
        actions: [add]
      }),
      watchRow
    )
  )
  addPanel.querySelector('.set-card__copy')?.append(addLine)
  const tipHost = el('div')

  function paint() {
    if (!devices) return
    const known = devices.filter((device) => !device.broken)
    const count = known.length
    lede.textContent =
      count === 1
        ? t('Your account on 1 device.')
        : t('Your account on {count} devices.', { count })
    top.metaRow.replaceChildren(pill(count === 1 ? t('1 device') : t('{count} devices', { count })))
    const broken = devices.filter((device) => device.broken)
    list.replaceChildren(
      ...each(
        ordered(known),
        (device) => deviceRow(device),
        () => brokenItem('div', 'set-item')
      ),
      ...broken.map(() => brokenItem('div', 'set-item'))
    )
    const none = unopened(devices).length === 0
    cleanup.disabled = none
    cleanup.style.visibility = none ? 'hidden' : ''
    paintAdd(known)
    paintNotices(known)
  }

  function paintAdd(known) {
    const state = addStateOf(known)
    const keeper = wordsDeviceOf(known)
    addLine.textContent =
      state === 'words'
        ? t(
            'Made here, on the device that keeps your 24 words: a link or a code the new device uses once, within 10 minutes. You accept it here.'
          )
        : state === 'linked'
          ? t('New devices are added from {name}, the device that keeps your 24 words.', {
              name: keeper.name
            })
          : t(
              'New devices are added from the device that keeps your 24 words. If you don’t have it any more, use Recovery on the new device.'
            )
    add.disabled = state !== 'words'
    if (add.disabled) add.setAttribute('aria-describedby', addLine.id)
    else add.removeAttribute('aria-describedby')
    watchLine.textContent =
      state === 'words'
        ? ''
        : state === 'linked'
          ? t(
              'Add it from {name}, the device that keeps your 24 words, or send the words here from {name} first (Recovery words → Send to another device).',
              { name: keeper.name }
            )
          : t('A watch is added from the device that keeps your 24 words.')
    watchLine.hidden = state === 'words'
    watch.disabled = state !== 'words'
    if (watch.disabled) watch.setAttribute('aria-describedby', watchLine.id)
    else watch.removeAttribute('aria-describedby')
    tipHost.replaceChildren(
      capyTip(
        state === 'words'
          ? t(
              'Only this device adds devices: it keeps your 24 words. Remove one from any device, this one included.'
            )
          : t('Any of your devices can remove another. Only the one with the words adds them.')
      )
    )
  }

  function dismissed() {
    const saved = settings.get(NOTICES)
    return {
      signIns: { ...(saved?.signIns || {}) },
      twoWords: { ...(saved?.twoWords || {}) }
    }
  }

  function dismiss(kind, key) {
    const next = dismissed()
    next[kind][key] = Date.now()
    settings.set(NOTICES, next)
    attempt(paint, null)
  }

  function paintNotices(known) {
    const gone = dismissed()
    const items = []
    const other = twoWordsOf(known, gone.twoWords)
    if (other) items.push(wordsCard(other))
    for (const device of signInsOf(known, gone.signIns)) items.push(signInStrip(device))
    notices.replaceChildren(...items)
  }

  function wordsCard(other) {
    const card = el('div', 'quiet-card')
    card.setAttribute('role', 'group')
    card.setAttribute('aria-labelledby', 'devices-two-words')
    const copy = el('div', 'quiet-card__copy')
    const title = el(
      'p',
      'quiet-card__title',
      t('Your 24 words are on 2 devices. Keep them on one?')
    )
    title.id = 'devices-two-words'
    copy.append(
      title,
      el(
        'p',
        'quiet-card__line',
        t(
          '{other} keeps them too. Forgetting them here keeps you signed in; adding devices then goes through {other} or your paper.',
          { other: other.name }
        )
      )
    )
    const later = button(t('Not now'), 'btn btn--quiet')
    later.addEventListener(
      'click',
      safely(() => dismiss('twoWords', other.key))
    )
    const forget = button(t('Forget them here'), 'btn')
    forget.addEventListener(
      'click',
      safely(() => confirmForgetWords(other))
    )
    card.append(tile('key', 3), copy, append(el('div', 'quiet-card__actions'), later, forget))
    return card
  }

  function signInStrip(device) {
    const strip = el('div', 'dev-strip')
    strip.setAttribute('role', 'status')
    const text = el(
      'span',
      'dev-strip__text',
      t('{name} signed in with your 24 words · {date}', {
        name: device.name,
        date: dateOf(device.since)
      })
    )
    const close = button(t('Dismiss'), 'btn btn--quiet')
    close.addEventListener(
      'click',
      safely(() => dismiss('signIns', device.key + ':' + device.since))
    )
    strip.append(icon('key'), text, close)
    return strip
  }

  function deviceRow(device) {
    const rename = button(t('Rename'), 'btn btn--quiet')
    rename.addEventListener(
      'click',
      safely(() => openRename(device))
    )
    const removeLabel = fitLabel([t('Remove'), t('Removing…')])
    const remove = button('', 'btn btn--quiet')
    remove.append(removeLabel.element)
    remove.addEventListener(
      'click',
      safely(() => confirmRemove(device, remove, removeLabel))
    )
    const badges = []
    if (device.me) badges.push(pill(t('This device'), 'accent'))
    if (device.words) {
      const words = pill(t('Keeps your 24 words'), 'ok')
      words.prepend(icon('key'))
      badges.push(words)
    }
    if (!device.opened && !device.me) badges.push(pill(t('Added, not opened yet'), 'warm'))
    const element = row({
      icon: iconOf(device.platform),
      tone: device.me ? 3 : 0,
      title: device.name,
      description: lineOf(device),
      ok: device.me,
      badges,
      actions: !device.key ? [] : device.me ? [rename] : [rename, remove]
    })
    element.querySelector('.set-item__name > span')?.classList.add('dev-name')
    return element
  }

  async function confirmRemove(device, remove, removeLabel) {
    const { body, warning, check } = removeTextOf(device)
    const ok = await confirmDialog({
      title: t('Remove {name}?', { name: device.name }),
      body: [body],
      warning,
      check,
      foot: REMOVE_FOOT(),
      confirmLabel: t('Remove device'),
      danger: true
    })
    if (!ok) return
    remove.disabled = true
    removeLabel.show(t('Removing…'))
    bus.send('remove-device', { key: device.key })
  }

  async function confirmCleanup() {
    const gone = unopened(devices || [])
    if (gone.length === 0) return
    const ok = await confirmDialog({
      title:
        gone.length === 1
          ? t('Remove the device that never opened?')
          : t('Remove the {count} devices that never opened?', { count: gone.length }),
      body: [
        t(
          'They were let in and have not opened your account since. They stop writing to it, and log out the next time they connect.'
        ),
        t(
          'This device stays. A device you just added that has not opened yet is removed too: add it again from the device that keeps your 24 words.'
        )
      ],
      confirmLabel: t('Remove them'),
      danger: true
    })
    if (ok) bus.send('remove-unopened-devices')
  }

  onDevices((next) => {
    devices = next
    attempt(paint, null)
  })
  bus.on('unopened-removed', () => askDevices())
  bus.on('error', (message) => {
    if (message?.request === 'remove-device' || message?.request === 'rename-device') askDevices()
  })

  root.append(
    notices,
    top.head,
    panel({ title: t('Your devices'), aside: cleanup }, list),
    addPanel,
    tipHost
  )
  attempt(paint, null)

  return {
    show(intent) {
      askDevices()
      askLinkState()
      if (intent === 'add') attempt(() => openDeviceLink(), null)
    }
  }
}

function unopened(devices) {
  return devices.filter((device) => !device.broken && !device.opened && !device.me)
}
