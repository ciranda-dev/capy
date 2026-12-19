// Writing to the Capy team: one dialog for feedback, a bug report and an error report, shaped like Settings'
// confirm dialog (Lario's modal). It shows the report exactly as it will be sent: the window asks the worker for
// it ('feedback-preview', redacted there) and shows its JSON, so the person sees every field and can take the
// screenshot or the diagnostics out. Nothing goes until they press Send.
import * as bus from '../../bus.js'
import * as router from '../../router.js'
import * as settings from '../../settings.js'
import * as errors from '../../errors.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { TEXT } from '../../limits.js'
import { limitNote } from '../../ui/limit.js'

const bridge = window.bridge
const KINDS = {
  feedback: {
    title: () => t('Send feedback'),
    sub: () => t('What you like, what’s missing, what you’d change. It goes to the Capy team.'),
    diagnostics: false
  },
  bug: {
    title: () => t('Report a bug'),
    sub: () =>
      t('Say what happened and what you expected. A screenshot helps, if you’re fine with it.'),
    diagnostics: true
  },
  error: {
    title: () => t('Report an error'),
    sub: () => t('Capy noticed something went wrong. This sends what it noticed to the team.'),
    diagnostics: true
  }
}

let ref = 0

// Settings flags a report may carry: how the app is set up, never what's in it
const FLAGS = [
  'theme',
  'accent',
  'language',
  'languageAuto',
  'readReceipts',
  'typing',
  'online',
  'downloads', // Download automatically
  'notifications',
  'transcribe',
  'captions',
  'autoMinutes',
  'callInsights',
  'autoErrorReports'
]

// Versions, the system and the error log; the worker adds Bare's and pear-runtime's, and
// the network's summary (workers/lib/network.js summary())
export function diagnostics() {
  const versions = bridge.versions || {}
  const flags = {}
  for (const name of FLAGS) flags[name] = settings.get(name)
  return {
    app: bridge.pkg?.()?.version || '',
    os: bridge.platform || '',
    osVersion: versions.os || '',
    arch: bridge.arch || '',
    electron: versions.electron || '',
    chrome: versions.chrome || '',
    node: versions.node || '',
    flags,
    errors: errors.list()
  }
}

