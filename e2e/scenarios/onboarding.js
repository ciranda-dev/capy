const fs = require('fs')
const path = require('path')
const { clipboard, ipcMain } = require('electron')
const worker = require('../lib/worker')

const APP = process.env.CAPY_E2E_APP || path.join(__dirname, '..', '..')
const { MARKERS } = require(path.join(APP, 'electron', 'wordsclip'))

const TITLE = 'Capy recovery words'
const WARNING =
  'Anyone with these 24 words can take over your Capy account. Keep the file somewhere safe and never share it.'

module.exports = {
  order: 5,
  plan: [['a']],
  timeout: 300000,
  speech: false,
  roles: {
    async a(h) {
      h.check((await h.booted()) === 'onboarding', 'opens on the onboarding')
      const picker = await h.expect(() => {
        const box = document.querySelector('#view-onboarding .ob-first .ob-lang [role="combobox"]')
        if (!box) return null
        const card = document.querySelector('#view-onboarding .ob-first .ob-card')
        const value = box.querySelector('.capy-select__value')
        const ring = box.querySelector('.ob-lang__flag')
        const centre = (el) => {
          const r = el.getBoundingClientRect()
          return r.left + r.width / 2
        }
        const r = ring?.getBoundingClientRect()
        return {
          label: box.getAttribute('aria-label'),
          popup: box.getAttribute('aria-haspopup'),
          expanded: box.getAttribute('aria-expanded'),
          type: box.type,
          tabbable: box.tabIndex >= 0 && !box.disabled,
          value: box.value,
          options: box.options.map((o) => [o.value, o.label]),
          text: value?.textContent.trim(),
          lang: value?.getAttribute('lang'),
          first: box.firstElementChild === ring,
          flag: !!ring?.querySelector('svg.lang-flag__art'),
          ring: r ? [Math.round(r.width), Math.round(r.height)] : null,
          round: ring ? window.getComputedStyle(ring).borderRadius : null,
          off: Math.round(Math.abs(centre(box) - centre(card)))
        }
      }, 'the first screen offers the language')
      h.log('picker: ' + JSON.stringify(picker))
      await h.sleep(600)
      await h.shot('first-screen')
      h.check(
        picker.label === 'Language' && picker.popup === 'listbox' && picker.expanded === 'false',
        'it is a closed select named Language'
      )
      h.check(
        JSON.stringify(picker.options) ===
          JSON.stringify([
            ['en', 'English'],
            ['pt-BR', 'Português'],
            ['es', 'Español'],
            ['ar', 'العربية']
          ]),
        'English, Português, Español and العربية, each named in itself (11.26)'
      )
      h.check(
        picker.value === 'en' && picker.text === 'English' && picker.lang === 'en',
        'the box shows English, the one in use, in its language'
      )
      h.check(
        picker.first && picker.flag && picker.ring?.join() === '18,18' && picker.round === '50%',
        `with its flag first, in an 18 px circle (${picker.ring}, ${picker.round})`
      )
      h.check(picker.off <= 1, `centred under the card (${picker.off} px off)`)
      h.check(
        picker.type === 'button' && picker.tabbable,
        'the select is a button the keyboard reaches'
      )

      await h.clickSelector('#view-onboarding .ob-lang [role="combobox"]')
      const list = await openList(h)
      h.log('list: ' + JSON.stringify(list))
      await h.shot('first-screen-select-open')
      h.check(
        JSON.stringify(list.rows.map((row) => [row.lang, row.text, row.selected])) ===
          JSON.stringify([
            ['en', 'English', 'true'],
            ['pt-BR', 'Português', 'false'],
            ['es', 'Español', 'false'],
            ['ar', 'العربية', 'false']
          ]),
        'the list: the four in their own languages, English picked'
      )
      h.check(
        list.rows.every((row) => row.flag && row.ring === '18,18') && list.rows[0].ticked,
        'each with its flag, the picked one with the check'
      )
      h.check(
        list.under,
        'the list opens under the box (over it, with no room below), as wide as it'
      )
      await h.key('#view-onboarding .ob-lang [role="combobox"]', 'Escape')
      await h.until(() => !document.querySelector('.capy-select__list'), 'Escape closes the list')

      await h.js(() => {
        document.activeElement?.blur()
        document.documentElement.dataset.theme = 'light'
      })
      await h.sleep(300)
      await h.shot('first-screen-light')
      await h.clickSelector('#view-onboarding .ob-lang [role="combobox"]')
      await openList(h)
      await h.shot('first-screen-light-select-open')
      await h.key('#view-onboarding .ob-lang [role="combobox"]', 'Escape')
      await h.js(() => {
        document.documentElement.dataset.theme = 'dark'
      })

      const pids = worker.pids()
      h.check(pids.length === 1, `the worker runs as pid ${pids}`)
      await mark(h)
      await h.focus()
      await h.js(() =>
        document.querySelector('#view-onboarding .ob-lang [role="combobox"]').focus()
      )
      h.check(
        (await h.js(() => document.activeElement?.getAttribute('aria-label'))) === 'Language',
        'the select takes the focus'
      )
      press(h, 'Down')
      await onOption(h, 'en', 'the arrow opens the list on English')
      press(h, 'Down')
      await onOption(h, 'pt-BR', 'and the next one is Português')
      press(h, 'Return')
      await inPlace(h, 'pt-BR', pids, 'Enter on Português')
      const kept = await stored(h)
      h.check(kept.language === 'pt-BR', 'Português is kept on this device')
      await inPortuguese(h)

      await mark(h)
      await h.pickLanguage('en')
      await inPlace(h, 'en', pids, 'English from the list')
      h.check((await stored(h)).language === 'en', 'English is kept on this device')
      await inEnglish(h)
      await signUpAndSave(h)
    }
  }
}

