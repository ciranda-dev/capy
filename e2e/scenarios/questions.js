const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')
const { dialog } = require('electron')

const ROOM = (h) => `Questions ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`
const DOCS = 'What about the docs?'
const FRIDAY = 'Can we ship on Friday?'
const LUNCH = 'Lunch after this?'
const BUDGET = 'Is the budget final?'
const LATER = 'Who owns the docs now?'

module.exports = {
  order: 131,
  plan: [['a', 'b']],
  timeout: 480000,
  roles: {
    async a(h) {
      const call = require('../lib/calls')(h)
      await h.signUp(ANA(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')
      await h.startCall()
      h.signal('calling')
      await h.untilFile('b-in-call')
      await call.untilTiles(2)
      h.win.setContentSize(1200, 800)
      await call.tab('questions')
      await h.expect(
        () =>
          document.querySelector('#pane-call .questions__empty')?.textContent ===
          'No questions yet.',
        'an empty Questions tab says so in one line'
      )
      await ask(h, DOCS)
      h.signal('a-asked')

      await h.untilFile('b-asked')
      await rowsAre(h, 4, 'the four questions reach the host')
      const budget = await row(h, BUDGET)
      h.check(budget.by === 'Anonymous', 'the anonymous question names nobody')
      h.check(!budget.text.includes(BRUNO(h)), 'not even in its row')
      h.check((await row(h, FRIDAY)).by === BRUNO(h), 'a named one names who asked')
      await act(h, FRIDAY, 'vote')
      await act(h, BUDGET, 'vote')
      await h.expect(
        (text) =>
          [...document.querySelectorAll('#pane-call .question')]
            .find((el) => el.querySelector('.question__text').textContent === text)
            ?.querySelector('.question__vote')
            .getAttribute('aria-pressed') === 'true',
        'my upvote is pressed',
        { args: [BUDGET], ms: 60000 }
      )
      await act(h, FRIDAY, 'answered')
      await act(h, DOCS, 'pinned')
      await act(h, LUNCH, 'hidden')
      await h.expect(
        (docs, friday, lunch) => {
          const texts = (sel) =>
            [...document.querySelectorAll(`#pane-call ${sel} > .question .question__text`)].map(
              (el) => el.textContent
            )
          const [open, answered] = document.querySelectorAll('#pane-call .questions__list')
          return (
            open.querySelector('.question .question__text')?.textContent === docs &&
            open.querySelector('.question__pinned') &&
            [...answered.querySelectorAll('.question__text')].map((el) => el.textContent).join() ===
              friday &&
            texts('.questions__hidden .questions__list').join() === lunch
          )
        },
        'pinned on top, the answered one in Answered, the hidden one folded away',
        { args: [DOCS, FRIDAY, LUNCH], ms: 60000 }
      )
      h.signal('a-marked')
      await h.untilFile('b-looked')
      await h.js(() => {
        const hidden = document.querySelector('#pane-call .questions__hidden')
        hidden.open = true
      })
      await h.sleep(500)
      await calm(h)
      await h.shot('call-host-dark')
      await look(h, { theme: 'light' })
      await h.shot('call-host-light')
      await look(h, { theme: 'dark', language: 'ar' })
      await h.expect(
        () => document.querySelector('#pane-call .call-ins__title')?.textContent === 'الأسئلة',
        'the tab in Arabic'
      )
      await h.shot('call-host-ar')
      await look(h, { language: 'en' })
      h.signal('a-done')
      await h.untilFile('b-done')
      await h.leaveCall()

      await h.until(
        () => document.getElementById('pane')?.dataset.pane === 'chat',
        'back in the room'
      )
      await h.clickSelector('#pane-chat li.call-card button.call-card__open', { timeout: 60000 })
      await h.until(() => document.getElementById('pane')?.dataset.pane === 'notes', 'the notes')
      await h.click('Questions', { within: '#pane-notes .notes__tabs' })
      const moment = await h.expect(
        () => document.querySelector('#pane-notes .question__moment')?.textContent,
        'a question answered during the call shows its moment',
        60000
      )
      h.check(/^Answered at \d+:\d\d$/.test(moment), `as a link (${moment})`)
      h.check(
        await h.js(() => document.querySelector('#pane-notes .question-new__anon').hidden),
        'after the call there is no asking anonymously'
      )
      await ask(h, LATER, { scope: '#pane-notes' })
      await h.sleep(500)
      await h.shot('notes-questions-dark')
      await look(h, { theme: 'light' })
      await h.shot('notes-questions-light')
      await look(h, { theme: 'dark' })
      await h.clickSelector('#pane-notes .question__moment')
      await h.expect(
        () =>
          document.querySelector('#pane-notes .notes-mark--question.is-found .notes-mark__kind')
            ?.textContent === 'Question answered',
        'the moment opens the transcript on the answered question'
      )
      await h.sleep(700)
      await h.shot('notes-transcript-mark')

      const dir = path.join(h.work, 'saved-a')
      fs.mkdirSync(dir, { recursive: true })
      const show = dialog.showSaveDialog
      try {
        const md = await save(h, path.join(dir, 'notes.md'), 'Save as Markdown…')
        const part = md.slice(md.indexOf('## Questions'))
        h.check(
          part.includes('### Answered\n\n- **' + FRIDAY + '** · ' + BRUNO(h)),
          'the minutes list the answered one first'
        )
        h.check(/answered at \d+:\d\d/.test(part), 'with its moment')
        h.check(
          part.includes('**' + BUDGET + '** · Anonymous · 1 vote'),
          'an anonymous one names nobody'
        )
        h.check(!md.includes(LUNCH), 'and a hidden one is never there')
        const pdf = path.join(dir, 'notes.pdf')
        await save(h, pdf, 'Save as PDF…', false)
        const png = path.join(h.work, 'shots', 'a-minutes-document.png')
        execFileSync('sips', ['-s', 'format', 'png', '-Z', '1600', pdf, '--out', png])
        h.check(fs.existsSync(png), 'the PDF’s first page as a picture')
      } finally {
        dialog.showSaveDialog = show
      }
    },

    async b(h) {
      const call = require('../lib/calls')(h)
      await h.signUp(BRUNO(h), { look: 1 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('joined-room')
      await h.untilFile('calling')
      await h.answerRing()
      h.signal('b-in-call')
      await call.untilTiles(2)
      h.win.setContentSize(1200, 800)
      await call.tab('questions')
      await h.expect(
        () => document.querySelector('#pane-call .question-new__anon')?.hidden === false,
        'with the host in the call, a member may ask anonymously',
        60000
      )
      await h.untilFile('a-asked')
      await rowsAre(h, 1, 'the host’s question is here')
      await act(h, DOCS, 'vote')
      await ask(h, FRIDAY)
      await act(h, FRIDAY, 'vote')
      await voted(h, FRIDAY, 'true')
      await act(h, FRIDAY, 'vote')
      await voted(h, FRIDAY, 'false')
      await ask(h, LUNCH)
      await h.type('#pane-call .question-new__input', BUDGET)
      await h.clickSelector('#pane-call .question-new__anon input')
      await h.sleep(300)
      await calm(h)
      await h.shot('composer-anon')
      await h.clickSelector('#pane-call .question-new__send')
      await rowsAre(h, 4, 'my anonymous question went through the host')
      h.check((await row(h, BUDGET)).by === 'You, anonymously', 'only I see it is mine')
      h.check(
        await h.js(() => document.querySelectorAll('#pane-call .question__act').length === 0),
        'a member has no marks to set'
      )
      h.signal('b-asked')

      await h.untilFile('a-marked')
      await h.expect(
        (friday, lunch) => {
          const answered = document.querySelectorAll('#pane-call .questions__list')[1]
          const hidden = document.querySelector('#pane-call .questions__hidden:not([hidden])')
          return (
            answered?.textContent.includes(friday) &&
            hidden?.textContent.includes(lunch) &&
            document.querySelector('#pane-call .question.is-pinned .question__pinned')
          )
        },
        'the host’s marks reach me: answered, pinned, and my own hidden one shown to me alone',
        { args: [FRIDAY, LUNCH], ms: 60000 }
      )
      await h.sleep(500)
      await calm(h)
      await h.shot('call-member')
      h.signal('b-looked')
      await h.untilFile('a-done')
      h.signal('b-done')
      await h.leaveCall()
    }
  }
}

async function calm(h) {
  await h.js(() =>
    document.querySelector('.call-marks-note--hint .call-marks-note__action')?.click()
  )
  await h.sleep(500)
}

async function ask(h, text, { scope = '#pane-call' } = {}) {
  await h.type(`${scope} .question-new__input`, text)
  await h.clickSelector(`${scope} .question-new__send`)
  await h.expect(
    (where, words) =>
      [...document.querySelectorAll(`${where} .question__text`)].some(
        (el) => el.textContent === words
      ),
    `"${text}" is asked`,
    { args: [scope, text], ms: 60000 }
  )
}

function rowsAre(h, n, what) {
  return h.expect(
    (count) => document.querySelectorAll('#pane-call .question').length === count,
    what,
    { args: [n], ms: 90000 }
  )
}

function row(h, text) {
  return h.js((words) => {
    const item = [...document.querySelectorAll('#pane-call .question')].find(
      (el) => el.querySelector('.question__text').textContent === words
    )
    return { by: item.querySelector('.question__by').textContent, text: item.textContent }
  }, text)
}

async function act(h, text, name) {
  await h.until(
    (words, which) => {
      const item = [...document.querySelectorAll('#pane-call .question')].find(
        (el) => el.querySelector('.question__text').textContent === words
      )
      const button = item?.querySelector(`[data-act="${which}"]`)
      if (!button) return false
      button.click()
      return true
    },
    `${name} on "${text}"`,
    { args: [text, name] }
  )
}

function voted(h, text, pressed) {
  return h.expect(
    (words, want) =>
      [...document.querySelectorAll('#pane-call .question')]
        .find((el) => el.querySelector('.question__text').textContent === words)
        ?.querySelector('.question__vote')
        .getAttribute('aria-pressed') === want,
    pressed === 'true' ? 'an upvote is pressed' : 'pressed again, it is taken back',
    { args: [text, pressed], ms: 60000 }
  )
}

async function look(h, { theme, language }) {
  await h.js(
    async (next, code) => {
      const settings = await import('./js/settings.js')
      if (next) {
        settings.set('theme', next)
        window.dispatchEvent(new Event('capy:look'))
      }
      if (code) settings.set('language', code)
    },
    theme || '',
    language || ''
  )
  if (theme) {
    await h.until((want) => document.documentElement.dataset.theme === want, 'the theme', {
      args: [theme]
    })
  }
  if (language) {
    await h.until((want) => document.documentElement.lang === want, 'the language', {
      args: [language]
    })
  }
  await h.sleep(600)
}

async function save(h, file, label, read = true) {
  dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: file })
  await h.clickSelector('.notes__export')
  await h.click(label, { within: '.menu' })
  await h.poll(() => fs.statSync(file, { throwIfNoEntry: false })?.size > 0, label, 60000)
  return read ? fs.readFileSync(file, 'utf8') : null
}