// Opens the dialog; resolves with the sent report's { id }, or null when it was closed
export function openReport(kind = 'feedback', { message = '' } = {}) {
  const spec = KINDS[kind]
  return new Promise((resolve) => {
    const returnFocus = document.activeElement
    const dialog = el('dialog', 'set-modal report')
    dialog.setAttribute('aria-labelledby', 'report-title')
    const heading = el('h2', 'set-modal__title', spec.title())
    heading.id = 'report-title'
    dialog.append(heading, el('p', 'set-modal__sub', spec.sub()))

    // What the person writes
    const fields = el('div', 'report__fields')
    const boxes = {}
    // Each field is 4000 at most, as the worker seals it: said near it and past it, and a
    // report with one past it isn't sent
    const limits = []
    const fits = () => limits.every((held) => held.ok())
    const field = (name, label, placeholder, rows = 4) => {
      const wrap = el('label', 'report__field')
      wrap.append(el('span', 'input-label', label))
      const box = el('textarea', 'input input--multi report__text')
      box.rows = rows
      box.placeholder = placeholder
      box.addEventListener('input', refresh)
      const held = limitNote(el('span', 'report__limit'))
      held.watch(box, TEXT.feedback)
      limits.push(held)
      wrap.append(box, held.note)
      fields.append(wrap)
      boxes[name] = box
      return box
    }
    if (kind === 'feedback') {
      field('message', t('Your message'), t('Ideas, praise, what’s missing…'), 6)
      boxes.message.value = message
    } else if (kind === 'bug') {
      field('happened', t('What happened?'), t('The call froze when I shared my screen…'))
      field('expected', t('What did you expect?'), t('The call to go on'), 2)
    } else {
      field(
        'message',
        t('Anything to add? (optional)'),
        t('What you were doing when it happened'),
        2
      )
      boxes.message.value = message
    }
    dialog.append(fields)

    // The screenshot: only when asked for, never while a secure room is open
    let shot = null
    const shotRow = el('div', 'report__shot')
    const shotButton = button(t('Add a screenshot of Capy'), 'btn')
    shotButton.prepend(icon('upload'))
    const shotNote = el('p', 'set-hint')
    const thumb = el('img', 'report__thumb')
    thumb.alt = t('Screenshot of the Capy window')
    const removeShot = button(t('Remove'), 'btn btn--quiet')
    removeShot.addEventListener('click', () => {
      shot = null
      paintShot()
      refresh()
    })
    shotButton.addEventListener('click', takeShot)
    if (kind !== 'feedback') {
      shotRow.append(shotButton, thumb, removeShot, shotNote)
      dialog.append(shotRow)
    }

    // Diagnostics, on by default for bugs and errors
    const check = el('label', 'check-row report__check')
    const box = el('input', 'check')
    box.type = 'checkbox'
    box.checked = spec.diagnostics
    box.addEventListener('change', refresh)
    check.append(box, el('span', '', t('Include diagnostics')))
    const checkNote = el(
      'p',
      'set-hint report__check-note',
      t(
        'Versions, your system, a few settings, how this device connects (counts and error codes) and the recent errors on this device. Never messages, names, rooms, keys, addresses or your 24 words.'
      )
    )
    dialog.append(check, checkNote)

    // Exactly what goes
    const preview = el('details', 'report__preview')
    const summary = el('summary', 'report__preview-head', t('What will be sent'))
    const code = el('pre', 'report__json mono')
    preview.append(summary, code)
    preview.open = true
    const sealed = el(
      'p',
      'set-hint',
      t(
        'Sealed so only the Capy team can read it, and sent peer to peer to the team’s inbox. No web request.'
      )
    )
    dialog.append(preview, sealed)

    // The status's line is kept empty until there is one, so the dialog doesn't move
    const status = el('p', 'set-hint report__status fit-line')
    status.setAttribute('role', 'status')
    const cancel = button(t('Cancel'), 'btn btn--quiet')
    const send = button(t('Send'), 'btn btn--primary')
    send.prepend(icon('send'))
    const actions = el('div', 'actions')
    actions.append(cancel, send)
    dialog.append(status, actions)
    document.body.append(dialog)

    let ready = true
    let stepping = false
    let result = null
    let current = null // the input the preview shows, which is what Send sends
    let timer = null
    const offPreview = bus.on('feedback-preview', (message) => {
      if (message.ref !== current?.ref) return
      // The worker adds the network as it is now; Send carries that one back, so what's
      // sealed is what this shows
      const network = message.report.diagnostics?.network
      if (network && current.report.diagnostics) current.report.diagnostics.network = network
      code.textContent = JSON.stringify(shown(message.report), null, 2)
      send.disabled = !ready || !fits()
      status.textContent = ''
    })
    const offError = bus.on('error', (message) => {
      if (message.request !== 'feedback-preview' && message.request !== 'feedback-send') return
      status.textContent = t(message.message)
      status.classList.add('is-invalid')
      send.disabled = message.request === 'feedback-preview'
      send.textContent = t('Send')
      send.prepend(icon('send'))
    })
    const offReports = bus.on('feedback-reports', (message) => setReady(message.ready))
    bus.send('get-feedback')

    cancel.addEventListener('click', () => dialog.close())
    send.addEventListener('click', async () => {
      if (!current || !fits()) return
      send.disabled = true
      send.textContent = t('Sending…')
      status.classList.remove('is-invalid')
      const id = ++ref
      // The worker answers with the report it queued, or an error (shown by offError)
      const answer = new Promise((resolve) => {
        const offSent = bus.on('feedback-sent', (message) => {
          if (message.ref === id) done(message)
        })
        const offFail = bus.on('error', (message) => {
          if (message.request === 'feedback-send') done(null)
        })
        const done = (value) => {
          offSent()
          offFail()
          resolve(value)
        }
      })
      bus.send('feedback-send', { ref: id, report: current.report })
      result = await answer
      if (result) dialog.close()
    })
    dialog.addEventListener('close', () => {
      if (stepping) return // aside for a screenshot, and back in a moment
      clearTimeout(timer)
      offPreview()
      offError()
      offReports()
      dialog.remove()
      if (returnFocus && returnFocus.isConnected) returnFocus.focus()
      resolve(result)
    })
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close()
    })

    paintShot()
    dialog.showModal()
    ;(boxes.happened || boxes.message).focus()
    refresh()

    function setReady(value) {
      ready = value
      if (!ready) {
        status.textContent = t(
          'This build of Capy can’t send reports yet: it has no inbox for them.'
        )
      }
      send.disabled = !ready || !fits()
    }

    // The report as the window would send it; the worker answers with what it will seal
    function input() {
      const report = { kind }
      for (const [name, element] of Object.entries(boxes)) report[name] = element.value
      if (shot) report.screenshot = shot
      if (box.checked) report.diagnostics = diagnostics()
      return report
    }

    function refresh() {
      clearTimeout(timer)
      send.disabled = true
      timer = setTimeout(() => {
        current = { ref: ++ref, report: input() }
        status.classList.remove('is-invalid')
        bus.send('feedback-preview', current)
      }, 250)
    }

    // The window, as it looks behind this dialog: Settings steps aside for the rooms first
    async function takeShot() {
      if (errors.secureOpen()) return paintShot()
      const view = router.currentView()
      stepping = true
      dialog.close()
      if (view === 'settings') router.go('main')
      await frames(3)
      const taken = await bridge.captureWindow?.()
      if (view === 'settings') router.go('settings', { tab: 'feedback' })
      dialog.showModal()
      await frames(1)
      stepping = false
      if (taken) shot = taken
      paintShot()
      refresh()
    }

    function paintShot() {
      const secure = errors.secureOpen()
      shotButton.hidden = !!shot
      shotButton.disabled = secure
      thumb.hidden = !shot
      removeShot.hidden = !shot
      if (shot) thumb.src = 'data:' + shot.type + ';base64,' + shot.data
      shotNote.textContent = secure
        ? t('Screenshots are off while a secure room is open.')
        : shot
          ? t(
              'Only the Capy window, as it was a moment ago. Remove it if it shows something private.'
            )
          : t('Optional. You see it here before anything is sent.')
    }
  })
}

