import * as ai from '../../ai.js'
import * as router from '../../router.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { safely, textOf } from '../../safe.js'
import { h } from '../chat/dom.js'
import { Modal, modalHead, modalActions } from '../chat/modal.js'
import { bytesText } from '../chat/filesstate.js'
import { openReport } from '../feedback/report.js'

const MAX_INSTRUCTION = 200

// the model reads English best, so a style sends its English words whatever the language
const STYLES = [
  { label: () => t('Cartoon'), say: 'make it a colourful 3D animated cartoon' },
  { label: () => t('Anime'), say: 'make it an anime drawing' },
  { label: () => t('Watercolour'), say: 'make it a soft watercolour painting' },
  { label: () => t('Pixel art'), say: 'make it pixel art' }
]

export function fitText(fit) {
  if (!fit || fit.verdict === 'checking') return t('Checking whether this computer can run it…')
  if (fit.verdict === 'fits') {
    return t('Turn your photo into a cartoon, a painting or what you say, on this computer.')
  }
  if (fit.verdict === 'too-large') {
    return fit.need > 0 && fit.free > 0
      ? t('Not on this computer: it needs about {need} of memory, {free} free.', {
          need: bytesText(fit.need),
          free: bytesText(fit.free)
        })
      : t('Not on this computer: it needs more memory than it has free.')
  }
  return t('Capy couldn’t check whether this computer can run it.')
}

const problemOf = (err) => t(textOf(err?.message, 300) || 'Something went wrong. Try again.')

