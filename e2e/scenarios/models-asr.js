const fs = require('fs')
const os = require('os')
const path = require('path')

const PARAKEET = 'PARAKEET_TDT_0_6B_V3_Q8_0'
const TURBO = 'WHISPER_LARGE_V3_TURBO'
const SMALL = 'WHISPER_SMALL_Q8_0'
const ANA_WORDS = /release|december|wednesday|planning|camera|windows|everyone|beta/i
const REAL = path.join(os.homedir(), '.qvac', 'models')

module.exports = {
  order: 42,
  plan: [['a']],
  timeout: 900000,
  before(ctx) {
    const home = path.join(ctx.work, 'home')
    const models = path.join(home, '.qvac', 'models')
    fs.mkdirSync(path.join(models, 'sets'), { recursive: true })
    const turbo = fs.readdirSync(REAL).find((name) => name.endsWith('_ggml-large-v3-turbo.bin'))
    if (!turbo) {
      throw new Error('the Turbo is not in ' + REAL + ': run the proof in the report first')
    }
    fs.symlinkSync(path.join(REAL, turbo), path.join(models, turbo))
    const vad = fs.readdirSync(REAL).find((name) => name.endsWith('_ggml-silero-v5.1.2.bin'))
    if (!vad) throw new Error('Silero is not in ' + REAL + ': download a Whisper in Capy first')
    fs.symlinkSync(path.join(REAL, vad), path.join(models, vad))
    const set = fs
      .readdirSync(path.join(REAL, 'sets'))
      .find((name) =>
        fs.existsSync(path.join(REAL, 'sets', name, 'parakeet-tdt-0.6b-v3.q8_0.gguf'))
      )
    if (!set) throw new Error('Parakeet is not in ' + REAL + '/sets: run the proof first')
    fs.symlinkSync(path.join(REAL, 'sets', set), path.join(models, 'sets', set))
    ctx.env.HOME = home
  },
  roles: {
    async a(h) {
      const settings = require('../lib/settings')(h)
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(`Models ${h.tag}`)
      await settings.open('Notes & AI')

      const read = () => {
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
            about: card.querySelector('.ai-model__about')?.textContent.trim() || '',
            tongues: card.querySelector('.ai-model__tongues')?.textContent.trim() || '',
            flags: card.querySelector('.ai-model__flags')?.textContent.trim() || '',
            heavy: card.classList.contains('is-heavy'),
            download: !card.querySelector('.ai-model__action')?.hidden,
            check: card.querySelector('.ai-model__check:not([hidden])')?.textContent.trim() ?? null,
            titles: [...card.querySelectorAll('.ai-model__flag')]
              .map((flag) => flag.title)
              .join(' ')
          }))
        }
      }
      const first = await h.until(read, 'the transcription models')
      const show = () =>
        document
          .querySelector('.ai-model[data-model="PARAKEET_TDT_0_6B_V3_Q8_0"]')
          .scrollIntoView({ block: 'center' })
      await h.js(show)
      await h.shot('models-asr-picker')
      const card = (state, id) => state.cards.find((c) => c.id === id)
      h.check(
        first.cards.map((c) => c.id).join() ===
          ['WHISPER_BASE_Q8_0', SMALL, PARAKEET, TURBO].join(),
        `four cards, smallest first: ${first.cards.map((c) => c.id).join(', ')}`
      )
      h.check(
        first.cards.every((c) => /^\d+(\.\d)? (MB|GB)$/.test(c.size || '')),
        `each has its size: ${first.cards.map((c) => c.size).join(', ')}`
      )
      h.check(
        /^1\.2 GB$/.test(card(first, PARAKEET).size) && /^1\.6 GB$/.test(card(first, TURBO).size),
        'Parakeet counts its Core ML encoder on a Mac (1.2 GB), the Turbo is 1.6 GB'
      )
      h.check(
        !card(first, PARAKEET).about && !card(first, TURBO).about,
        'the new ones keep a card as short as the others: no name and memory line'
      )
      h.check(
        /^25 European languages$/.test(card(first, PARAKEET).tongues),
        'Parakeet says which languages it knows'
      )
      h.check(
        /About 100 languages/.test(card(first, TURBO).tongues),
        'the Turbo says it knows about a hundred'
      )
      h.check(
        card(first, PARAKEET).flags.includes('Downloaded') &&
          card(first, TURBO).flags.includes('Downloaded') &&
          !card(first, PARAKEET).download &&
          !card(first, TURBO).download,
        'Parakeet (a set with its encoder) and the Turbo are Downloaded'
      )
      h.check(
        card(first, 'WHISPER_BASE_Q8_0').download && card(first, SMALL).download,
        'Standard and Accurate have a Download of their own'
      )
      const FIT = /Fits this computer|May not fit|Fits alone, but/
      const heavyAsSaid = (one) =>
        FIT.test(one.flags) ? one.heavy === !/Fits this computer/.test(one.flags) : !one.heavy
      const registry = path.join(
        os.homedir(),
        '.qvac',
        'apps',
        'default',
        'run',
        '0',
        'registry-corestore'
      )
      const fitted = async () => {
        for (let waited = 0; waited < 120000; waited += 1000) {
          const now = await h.until(read, 'the transcription models')
          if (FIT.test(card(now, TURBO).flags) && FIT.test(card(now, PARAKEET).flags)) return now
          await h.sleep(1000)
        }
        return h.until(read, 'the transcription models')
      }
      const local = await fitted()
      h.check(
        FIT.test(card(local, TURBO).flags),
        `QVAC measured the Turbo on this computer, from its file (${card(local, TURBO).flags})`
      )
      h.check(
        FIT.test(card(local, PARAKEET).flags) &&
          (/Core ML encoder/.test(card(local, PARAKEET).titles) ||
            /May not fit/.test(card(local, PARAKEET).flags)) &&
          !/Core ML/.test(card(local, TURBO).titles),
        `and Parakeet gets a real answer, its Core ML encoder counted (${card(local, PARAKEET).flags}: ${card(local, PARAKEET).titles})`
      )
      h.check(
        heavyAsSaid(card(local, TURBO)) && heavyAsSaid(card(local, PARAKEET)),
        `this computer (${(os.totalmem() / 1e9) | 0} GB): a memory warning only where QVAC says so (` +
          card(local, TURBO).flags +
          '; ' +
          card(local, PARAKEET).flags +
          ')'
      )
      const away = [card(local, 'WHISPER_BASE_Q8_0'), card(local, SMALL)]
      h.check(
        away.every((one) => !FIT.test(one.flags) && !one.heavy && one.check === 'Check if it fits'),
        `a model that isn't here keeps the rule of thumb and offers the check (${away.map((one) => one.flags).join('; ')})`
      )
      h.check(
        card(local, TURBO).check === null && card(local, PARAKEET).check === null,
        'a model on this computer has no check to click'
      )
      h.check(!fs.existsSync(registry), "nothing went to QVAC's registry by itself")

      const clickedAt = Date.now()
      await h.clickSelector('.ai-model[data-model="WHISPER_BASE_Q8_0"] .ai-model__check')
      const checked = await h.until(
        (pattern) => {
          const one = document.querySelector('.ai-model[data-model="WHISPER_BASE_Q8_0"]')
          const flags = one.querySelector('.ai-model__flags').textContent
          const check = one.querySelector('.ai-model__check')
          if (check.getAttribute('aria-busy') === 'true') return null
          if (!new RegExp(pattern).test(flags) && !/couldn’t say/.test(flags)) return null
          return {
            flags,
            heavy: one.classList.contains('is-heavy'),
            check: check.hidden ? null : check.textContent
          }
        },
        "QVAC's answer on the Standard model's card, after the click",
        { ms: 240000, args: [FIT.source] }
      )
      await h.js(() =>
        document
          .querySelector('.ai-model[data-model="WHISPER_BASE_Q8_0"]')
          .scrollIntoView({ block: 'center' })
      )
      await h.shot('models-asr-checked')
      h.check(
        FIT.test(checked.flags)
          ? heavyAsSaid(checked) && checked.check === null
          : checked.check === 'Try again',
        `the click brought QVAC's answer: "${checked.flags}"`
      )
      const store = fs.statSync(registry, { throwIfNoEntry: false })
      h.check(
        !!store && store.birthtimeMs >= clickedAt - 1000,
        "and it went to QVAC's registry, on the click (its store made then)"
      )
      h.check(
        card(first, PARAKEET).checked && !card(first, TURBO).checked,
        'the first model on this computer is the one in use: Parakeet'
      )

      await h.clickSelector(`.ai-model[data-model="${TURBO}"]`)
      await h.until(
        (id) =>
          document.querySelector(`.ai-model[data-model="${id}"]`)?.getAttribute('aria-checked') ===
          'true',
        'the Turbo to be picked',
        { args: [TURBO] }
      )
      h.check((await settings.stored()).asrModel === TURBO, 'the pick is kept: the Turbo')
      await h.clickSelector(`.ai-model[data-model="${PARAKEET}"]`)
      await h.until(
        (id) =>
          document.querySelector(`.ai-model[data-model="${id}"]`)?.getAttribute('aria-checked') ===
          'true',
        'Parakeet to be picked',
        { args: [PARAKEET] }
      )

      await settings.select('The language I speak', 'ja')
      const warned = await h.until(() => {
        const text = document.querySelector(
          `.ai-model[data-model="${'PARAKEET_TDT_0_6B_V3_Q8_0'}"] .ai-model__flags`
        )?.textContent
        return /Doesn’t know the language you speak/.test(text || '') ? text.trim() : null
      }, "Parakeet's card to say it doesn't know Japanese")
      await h.js(show)
      await h.shot('models-asr-japanese')
      h.check(true, `Parakeet warns about Japanese: "${warned}"`)
      await settings.select('The language I speak', 'auto')
      await h.until(
        () =>
          !/Doesn’t know/.test(
            document.querySelector(
              '.ai-model[data-model="PARAKEET_TDT_0_6B_V3_Q8_0"] .ai-model__flags'
            )?.textContent || ''
          ),
        'the warning to go when the language is detected'
      )
      h.check(true, 'and it goes with the language detected')

      await h.clickSelector(`.ai-model[data-model="${SMALL}"] .ai-model__download`)
      await h.until(
        () =>
          /Downloading · .*(MB|GB|%)/.test(
            document.querySelector('.ai-status__text')?.textContent || ''
          ) && document.querySelector('.ai-status__bar')?.hidden === false,
        'bytes of the download to come',
        60000
      )
      await h.clickSelector('.ai-status__actions button')
      await h.until(
        (id) => {
          const el = document.querySelector(`.ai-model[data-model="${id}"] .ai-model__action`)
          const text = document.querySelector('.ai-status__text')?.textContent || ''
          return el && !el.hidden && /Downloaded/.test(text) && !/Downloading/.test(text)
        },
        'the card to be back to Download after Cancel',
        { ms: 30000, args: [SMALL] }
      )
      h.check(true, 'a download that is cancelled leaves the card with its Download')
      const afterCancel = await h.js(read)
      h.check(card(afterCancel, PARAKEET).checked, 'and the model in use is still the one that was')

      await settings.close()
      await call(h, PARAKEET)
      await settings.open('Notes & AI')
      await h.clickSelector(`.ai-model[data-model="${TURBO}"]`)
      await h.until(
        (id) =>
          document.querySelector(`.ai-model[data-model="${id}"]`)?.getAttribute('aria-checked') ===
          'true',
        'the Turbo to be picked',
        { args: [TURBO] }
      )
      await settings.close()
      await call(h, TURBO)
    }
  }
}

async function call(h, model) {
  await h.startCall()
  await h.clickSelector('.call-ins__tabs [data-panel-tab="transcript"]')
  const line = await h.until(
    (words) => {
      const rows = [...document.querySelectorAll('#pane-call ol.call-live li.call-live__line')]
      const text = rows.map((li) => li.querySelector('.call-live__text')?.textContent.trim() || '')
      return text.find((t) => new RegExp(words, 'i').test(t)) || null
    },
    `the live transcript to have ana's words (${model})`,
    { ms: 240000, args: [ANA_WORDS.source] }
  )
  const loaded = await h.js(async () => {
    const ai = await import('./js/ai.js')
    const status = await ai.status()
    return { model: status.asr.model, loaded: status.asr.loaded }
  })
  await h.shot('models-asr-call-' + model.toLowerCase())
  h.check(
    loaded.model === model && loaded.loaded,
    `${model} transcribed the call (loaded: ${loaded.model}): "${line.slice(0, 70)}"`
  )
  await h.leaveCall()
}