async function inPortuguese(h) {
  const pt = dictionary()
  h.check((await h.booted()) === 'onboarding', 'still on the onboarding')
  const seen = await h.expect(() => {
    const card = document.querySelector('#view-onboarding .ob-first .ob-card')
    if (!card) return null
    return {
      lang: document.documentElement.lang,
      title: card.querySelector('.ob-card__title')?.textContent.trim(),
      step: card.querySelector('.ob-stepper__count')?.textContent.trim(),
      picked: document.querySelector('#view-onboarding .ob-lang [role="combobox"]')?.value,
      shown: document
        .querySelector('#view-onboarding .ob-lang .capy-select__value')
        ?.getAttribute('lang')
    }
  }, 'the first screen in Portuguese')
  h.log('first screen: ' + JSON.stringify(seen))
  await h.sleep(600)
  await h.shot('first-screen-pt')
  h.check(seen.lang === 'pt-BR', 'the page is lang="pt-BR"')
  h.check(
    seen.title === pt['Meet privately, peer to peer.'] &&
      seen.step === pt['Welcome · 2 short steps'],
    `the first screen speaks Portuguese: "${seen.title}"`
  )
  h.check(seen.picked === 'pt-BR' && seen.shown === 'pt-BR', 'the select shows Português')
}

async function inEnglish(h) {
  h.check((await h.booted()) === 'onboarding', 'opens on the onboarding')
  await h.expect(
    () =>
      document.documentElement.lang === 'en' &&
      document.querySelector('#view-onboarding .ob-card__title')?.textContent.trim() ===
        'Meet privately, peer to peer.',
    'the first screen in English again'
  )
}