export function editWithAi({ photo, size, cached }) {
  return new Promise((resolve) => {
    let state = 'idle'
    let chosen = null
    let job = null
    let made = null
    let download = null
    let step = null
    let problem = ''
    let here = cached === true
    let removing = false

    const input = h('input', {
      class: 'input__control',
      type: 'text',
      maxlength: String(MAX_INSTRUCTION),
      placeholder: t('Or say how, like “a comic book drawing”'),
      'aria-label': t('How to change your photo'),
      autofocus: ''
    })
    const styles = STYLES.map((style) => {
      const chip = h('button', { type: 'button', class: 'chip photo-ai__style' }, style.label())
      chip.addEventListener('click', () => {
        chosen = style
        input.value = style.label()
        problem = ''
        paint()
      })
      return chip
    })
    input.addEventListener('input', () => {
      chosen = null
      problem = ''
      paint()
    })
    const next = h('div', { class: 'photo-ai__photo photo-ai__photo--next' })
    const fill = h('span', { class: 'ai-status__fill' })
    const bar = h('span', { class: 'ai-status__bar photo-ai__bar' }, fill)
    const line = h('p', { class: 'photo-ai__line', 'aria-live': 'polite' })
    const error = h('p', { class: 'photo-ai__error', role: 'alert' })
    const forget = h('button', { type: 'button', class: 'btn btn--quiet btn--sm photo-ai__forget' })
    const cancel = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Cancel'))
    const make = h('button', { type: 'submit', class: 'btn btn--primary' })
    const use = h('button', { type: 'button', class: 'btn btn--primary' }, t('Use this photo'))
    const report = h(
      'button',
      { type: 'button', class: 'btn btn--quiet btn--sm photo-ai__report' },
      t('Report a problem with this picture')
    )

    const form = h(
      'form',
      { class: 'modal__form photo-ai' },
      modalHead(
        t('Edit your photo with AI'),
        t(
          'It runs on this computer. Only the photo you choose with Use this photo goes to your rooms.'
        )
      ),
      h(
        'div',
        { class: 'photo-ai__pair' },
        h(
          'figure',
          { class: 'photo-ai__side' },
          h('img', {
            class: 'photo-ai__photo',
            src: photo,
            alt: t('Your photo now'),
            draggable: 'false'
          }),
          h('figcaption', {}, t('Now'))
        ),
        h('figure', { class: 'photo-ai__side' }, next, h('figcaption', {}, t('New|photo')), report)
      ),
      h('div', { class: 'photo-ai__styles' }, ...styles),
      h('div', { class: 'input' }, input),
      h(
        'p',
        { class: 'modal__note photo-ai__rules' },
        t(
          'Use only photos of yourself, or of people who agreed. Don’t make sexual images or images that deceive or harass anyone.'
        )
      ),
      h(
        'p',
        { class: 'set-hint photo-ai__models' },
        t('Uses FLUX.2 [klein] 4B by Black Forest Labs and Qwen3 4B, under the Apache License 2.0.')
      ),
      line,
      bar,
      error,
      modalActions(forget, cancel, make, use)
    )

    const modal = new Modal({
      label: t('Edit your photo with AI'),
      onClose: () => {
        job?.cancel()
        resolve(null)
      }
    })
    cancel.addEventListener('click', () => modal.close())
    report.addEventListener(
      'click',
      safely(() => {
        modal.close()
        router.go('settings', { tab: 'feedback' })
        openReport('feedback', { message: t('AI picture') + ': ' })
      })
    )
    use.addEventListener('click', () => {
      resolve(made)
      modal.close()
    })
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      safely(run)()
    })
    forget.addEventListener(
      'click',
      safely(async () => {
        removing = true
        paint()
        try {
          await ai.removePhotoModel()
          here = false
        } catch (err) {
          problem = problemOf(err)
        }
        removing = false
        paint()
      })
    )

    async function run() {
      if (job) return
      const said = (chosen ? chosen.say : input.value).trim()
      if (!said) {
        problem = t('Pick a style or say how to change it.')
        paint()
        return
      }
      state = 'making'
      problem = ''
      step = null
      download = null
      const off = ai.onProgress((progress) => {
        if (progress.kind !== 'image' || (progress.waiting !== undefined && !download)) return
        if (progress.waiting === undefined) download = progress
        else download = { ...download, waiting: progress.waiting }
        if (download?.percentage >= 100) here = true
        state = here ? 'making' : 'downloading'
        paint()
      })
      job = ai.editPhoto(photo.slice(photo.indexOf(',') + 1), said, {
        onStep: (at, total) => {
          here = true
          state = 'making'
          step = { at, total }
          paint()
        }
      })
      paint()
      try {
        const answer = await job.promise
        if (typeof answer?.photo !== 'string') throw new Error()
        made = { url: 'data:image/webp;base64,' + answer.photo, base64: answer.photo }
        here = true
        state = 'done'
      } catch (err) {
        state = made ? 'done' : 'idle'
        if (!err?.cancelled) problem = problemOf(err)
      } finally {
        off()
        job = null
        if (modal.isOpen) paint()
      }
    }

    function paint() {
      const working = state === 'downloading' || state === 'making'
      const busy = working || removing
      next.replaceChildren(
        made
          ? h('img', {
              class: 'photo-ai__photo',
              src: made.url,
              alt: t('Your new photo'),
              draggable: 'false'
            })
          : icon('sparkle')
      )
      next.classList.toggle('is-busy', working)
      styles.forEach((chip, at) => {
        chip.disabled = busy
        chip.classList.toggle('chip--accent', chosen === STYLES[at])
        chip.setAttribute('aria-pressed', String(chosen === STYLES[at]))
      })
      input.disabled = busy
      make.disabled = busy
      make.className = made ? 'btn' : 'btn btn--primary'
      make.textContent = made ? t('Try again') : t('Make it')
      use.hidden = !made
      use.disabled = busy
      report.hidden = !made || busy
      forget.hidden = !here || working || !!made
      forget.disabled = removing
      forget.textContent =
        size > 0 ? t('Remove the model ({size})', { size: bytesText(size) }) : t('Remove the model')
      bar.hidden = state !== 'downloading' || !!download?.waiting
      bar.style.setProperty('--progress', ((download?.percentage || 0) / 100).toFixed(3))
      line.textContent = lineText()
      error.textContent = problem
    }

    function lineText() {
      if (state === 'downloading') {
        if (download?.waiting) return t("Still looking for the model's source…")
        const total = download?.total || size
        return download?.downloaded > 0
          ? t('Downloading · {done} of {size}', {
              done: bytesText(download.downloaded),
              size: bytesText(total)
            })
          : t('Downloading · {percent}% of {size}', {
              percent: Math.floor(download?.percentage || 0),
              size: bytesText(total)
            })
      }
      if (state === 'making') {
        return step
          ? t('Making it · step {step} of {total}', { step: step.at, total: step.total })
          : t('Making it…')
      }
      if (!here && size > 0) {
        return t('The first time, Capy downloads the model once: {size}.', {
          size: bytesText(size)
        })
      }
      return ''
    }

    modal.open(form)
    paint()
  })
}
