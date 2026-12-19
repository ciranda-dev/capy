// Rename a device, from its row in Settings → Devices, on any of your devices: a name of
// your own, at most 40 characters, which your devices show with its code ("Work laptop ·
// i1hp55"); empty, the device goes back to its type ("Mac · i1hp55"). The worker signs it in your
// account (rename-device), where only your devices read it. Settings' set-modal, the standard's
// field and footer: Cancel quiet, Save the one primary; Enter saves, Escape cancels. The
// line under the field says how it will show, and keeps its place while it changes
import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { TEXT } from '../../limits.js'
import { limitField } from '../../ui/limit.js'
import { deviceLabel, typeName } from '../../device-label.js'
import { attempt, report, safely } from '../../safe.js'
import { el, append, button } from './ui.js'

// The name as the worker will keep it: one line, trimmed
function nameOf(text) {
  return String(text || '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
}

// Opens the dialog for `device` (a row of device-list.js); never throws to its row
export function openRename(device) {
  try {
    build(device)
  } catch (err) {
    report(err)
  }
}

function build(device) {
  const returnFocus = attempt(() => document.activeElement, null)
  const dialog = el('dialog', 'set-modal dev-rename')
  dialog.setAttribute('aria-labelledby', 'dev-rename-title')
  const title = el('h2', 'set-modal__title', t('Rename this device'))
  title.id = 'dev-rename-title'
  const sub = el(
    'p',
    'set-modal__sub',
    t('Your devices show this name with the device’s code. Only your devices see it.')
  )
  const form = el('form', 'set-field')
  const label = el('label', 'input-label', t('Name'))
  label.htmlFor = 'dev-rename-name'
  const box = el('div', 'input')
  const input = el('input', 'input__control')
  input.id = 'dev-rename-name'
  input.type = 'text'
  input.autocomplete = 'off'
  input.spellcheck = false
  input.value = device.nickname || ''
  input.placeholder = typeName(device.platform)
  box.append(input)
  // How it will show, on a line of its own (isolated: a name in any script never pulls the line)
  const shows = el('p', 'input-hint')
  shows.id = 'dev-rename-shows'
  shows.setAttribute('aria-live', 'polite')
  input.setAttribute('aria-describedby', shows.id)
  const limit = el('span')
  const cancel = button(t('Cancel'), 'btn btn--quiet')
  const save = button(t('Save'), 'btn btn--primary')
  save.type = 'submit'
  form.append(label, box, shows, limit, append(el('div', 'actions'), cancel, save))
  dialog.append(title, sub, form)
  // what is left near its 40, and how much is over past it; Save waits until it fits
  const held = limitField(input, TEXT.deviceName, limit)

  const was = (device.nickname || '').trim()
  function paint() {
    const name = nameOf(input.value)
    const shown = deviceLabel({ ...device, nickname: name })
    const marker = '\u0001'
    const [before, after = ''] = t('Shows as {name}', { name: marker }).split(marker)
    shows.replaceChildren(before, el('span', 'dev-name', shown), after)
    save.disabled = name === was || !held.ok()
  }
  input.addEventListener('input', safely(paint))

  cancel.addEventListener(
    'click',
    safely(() => dialog.close())
  )
  form.addEventListener(
    'submit',
    safely((event) => {
      event.preventDefault()
      const name = nameOf(input.value)
      if (name === was || !held.ok()) return
      bus.send('rename-device', { key: device.key, name })
      dialog.close()
    })
  )
  dialog.addEventListener(
    'click',
    safely((event) => {
      if (event.target === dialog) dialog.close()
    })
  )
  dialog.addEventListener('close', () => {
    attempt(() => dialog.remove(), null)
    if (returnFocus && returnFocus.isConnected) attempt(() => returnFocus.focus(), null)
  })

  document.body.append(dialog)
  try {
    dialog.showModal()
  } catch (err) {
    dialog.remove()
    throw err
  }
  paint()
  attempt(() => {
    input.focus()
    input.select()
  }, null)
}