async function signUpAndSave(h) {
  const saved = takeSaveText(h)

  const words = await h.signUp(`Ana ${h.tag}`, {
    onName: async () => {
      h.check(!protecting(), 'the name step shows no words: nothing kept out of screenshots')
      await h.shot('name-step')
    }
  })
  h.check(words.length === 24, 'signed up in two steps, the tour after them')
  h.check(!protecting(), 'nor after it')

  const nudge = () => document.querySelector('.side__update--nudge:not([hidden])')?.textContent
  h.check(!(await h.js(nudge)), 'no reminder before the first room')
  await h.createRoom(`Saved ${h.tag}`)
  const card = await h.until(nudge, 'the reminder to save the words, with the first room')
  h.check(card.includes('Save your 24 words'), `the sidebar says "${card.slice(0, 60)}…"`)
  h.check(
    !words.some((word, i) => i < 23 && card.includes(word + ' ' + words[i + 1])),
    'the card carries none of the words'
  )
  await h.shot('nudge-words')

  ipcMain.removeHandler('app:canPromptTouchID')
  ipcMain.handle('app:canPromptTouchID', () => false)
  await h.click('Save my words', { within: '.side__update--nudge' })
  await h.until(
    () =>
      document.getElementById('app').dataset.view === 'settings' &&
      document
        .querySelector('.set-main .set-hero__meta, .set-main')
        ?.textContent.includes('Not saved yet'),
    'Recovery words, which says they aren’t saved yet'
  )
  h.check(
    await h.js(() => {
      const save = [...document.querySelectorAll('.words__actions button')].find(
        (el) => el.textContent.trim() === 'Save as a text file'
      )
      return (
        !!save &&
        save.hidden &&
        document.querySelector('.words__file-warning')?.classList.contains('is-off')
      )
    }),
    'Save as a text file and its warning wait for the words'
  )
  await h.poll(
    () =>
      h.js(async () => {
        if (document.querySelector('.words__sheet.is-shown')) return true
        const reveal = document.querySelector('.words__reveal')
        reveal?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
        await new Promise((resolve) => setTimeout(resolve, 900))
        return !!document.querySelector('.words__sheet.is-shown')
      }),
    'the words to show after holding the button'
  )
  await h.poll(() => protecting(), 'the words kept out of screenshots while they show')
  const shown = await h.js(() => ({
    warning: document.querySelector('.words__file-warning:not(.is-off)')?.textContent.trim(),
    save: [...document.querySelectorAll('.words__actions button')].some(
      (el) => el.textContent.trim() === 'Save as a text file' && !el.hidden
    )
  }))
  h.check(shown.save && shown.warning === WARNING, 'with the words: the button and the warning')
  await h.click('Save as a text file', { within: '.words__actions' })
  await h.poll(() => saved.length > 0, 'the file handed to main')
  checkFile(h, saved.shift(), words, 'Settings')
  await h.shot('recovery-words')
  await copiesConcealed(h, words)
  await h.click('Hide words', { within: '.words__actions' })
  h.check(
    await h.js(
      () => !!document.querySelector('.words__file-warning')?.classList.contains('is-off')
    ),
    'hiding the words hides the warning too'
  )
  await h.poll(() => !protecting(), 'the window let go once they are hidden')
  h.check(
    await h.js(() => /Shown /.test(document.querySelector('.set-main')?.textContent || '')),
    'the pill says when they were shown'
  )
  const settings = require('../lib/settings')(h)
  await settings.close()

  const again = await h.until(() => {
    const text = document.querySelector('.side__update--nudge:not([hidden])')?.textContent
    return text?.includes('Checked your paper?') ? text : null
  }, 'the reminder’s second form')
  h.check(again.includes('Type three of them from your paper'), 'it asks for three words')
  await h.shot('nudge-check')
  await h.click('Check 3 words', { within: '.side__update--nudge' })
  await h.until(
    () => !!document.querySelector('.words-quiz:not([hidden]) input'),
    'Check 3 words opens'
  )
  await h.poll(() => protecting(), 'kept out of screenshots while three are asked')
  await checkSaysNothingOfTheList(h, words)
  await h.js((list) => {
    for (const input of document.querySelectorAll('.words-quiz input')) {
      const n = Number(/\d+/.exec(input.getAttribute('aria-label'))[0])
      input.value = list[n - 1]
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
  }, words)
  await h.clickSelector('.words-quiz button[type="submit"]:not(:disabled)')
  await h.until(
    () =>
      document
        .querySelector('.words-quiz')
        ?.textContent.includes('These 3 words match. Check the other 21 too.'),
    'the three words match'
  )
  await h.until(
    () => /Checked /.test(document.querySelector('.set-main')?.textContent || ''),
    'the pill says Checked'
  )
  await h.shot('recovery-checked')
  await h.poll(() => !protecting(), 'the window let go after the check', 10000)
  await settings.close()
  await h.sleep(500)
  h.check(!(await h.js(nudge)), 'checked: the reminder is done')
}

async function copiesConcealed(h, words) {
  await clipboard.writeText('')
  await h.focus()
  await h.clickSelector('.words__actions button[aria-describedby="words-copied"]')
  await h.poll(
    async () => (await clipboard.readText()) === words.join(' '),
    'Copy words: the 24 words on the clipboard'
  )
  const markers = Object.keys(MARKERS[process.platform]?.() || {})
  const marked = []
  for (const type of markers) if (await clipboard.has(type)) marked.push(type)
  h.check(
    markers.length > 0 && marked.length === markers.length,
    `marked for the clipboard managers (${marked.map((type) => /"(.+)"/.exec(type)[1]).join(', ')})`
  )
  await h.poll(
    () =>
      h.js(() => document.querySelector('.words__copied')?.classList.contains('is-off') === false),
    'the line saying Capy clears them in a minute'
  )
  clipboard.clear()
}

async function checkSaysNothingOfTheList(h, list) {
  const seen = await h.js((words) => {
    const quiz = document.querySelector('.words-quiz')
    const inputs = [...quiz.querySelectorAll('input')]
    const input = inputs[0]
    const n = Number(/\d+/.exec(input.getAttribute('aria-label'))[0])
    const field = input.closest('.input')
    const submit = quiz.querySelector('button[type="submit"]')
    const state = () => ({
      invalid: field.classList.contains('is-invalid'),
      hint: quiz.querySelector('.input-hint')?.textContent.trim(),
      button: submit.textContent.trim(),
      disabled: submit.disabled
    })
    const type = (word) => {
      input.value = word
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const empty = state()
    const listWord = words.find((word) => word !== words[n - 1])
    type(listWord)
    const onList = state()
    input.dispatchEvent(new window.FocusEvent('blur'))
    const left = state()
    type('qzxv')
    const madeUp = state()
    type('')
    return {
      boxes: inputs.length,
      quiet: inputs.every(
        (box) =>
          box.getAttribute('autocomplete') === 'off' &&
          box.getAttribute('autocorrect') === 'off' &&
          box.getAttribute('autocapitalize') === 'off' &&
          box.getAttribute('spellcheck') === 'false'
      ),
      fieldChildren: inputs.every(
        (box) => box.parentElement.querySelectorAll('input').length === 1
      ),
      empty,
      onList,
      left,
      madeUp,
      text: quiz.textContent
    }
  }, list)
  h.log('check: ' + JSON.stringify({ ...seen, text: undefined }))
  h.check(
    seen.boxes === 3 && seen.quiet,
    'Check 3 words’ boxes: autocomplete, autocorrect, autocapitalize and spellcheck off'
  )
  h.check(seen.fieldChildren, 'no suggestion in its boxes')
  h.check(
    seen.empty.disabled && seen.empty.button.includes('Type 3 words'),
    `its button says what's missing: "${seen.empty.button}"`
  )
  h.check(
    seen.onList.button.includes('Type 2 more') && seen.madeUp.button === seen.onList.button,
    'a word on the list and a made-up one count the same: one typed'
  )
  const quiet = (s) => !s.invalid && !s.hint
  h.check(
    quiet(seen.onList) && quiet(seen.left) && quiet(seen.madeUp),
    'while typed, or left, no box says whether its word is right or on the list'
  )
  h.check(!/word list/i.test(seen.text), 'nothing in the check speaks of a word list')
}

function checkFile(h, file, words, where) {
  const expected = [
    TITLE,
    WARNING,
    '',
    ...words.map((word, i) => String(i + 1).padStart(2, '0') + '. ' + word)
  ]
    .map((line) => line + '\n')
    .join('')
  h.log(
    `the file from ${where}: ${JSON.stringify({ ...file, text: file.text.split('\n').length + ' lines' })}`
  )
  h.check(file.name === TITLE + '.txt', `${where}: the file is "${file.name}"`)
  h.check(file.text === expected, `${where}: a title, the warning, then the 24 words numbered`)
  h.check(
    file.title === 'Save as a text file' && file.message === WARNING,
    `${where}: the dialog carries the warning`
  )
}

function openList(h) {
  return h.until(() => {
    const box = document.querySelector('#view-onboarding .ob-lang [role="combobox"]')
    const list = document.getElementById(box?.getAttribute('aria-controls') || '')
    if (box?.getAttribute('aria-expanded') !== 'true' || !list) return null
    const b = box.getBoundingClientRect()
    const l = list.getBoundingClientRect()
    return {
      rows: [...list.querySelectorAll('[role="option"]')].map((row) => {
        const ring = row.querySelector('.ob-lang__flag')
        const r = ring?.getBoundingClientRect()
        return {
          lang: row.getAttribute('lang'),
          text: row.querySelector('.capy-select__option-label')?.textContent.trim(),
          selected: row.getAttribute('aria-selected'),
          flag: !!ring?.querySelector('svg.lang-flag__art'),
          ring: r ? [Math.round(r.width), Math.round(r.height)].join() : null,
          ticked: !!row.querySelector('.capy-select__check .icon')
        }
      }),
      under:
        (l.top >= b.bottom || l.bottom <= b.top) &&
        Math.abs(l.left - b.left) <= 1 &&
        Math.abs(l.width - b.width) <= 1
    }
  }, 'the list to open')
}

function onOption(h, code, what) {
  return h.until(
    (want) => {
      const box = document.querySelector('#view-onboarding .ob-lang [role="combobox"]')
      const id = box?.getAttribute('aria-activedescendant')
      return (
        box?.getAttribute('aria-expanded') === 'true' &&
        document.getElementById(id || '')?.dataset.value === want
      )
    },
    what,
    { args: [code] }
  )
}

function press(h, keyCode) {
  h.win.webContents.sendInputEvent({ type: 'keyDown', keyCode })
  if (keyCode === 'Return') h.win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' })
  h.win.webContents.sendInputEvent({ type: 'keyUp', keyCode })
}

function stored(h) {
  return h.js(() => JSON.parse(localStorage.getItem('capy:settings') || '{}'))
}

function protecting() {
  return require(path.join(APP, 'electron', 'secure.js')).isProtecting()
}

function takeSaveText(h) {
  const saved = []
  ipcMain.removeHandler('app:save-text')
  ipcMain.handle('app:save-text', (evt, file) => {
    if (evt.sender !== h.win.webContents) return false
    saved.push(file)
    return true
  })
  return saved
}

function mark(h) {
  return h.js(() => {
    window.__beforeReload = true
  })
}

async function inPlace(h, code, pids, what) {
  await h.until((want) => document.documentElement.lang === want, `the page in ${code}`, {
    args: [code]
  })
  h.check(
    (await h.js(() => window.__beforeReload === true)) === true,
    `${what}: in place, the window didn't load again`
  )
  h.check(
    JSON.stringify(worker.pids()) === JSON.stringify(pids),
    `${what}: the worker is the same (pid ${worker.pids()})`
  )
}

function dictionary() {
  const app = process.env.CAPY_E2E_APP || path.join(__dirname, '..', '..')
  const source = fs.readFileSync(path.join(app, 'renderer', 'js', 'i18n', 'pt-BR.js'), 'utf8')
  return new Function(source.replace(/^[\s\S]*?export default/, 'return '))()
}
