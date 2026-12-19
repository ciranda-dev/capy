// The AI models in Settings → Notes & AI: nothing is picked until something is downloaded. This
// device starts with nothing at all (a fresh HOME, so no model in ~/.qvac/models): no card is
// selected, each card has its size and a Download of its own, the line says what to pick, and the
// transcription and the minutes are off. The model that comes is the one in use: its card is
// picked, the line says Downloaded, and the switches come on. The download needs QVAC's network:
// the model comes from its registry, over the peers that have it
const fs = require('fs')
const os = require('os')
const path = require('path')

const MODEL = 'WHISPER_BASE_Q8_0'

module.exports = {
  order: 41,
  plan: [['a']],
  timeout: 900000,
  speech: false,
  before(ctx) {
    // A device with no model on it: QVAC's models live in ~/.qvac/models
    ctx.env.HOME = path.join(ctx.work, 'home')
    fs.mkdirSync(ctx.env.HOME, { recursive: true })
  },
  roles: {
    async a(h) {
      const settings = require('../lib/settings')(h)
      await h.signUp(`Ana ${h.tag}`)
      await settings.open('Notes & AI')

      // Nothing on this computer: no card is selected, and the line says what to pick
      const nothing = await h.until(() => {
        const group = [...document.querySelectorAll('.set-main .ai-models')].find(
          (el) => el.getAttribute('aria-label') === 'Transcription model'
        )
        if (!group) return null
        const line = document.querySelector('.ai-status__text')?.textContent.trim() || ''
        if (!line || /Checking/.test(line)) return null
        return {
          line,
          cards: [...group.querySelectorAll('.ai-model')].map((card) => ({
            id: card.dataset.model,
            checked: card.getAttribute('aria-checked') === 'true',
            size: card.querySelector('.ai-model__size')?.textContent.trim(),
            download: !card.querySelector('.ai-model__action')?.hidden
          }))
        }
      }, 'the transcription models, with nothing on this computer')
      await h.shot('models-nothing')
      h.check(
        nothing.cards.every((card) => !card.checked),
        'no card is selected'
      )
      h.check(
        nothing.cards.every((card) => card.download),
        'each card has a Download of its own'
      )
      h.check(
        nothing.cards.every((card) => /^\d+(\.\d)? (MB|GB)$/.test(card.size || '')),
        `each card has its size: ${nothing.cards.map((card) => card.size).join(', ')}`
      )
      h.check(
        /Pick a model to download/.test(nothing.line),
        `the line says what to pick: "${nothing.line}"`
      )

      // QVAC's own fitter says of a card whether it fits this computer ("Fits this computer"; "May
      // not fit: …"; "Fits alone, but may not beside …"), and the card is heavy exactly when it may
      // not fit. A card QVAC can't say about keeps the rule of thumb: for a model that isn't here,
      // only a click asks ("Check if it fits"), and QVAC's registry isn't reached (its client keeps
      // a store in ~/.qvac, which this fresh HOME doesn't have). The click on the Standard model's
      // card fetches its description (never the model), which whisper.cpp's fitter measures
      const FIT = /Fits this computer|May not fit|Fits alone, but/
      const registry = path.join(
        os.homedir(),
        '.qvac',
        'apps',
        'default',
        'run',
        '0',
        'registry-corestore'
      )
      const before = await h.js(() =>
        [...document.querySelectorAll('.set-main .ai-model')].map((card) => ({
          id: card.dataset.model,
          flags: card.querySelector('.ai-model__flags')?.textContent.trim() || '',
          heavy: card.classList.contains('is-heavy'),
          check: card.querySelector('.ai-model__check:not([hidden])')?.textContent.trim() ?? null
        }))
      )
      h.check(
        before.every(
          (card) =>
            !FIT.test(card.flags) &&
            card.check === 'Check if it fits' &&
            card.heavy === /This computer has/.test(card.flags)
        ),
        'before a click, each card keeps the rule of thumb and offers the check'
      )
      h.check(!fs.existsSync(registry), "nothing went to QVAC's registry by itself")
      const clickedAt = Date.now()
      await h.clickSelector('.ai-model[data-model="WHISPER_BASE_Q8_0"] .ai-model__check')
      const fits = await h.until(
        (pattern) => {
          const cards = [...document.querySelectorAll('.set-main .ai-model')].map((card) => ({
            id: card.dataset.model,
            flags: card.querySelector('.ai-model__flags')?.textContent.trim() || '',
            title: card.querySelector('.ai-model__flag--warn')?.title || '',
            heavy: card.classList.contains('is-heavy')
          }))
          const standard = cards.find((card) => card.id === 'WHISPER_BASE_Q8_0')
          return standard && new RegExp(pattern).test(standard.flags) ? cards : null
        },
        "QVAC's answer on the Standard model's card, after the click",
        { ms: 240000, args: [FIT.source] }
      )
      // made after the click, so the check before it looked at the right folder
      const store = fs.statSync(registry, { throwIfNoEntry: false })
      h.check(
        !!store && store.birthtimeMs >= clickedAt - 1000,
        "and it went to QVAC's registry, on the click (its store made then)"
      )
      await h.shot('models-fit')
      const answered = fits.filter((card) => FIT.test(card.flags))
      h.check(
        answered.every((card) => card.heavy === !/Fits this computer/.test(card.flags)),
        'a card is heavy exactly when QVAC says it may not fit: ' +
          answered.map((card) => card.id + ' "' + card.flags + '"').join('; ')
      )
      h.check(
        answered
          .filter((card) => /May not fit:/.test(card.flags))
          .every((card) => /\d(\.\d)? (MB|GB) of memory free/.test(card.flags)),
        'a "May not fit" says what QVAC measured free'
      )
      h.check(
        answered
          .filter((card) => /Fits alone, but/.test(card.flags))
          .every((card) => /May not fit/.test(card.title)),
        'a "Fits alone" has its numbers under the pointer'
      )

      // The transcription and the minutes are off: they need a model here
      const rows = await h.js(() =>
        [...document.querySelectorAll('.set-main .set-item')].map((row) => ({
          title: row.querySelector('.set-item__name')?.textContent.trim(),
          checked: row.querySelector('.switch')?.getAttribute('aria-checked'),
          disabled: !!row.querySelector('.switch')?.disabled,
          note: row.querySelector('.set-item__sub')?.textContent.trim()
        }))
      )
      const transcribe = rows.find((row) => /Transcribe my voice/.test(row.title || ''))
      const minutes = rows.find((row) => /Write the minutes/.test(row.title || ''))
      h.check(
        transcribe?.checked === 'false' && transcribe?.disabled === true,
        'the transcription switch is off, and cannot be turned on'
      )
      h.check(
        minutes?.checked === 'false' && minutes?.disabled === true,
        'the minutes switch is off, and cannot be turned on'
      )
      h.check(
        /Download a transcription model/.test(transcribe?.note || ''),
        `and the transcription says where to get one: "${transcribe?.note}"`
      )

      // Download the model: the card's own button
      await h.clickSelector(`.ai-model[data-model="${MODEL}"] .ai-model__download`)
      const line = await h.until(
        () => {
          const text = document.querySelector('.ai-status__text')?.textContent.trim() || ''
          return /Downloading|Downloaded|Still looking|Couldn't/.test(text) ? text : null
        },
        'the download to start',
        60000
      )
      h.check(/Downloading|Downloaded/.test(line), `the download starts: "${line}"`)

      // It comes: the card is picked, and the switches come on
      await h.until(
        (id) => {
          const card = document.querySelector(`.ai-model[data-model="${id}"]`)
          return card?.getAttribute('aria-checked') === 'true'
        },
        'the model to be picked when it is here',
        { ms: 600000, args: [MODEL] }
      )
      h.check(true, 'the model that came is the one picked')
      await h.until(
        () => /Downloaded/.test(document.querySelector('.ai-status__text')?.textContent || ''),
        'the line to say Downloaded',
        60000
      )
      h.check(true, 'the line says Downloaded')
      await h.expect(() => {
        const row = [...document.querySelectorAll('.set-main .set-item')].find((el) =>
          /Transcribe my voice/.test(el.textContent)
        )
        const sw = row?.querySelector('.switch')
        return sw?.getAttribute('aria-checked') === 'true' && !sw.disabled
      }, 'the transcription switch to come on with the model')
      await h.shot('models-downloaded')
    }
  }
}
