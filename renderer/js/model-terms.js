import * as settings from './settings.js'
import { t } from './i18n.js'
import { openLicenses } from './views/settings/licenses.js'
import { attempt, report, safely } from './safe.js'

export const MODELS = {
  llama: 'LLAMA_3_2_1B_INST_Q4_0',
  gemma: 'EMBEDDINGGEMMA_300M_Q4_0',
  supertonic: 'TTS_MULTILINGUAL_SUPERTONIC3_Q8_0'
}

export function accepted(kind) {
  const all = settings.get('modelTerms')
  return !!all && typeof all === 'object' && all[kind] === true
}

function accept(kind) {
  const all = settings.get('modelTerms')
  settings.set('modelTerms', { ...(all && typeof all === 'object' ? all : {}), [kind]: true })
}

export function askTerms(kind) {
  if (accepted(kind)) return Promise.resolve(true)
  return new Promise((resolve) => {
    try {
      show(kind, (yes) => {
        if (yes) accept(kind)
        resolve(yes)
      })
    } catch (err) {
      report(err)
      resolve(false)
    }
  })
}

function words(kind) {
  if (kind === 'llama') {
    return {
      title: t('Download Llama 3.2 1B?'),
      lines: [
        t(
          'Llama 3.2 is licensed under the Llama 3.2 Community License, Copyright © Meta Platforms, Inc. All Rights Reserved.'
        ),
        t('Downloading it means you accept that license and its Acceptable Use Policy.')
      ],
      confirm: t('Accept and download')
    }
  }
  if (kind === 'supertonic') {
    return {
      title: t('Download Supertonic 3?'),
      lines: [
        t(
          'Supertonic 3 is under the BigScience Open RAIL-M License. Downloading it means you accept that license and its use restrictions, among them: don’t use its voice to impersonate anyone, and say it is machine-made when you share what it reads.'
        )
      ],
      confirm: t('Accept and download')
    }
  }
  return {
    title: t('Turn on asking about calls?'),
    lines: [
      t(
        'Asking about a room’s calls uses EmbeddingGemma, a model by Google that downloads once and runs on this computer. Gemma is provided under and subject to the Gemma Terms of Use found at ai.google.dev/gemma/terms.'
      ),
      t('Using it means you accept those terms and the Gemma Prohibited Use Policy.')
    ],
    confirm: t('Accept')
  }
}

function show(kind, done) {
  const { title, lines, confirm } = words(kind)
  const returnFocus = attempt(() => document.activeElement, null)
  const dialog = document.createElement('dialog')
  dialog.className = 'set-modal terms-modal'
  const heading = document.createElement('h2')
  heading.className = 'set-modal__title'
  heading.id = 'terms-modal-title'
  heading.textContent = title
  dialog.setAttribute('aria-labelledby', heading.id)
  dialog.append(heading)
  for (const line of lines) {
    const p = document.createElement('p')
    p.className = 'set-modal__sub'
    p.textContent = line
    dialog.append(p)
  }
  const make = (text, className) => {
    const element = document.createElement('button')
    element.type = 'button'
    element.className = className
    element.textContent = text
    return element
  }
  const read = make(t('Read them'), 'btn btn--quiet')
  const cancel = make(t('Cancel'), 'btn btn--quiet')
  const yes = make(confirm, 'btn btn--primary')
  const start = document.createElement('div')
  start.className = 'actions__start'
  start.append(read)
  const actions = document.createElement('div')
  actions.className = 'actions'
  actions.append(start, cancel, yes)
  dialog.append(actions)
  document.body.append(dialog)

  let result = false
  read.addEventListener(
    'click',
    safely(() => openLicenses({ focus: MODELS[kind] }))
  )
  cancel.addEventListener('click', () => dialog.close())
  yes.addEventListener('click', () => {
    result = true
    dialog.close()
  })
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close()
  })
  dialog.addEventListener('close', () => {
    attempt(() => dialog.remove(), null)
    if (returnFocus && returnFocus.isConnected) attempt(() => returnFocus.focus(), null)
    done(result)
  })
  dialog.showModal()
  attempt(() => cancel.focus(), null)
}
