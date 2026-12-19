// Notes with QVAC on this computer (Whisper and the LLM from ~/.qvac/models): in a call,
// each person's voice is transcribed on their own app and the live transcript shows both voices
// with each one's words. Bruno leaves, then ana, the last one, writes the minutes: her call card
// says they're being written, then "Minutes ready" (bruno sees it too). The notes open with
// Minutes, Transcript and Insights tabs, and the minutes have action items. Each one sees "Your
// speaking" (signals from their own transcript) beside the call and in the notes' Insights, about
// themselves only. The notes offer the transcript to take elsewhere: ana's Copy transcript puts it
// on the clipboard as "[m:ss] Name: text" turns, and Save transcript… saves the same text as a
// .txt. Bruno's Settings → Notes & AI lists the minutes models, smallest first, with the one on
// this computer marked and picked (nothing is picked until something is downloaded).
const fs = require('fs')
const os = require('os')
const path = require('path')
const { clipboard, dialog } = require('electron')

const ROOM = (h) => `Notes ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`
// Words of each one's speech file (e2e/fixtures/make.js) Whisper should get
const ANA_WORDS = /release|december|wednesday|planning|camera|windows/i
const BRUNO_WORDS = /linux|friday|installer|monday|audio|january/i

module.exports = {
  order: 40,
  plan: [['a', 'b']],
  timeout: 720000,
  roles: {
    async a(h) {
      await h.signUp(ANA(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')
      await h.startCall()
      h.signal('calling')
      await h.untilFile('b-in-call')

      await liveTranscript(h)
      h.signal('a-heard-both')
      await h.untilFile('b-heard-both')
      await h.untilFile('b-left')
      await h.until(
        () =>
          document.querySelectorAll('#pane-call .call__tile[data-tile^="person:"]').length === 1,
        'bruno to be gone from the call'
      )
      await h.leaveCall()
      h.check(true, 'left the call last')

      // The last one out writes the minutes
      await h.expect(
        () =>
          /Writing minutes/.test(
            document.querySelector('#pane-chat li.call-card .call-card__chip.is-writing')
              ?.textContent
          ),
        'the call card says the minutes are being written',
        30000
      )
      await h.expect(
        () =>
          document
            .querySelector('#pane-chat li.call-card .call-card__chip.is-ready')
            ?.textContent.trim() === 'Minutes ready',
        'then the call card says Minutes ready',
        300000
      )
      h.signal('minutes-ready')
      await notes(h)
      await h.untilFile('b-done')
      await takeAway(h)
    },

    async b(h) {
      await h.signUp(BRUNO(h), { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('joined-room')
      await h.untilFile('calling')
      await h.answerRing()
      h.signal('b-in-call')

      await liveTranscript(h)
      h.signal('b-heard-both')
      await h.untilFile('a-heard-both')
      await h.leaveCall()
      h.check(true, 'left the call first')
      h.signal('b-left')

      await h.expect(
        () =>
          document
            .querySelector('#pane-chat li.call-card .call-card__chip.is-ready')
            ?.textContent.trim() === 'Minutes ready',
        "ana's minutes reach me: Minutes ready",
        360000
      )
      await notes(h)
      await minutesModels(h)
      h.signal('b-done')
    }
  }
}

// The call's Transcript tab shows both voices, each with words of their own speech
async function liveTranscript(h) {
  await h.clickSelector('.call-ins__tabs [data-panel-tab="transcript"]')
  const lines = await h.until(
    (ana, bruno, anaWords, brunoWords) => {
      const rows = [...document.querySelectorAll('#pane-call ol.call-live li.call-live__line')].map(
        (li) => ({
          who: li.querySelector('.call-live__who')?.textContent.trim() || '',
          text: li.querySelector('.call-live__text')?.textContent.trim() || ''
        })
      )
      const of = (name, words) =>
        rows.filter((row) => row.who.startsWith(name) && new RegExp(words, 'i').test(row.text))
      const a = of(ana, anaWords)
      const b = of(bruno, brunoWords)
      return a.length && b.length ? { a: a[0], b: b[0], count: rows.length } : null
    },
    "the live transcript to show both voices with each one's words",
    { ms: 180000, args: [ANA(h), BRUNO(h), ANA_WORDS.source, BRUNO_WORDS.source] }
  )
  h.check(true, `the live transcript has ana: "${lines.a.text.slice(0, 60)}"`)
  h.check(true, `the live transcript has bruno: "${lines.b.text.slice(0, 60)}"`)

  // The Insights tab: "Your speaking", from your own words, once some are transcribed
  await h.panelTab('insights')
  const live = await h.until(
    () => {
      const sections = document.querySelectorAll('#pane-call .speak')
      const words = Number(
        sections[0]?.querySelector('.speak__lede')?.textContent.match(/\d+/)?.[0] || 0
      )
      return sections.length === 1 && words > 0 ? words : null
    },
    '"Your speaking" beside the call',
    { ms: 60000 }
  )
  h.check(true, `"Your speaking" beside the call, from ${live} of my words`)
}

// The call's notes, from the call card: Minutes (with action items), Transcript, Insights
async function notes(h) {
  await h.clickSelector('#pane-chat li.call-card button.call-card__open')
  await h.until(
    () => document.getElementById('pane')?.dataset.pane === 'notes',
    'the notes to open'
  )
  const tabs = await h.js(() =>
    // the label only: the Minutes tab may count the AI's suggestions waiting beside it
    [...document.querySelectorAll('#pane-notes .notes__tab-label')].map((el) =>
      el.textContent.trim()
    )
  )
  h.check(
    ['Minutes', 'Transcript', 'Insights'].every((tab) => tabs.includes(tab)),
    `the notes have ${tabs.join(', ')} tabs`
  )
  const actions = await h.until(
    () => {
      const section = [...document.querySelectorAll('#pane-notes .notes-section')].find((el) =>
        el.querySelector('.notes-section__title')?.textContent.trim().startsWith('Action items')
      )
      const items = [...(section?.querySelectorAll('li.notes-action') || [])].map((li) =>
        [
          li.querySelector('.notes-action__task'),
          li.querySelector('.notes-action__owner'),
          li.querySelector('.notes-action__due')
        ]
          .map((el) => el?.textContent.trim())
          .filter(Boolean)
          .join(' · ')
      )
      return items.length ? items : null
    },
    'the minutes to have action items',
    30000
  )
  h.check(
    true,
    `the minutes have ${actions.length} action items: ${actions.join(' | ').slice(0, 160)}`
  )
  const summary = await h.js(
    () => document.querySelector('#pane-notes .notes-minutes__summary')?.textContent.trim() || ''
  )
  h.log('summary: ' + summary.slice(0, 200))

  await h.click('Transcript', { within: '#pane-notes .notes__tabs' })
  await h.expect(
    (ana, bruno) => {
      const names = [...document.querySelectorAll('#pane-notes .notes-turn__name')].map((el) =>
        el.textContent.trim()
      )
      return (
        names.some((name) => name.startsWith(ana)) && names.some((name) => name.startsWith(bruno))
      )
    },
    "the notes' Transcript has both voices",
    { args: [ANA(h), BRUNO(h)] }
  )
  await h.click('Insights', { within: '#pane-notes .notes__tabs' })
  await h.expect(
    () => !!document.querySelector('#pane-notes .notes-insights'),
    "the notes' Insights tab shows"
  )
  const speaking = await h.expect(() => {
    const sections = document.querySelectorAll('#pane-notes .notes-insights .speak')
    if (sections.length !== 1) return null
    const section = sections[0]
    return {
      title: section.querySelector('.call-ins__label')?.textContent.trim(),
      words: Number(section.querySelector('.speak__lede')?.textContent.match(/\d+/)?.[0] || 0),
      signals: section.querySelectorAll('.speak__term').length
    }
  }, 'the notes show "Your speaking", once')
  h.check(
    // four signals, and Pace too once enough was said
    speaking.title === 'Your speaking' &&
      speaking.words > 5 &&
      (speaking.signals === 4 || speaking.signals === 5),
    `"Your speaking": ${speaking.words} of my words, ${speaking.signals} signals`
  )
}

// The transcript, to take elsewhere: Copy transcript and Save transcript… beside Copy minutes.
// Copy puts it on the clipboard, each turn "[m:ss] Name: what they said"; Save writes the same
// text to a .txt (through the system's save dialog, answered here)
async function takeAway(h) {
  // Export: one menu with Copy minutes, Copy transcript and Save transcript…
  const exportMenu = async () => {
    await h.clickSelector('#pane-notes .notes__actions .notes__export')
    return h.until(() => {
      const rows = [...document.querySelectorAll('.menu .menu__label')].map((el) =>
        el.textContent.trim()
      )
      return rows.length ? rows : null
    }, 'the Export menu')
  }
  const offered = await exportMenu()
  h.check(
    ['Copy minutes', 'Copy transcript', 'Save transcript…'].every((label) =>
      offered.includes(label)
    ),
    `the notes' Export offers ${offered.join(', ')}`
  )
  await h.shot('notes-header')

  await clipboard.writeText('')
  await h.focus()
  await h.click('Copy transcript', { within: '.menu' })
  const copied = await h.poll(
    async () => {
      const text = await clipboard.readText()
      return /^\[\d+:\d{2}\] /m.test(text) ? text : null
    },
    'the transcript on the clipboard',
    15000
  )
  const turns = copied.split('\n').filter((line) => /^\[\d+:\d{2}\] [^:]+: \S/.test(line))
  const of = (name) => turns.filter((line) => line.includes('] ' + name + ': '))
  h.check(
    of(ANA(h)).length > 0 && of(BRUNO(h)).length > 0,
    `Copy transcript: ${turns.length} turns, ana's and bruno's, with their times`
  )
  h.check(
    ANA_WORDS.test(of(ANA(h)).join(' ')) && BRUNO_WORDS.test(of(BRUNO(h)).join(' ')),
    'each one with their own words'
  )
  h.log('copied: ' + turns.slice(0, 2).join(' | ').slice(0, 200))

  const dir = path.join(h.work, 'saved-' + h.role)
  fs.mkdirSync(dir, { recursive: true })
  let saved = ''
  const show = dialog.showSaveDialog
  dialog.showSaveDialog = (win, options) => {
    saved = path.basename((options || win).defaultPath)
    return Promise.resolve({ canceled: false, filePath: path.join(dir, saved) })
  }
  try {
    await exportMenu()
    await h.click('Save transcript…', { within: '.menu' })
    await h.poll(
      () => saved && fs.statSync(path.join(dir, saved), { throwIfNoEntry: false })?.size > 0,
      'the saved transcript',
      30000
    )
  } finally {
    dialog.showSaveDialog = show
  }
  h.check(saved.endsWith(' transcript.txt'), `Save transcript… saves "${saved}"`)
  h.check(
    fs.readFileSync(path.join(dir, saved), 'utf8') === copied,
    'the file holds what Copy transcript copied'
  )
}

// Settings → Notes & AI: the minutes models as cards, smallest first, each with its size, model and
// the memory it needs; the one on this computer marked Downloaded (ana's minutes were written with
// it here, in the same ~/.qvac/models) and the one picked (nothing is picked until something is
// downloaded, and the model that is here is the one in use), and a warning only on one that needs
// more than half this computer's memory. A model that is not on this computer can't be picked: its
// card has a Download of its own
async function minutesModels(h) {
  const settings = require('../lib/settings')(h)
  await settings.open('Notes & AI')
  const cards = await h.until(() => {
    const group = [...document.querySelectorAll('.set-main .ai-models')].find(
      (el) => el.getAttribute('aria-label') === 'Minutes model'
    )
    const cards = [...(group?.querySelectorAll('.ai-model') || [])].map((card) => ({
      id: card.dataset.model,
      label: card.querySelector('.ai-model__name')?.textContent.trim(),
      size: card.querySelector('.ai-model__size')?.textContent.trim(),
      about: card.querySelector('.ai-model__about')?.textContent.trim() || '',
      flags: card.querySelector('.ai-model__flags')?.textContent.trim() || '',
      heavy: card.classList.contains('is-heavy'),
      checked: card.getAttribute('aria-checked') === 'true',
      download: !card.querySelector('.ai-model__action')?.hidden
    }))
    // Painted from the worker's status: the model's card says it's here
    return cards.some((card) => card.flags.includes('Downloaded')) ? cards : null
  }, 'the minutes models, painted from the worker')
  await h.shot('minutes-models')
  const ids = cards.map((card) => card.id)
  h.check(
    ids.join() ===
      'LLAMA_3_2_1B_INST_Q4_0,QWEN3_1_7B_INST_Q4,QWEN3_4B_INST_Q4_K_M,QWEN3_8B_INST_Q4_K_M',
    `the minutes models: ${cards.map((card) => `${card.label} (${card.about}, ${card.size})`).join('; ')}`
  )
  h.check(
    cards
      .filter((card) => card.checked)
      .map((card) => card.id)
      .join() === 'QWEN3_1_7B_INST_Q4',
    'the one on this computer, Qwen3 1.7B, is the one picked'
  )
  const fast = cards.find((card) => card.id === 'QWEN3_1_7B_INST_Q4')
  h.check(
    fast?.flags.includes('Downloaded'),
    'and it says Downloaded: the minutes were written with it here'
  )
  const half = os.totalmem() / 2
  const needs = (card) => Number(card.about.match(/Needs about ([\d.]+) GB/)?.[1]) * 1e9
  h.check(
    cards.every(
      (card) =>
        card.heavy === needs(card) > half && /This computer has/.test(card.flags) === card.heavy
    ),
    `a memory warning only past half of this computer's ${Math.round(os.totalmem() / 1024 ** 3)} GB (${cards.filter((card) => card.heavy).length} warned)`
  )

  // A model that is not on this computer: its card has a Download, and it is not picked
  const other = cards.find((card) => !card.flags.includes('Downloaded'))
  if (other) {
    h.check(other.download, `${other.label} has a Download of its own`)
    await h.clickSelector(`.ai-model[data-model="${other.id}"]`)
    await h.expect(
      (id) =>
        document.querySelector(`.ai-model[data-model="${id}"]`)?.getAttribute('aria-checked') ===
        'false',
      'a model that is not on this computer is not picked',
      { args: [other.id] }
    )
  }
  await settings.close()
}