// The strip's Send, or Settings' "Send error reports automatically": an error report with the
// diagnostics and nothing typed. Resolves with the queued report, or null when the worker
// said no (no inbox, or enough reports for now)
export function sendErrorReport({ auto = false } = {}) {
  const id = ++ref
  const answer = new Promise((resolve) => {
    const offSent = bus.on('feedback-sent', (message) => {
      if (message.ref === id) done(message)
    })
    const offFail = bus.on('error', (message) => {
      if (message.request === 'feedback-send') done(null)
    })
    const done = (value) => {
      offSent()
      offFail()
      resolve(value)
    }
  })
  bus.send('feedback-send', {
    ref: id,
    auto,
    report: { kind: 'error', diagnostics: diagnostics() }
  })
  return answer
}

// The JSON a person reads: a screenshot is shown above, so here it's its size
function shown(report) {
  if (!report.screenshot) return report
  const kb = Math.round((report.screenshot.data.length * 0.75) / 1000) // KB of 10^3 bytes, as every size is
  return { ...report, screenshot: `<${report.screenshot.type}, ${kb} KB>` }
}

function frames(count) {
  return new Promise((resolve) => {
    const next = (left) =>
      left === 0 ? setTimeout(resolve, 120) : requestAnimationFrame(() => next(left - 1))
    next(count)
  })
}

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

function button(text, className) {
  const element = el('button', className, text)
  element.type = 'button'
  return element
}
