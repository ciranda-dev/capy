const fs = require('fs')
const path = require('path')
const kit = require('../lib/kit')

const ROOM = (h) => `Mine ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`
const PRICING = 'Pricing for the beta'
const OWNER = 'Installer owner'
const MORE = Array.from({ length: 8 }, (_, i) => `Follow up ${i + 1}`)
const HIS = 'Bruno’s own line'
const SAID_PRICE = 'The pricing for the beta goes up twenty percent'
const SAID_OWNER = 'Carla is the installer owner from Monday'
const LAST = '#pane-call .my-notes__line:last-child .my-notes__text'

module.exports = {
  order: 44,
  plan: [['a', 'b']],
  timeout: 600000,
  fakeQvac: true,
  roles: {
    async a(h) {
      await h.signUp(ANA(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')
      await h.startCall()
      h.signal('calling')
      await h.expect(
        (name) =>
          [...document.querySelectorAll('#pane-call .call__tile:not(.is-me) .call__name')].some(
            (el) => el.textContent.trim().startsWith(name)
          ),
        "bruno's tile is in the call",
        { args: [BRUNO(h)], ms: 60000 }
      )

      await h.panelTab('notes')
      await h.clickSelector('#pane-call .call-ins__mine')
      await h.until(
        () =>
          document
            .querySelector('#pane-call .call-ins__tabs [data-panel-tab="mynotes"]')
            ?.getAttribute('aria-selected') === 'true',
        'My notes, from the shared notes'
      )
      await h.expect(
        () => document.querySelectorAll('#pane-call .my-notes__line').length === 1,
        'My notes open with one empty line'
      )
      await h.shot('a-mine-empty')

      await write(h, PRICING)
      await h.sleep(2000)
      await write(h, OWNER, { enter: true })
      for (const line of MORE) await write(h, line, { enter: true })
      const kept = await h.poll(
        () =>
          h.worker.messages
            .filter((m) => m.type === 'my-notes')
            .map((m) => m.lines)
            .find((lines) => lines?.length === 2 + MORE.length && lines[1].text === OWNER),
        'the notes saved as typed, through the worker'
      )
      h.check(
        kept[0].text === PRICING && kept[1].ms > kept[0].ms && kept[0].ms > 0,
        `each line has its moment of the call (${kept[0].ms} ms, ${kept[1].ms} ms)`
      )
      const file = await h.poll(() => notesFile(h, OWNER), 'the notes on this computer’s disk')
      h.check(file.includes('my-notes'), `kept under app-storage/my-notes (${path.basename(file)})`)
      await h.expect(
        () =>
          /\d+:\d\d/.test(document.querySelector('#pane-call .my-notes__time')?.textContent || ''),
        'a line shows when in the call it was written'
      )

      await talk(h, [
        [kept[0].ms, 'Welcome, let us start with pricing'],
        [kept[0].ms + 500, SAID_PRICE],
        [kept[1].ms - 1000, SAID_OWNER]
      ])
      h.signal('a-wrote')
      await h.shot('a-mine-call')
      const size = h.win.getContentSize()
      h.win.setContentSize(860, 620)
      await h.sleep(600)
      await h.shot('a-mine-call-small')
      h.win.setContentSize(size[0], size[1])

      await h.untilFile('b-checked')
      await h.leaveCall()
      h.signal('a-left')
      await h.untilFile('b-left')

      await openNotes(h)
      await notesTab(h, 'My notes')
      const points = await h.expect(
        () => {
          const texts = [...document.querySelectorAll('#pane-notes .my-notes-view__point-text')]
          return texts.length >= 3 ? texts.map((el) => el.textContent) : null
        },
        'the AI added points under the lines',
        { ms: 180000, every: 500 }
      )
      h.check(
        points.includes(SAID_PRICE) && points.includes(SAID_OWNER),
        `the points are what was said around each line (${points.join(' | ')})`
      )
      h.check(!points.some((text) => /Mars/.test(text)), 'what the model made up is not shown')
      const view = await h.js((own) => {
        const lines = [...document.querySelectorAll('#pane-notes .my-notes-view__line')]
        const first = lines[0]
        return {
          own: first?.querySelector('.my-notes-view__text')?.textContent,
          under: first?.querySelectorAll('.my-notes-view__point').length,
          chips: [...document.querySelectorAll('#pane-notes .my-notes-view__point .chip')].every(
            (chip) => /^\d+:\d\d$/.test(chip.textContent)
          ),
          notice: !!document.querySelector('#pane-notes .my-notes-view .ai-notice'),
          private: !!document.querySelector('#pane-notes .my-notes-view__private'),
          count: lines.length,
          first: own
        }
      }, PRICING)
      h.check(view.own === PRICING && view.under >= 1, 'her words as typed, the points under them')
      h.check(view.chips, 'each point has a chip to its moment')
      h.check(view.notice && view.private, 'the AI’s notice, and that only she sees them')
      h.check(view.count === 2 + MORE.length, `every line she wrote (${view.count})`)
      await h.js(() => new Promise((resolve) => window.requestAnimationFrame(() => resolve(true))))
      await h.shot('a-mine-expanded')

      await h.clickSelector('#pane-notes .my-notes-view__point .chip')
      await h.expect(
        () =>
          document.querySelector('#pane-notes .notes__tab.is-on')?.textContent === 'Transcript' &&
          !!document.querySelector('#pane-notes .notes-turn.is-found'),
        'the transcript, at the line the point comes from'
      )
      await notesTab(h, 'My notes')

      await look(h, { language: 'ar' })
      await h.until(() => document.documentElement.dir === 'rtl', 'right to left')
      await h.shot('a-mine-ar')
      await look(h, { language: 'en' })
      await h.until(() => document.documentElement.dir === 'ltr', 'left to right')
      await look(h, { theme: 'light' })
      await h.shot('a-mine-light')
      await look(h, { theme: 'dark' })
      h.win.setContentSize(860, 620)
      await h.sleep(600)
      await h.shot('a-mine-small')
      h.win.setContentSize(size[0], size[1])
      await h.sleep(600)

      await h.clickSelector('#pane-notes .my-notes-view__foot .my-notes__share')
      await h.until(() => !!document.querySelector('.my-notes-share'), 'the share dialog')
      await h.clickSelector('.my-notes-share__tick input')
      await h.until(
        () =>
          document.querySelector('.modal-dialog')?.getAnimations({ subtree: true }).length === 0,
        'the share dialog drawn'
      )
      await h.js(() => new Promise((resolve) => window.requestAnimationFrame(() => resolve(true))))
      await h.shot('a-share')
      await h.click('Share', { within: '.modal-dialog' })
      await h.until(() => !document.querySelector('.my-notes-share'), 'shared')
      await notesTab(h, 'Notes')
      const shared = await h.expect(
        (name, own, said) => {
          const text = document.querySelector('#pane-notes .notes-shared')?.innerText || ''
          const values = [...document.querySelectorAll('#pane-notes .notes-shared textarea')].map(
            (el) => el.value
          )
          const all = text + '\n' + values.join('\n')
          return all.includes('Notes by ' + name) && all.includes(own) && all.includes('✦ ' + said)
            ? values
            : null
        },
        'her lines and the AI’s marked points in the shared notes',
        { args: [ANA(h), PRICING, SAID_PRICE], ms: 60000 }
      )
      h.check(
        shared.some((line) => /added by an AI/.test(line)),
        'with the line that says what the AI added'
      )
      await h.shot('a-shared')
      h.signal('a-shared')
      await h.untilFile('b-done')
    },

    async b(h) {
      await h.signUp(BRUNO(h), { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('joined-room')
      await h.untilFile('calling')
      await h.answerRing()
      await h.untilFile('a-wrote')

      h.check(
        !JSON.stringify(h.worker.messages).includes(PRICING),
        'his worker never said a word of her notes'
      )
      h.check(
        !(await h.js((said) => document.body.innerText.includes(said), PRICING)),
        'nor does his screen show one'
      )
      await h.panelTab('mynotes')
      await h.type(LAST, HIS)
      await h.poll(
        () => h.worker.messages.some((m) => m.type === 'my-notes' && m.lines?.[0]?.text === HIS),
        'his own line saved'
      )
      h.check(
        !(await h.js(
          (said) =>
            document.querySelector('#pane-call .call-ins__content').innerText.includes(said),
          PRICING
        )),
        'his My notes have only his line'
      )
      await h.shot('b-mine-call')
      await h.js(async () => {
        window.bridge.writeWorkerIPC(
          '/workers/qvac.js',
          JSON.stringify({ t: 'fake-models', llm: false })
        )
        const ai = await import('./js/ai.js')
        await ai.status()
      })
      h.signal('b-checked')
      await h.untilFile('a-left')
      await h.leaveCall()
      h.signal('b-left')

      await openNotes(h)
      await notesTab(h, 'My notes')
      await h.expect(
        () =>
          /Download a model in Settings → Notes & AI/.test(
            document.querySelector('#pane-notes .my-notes-view__ai')?.textContent
          ),
        'no model here: the tab says what is missing',
        { ms: 60000 }
      )
      const own = await h.js(() =>
        [...document.querySelectorAll('#pane-notes .my-notes-view__text')].map(
          (el) => el.textContent
        )
      )
      h.check(own.length === 1 && own[0] === HIS, `only his own line (${own.join(' | ')})`)
      await h.shot('b-mine-nomodel')

      await h.untilFile('a-shared')
      await notesTab(h, 'Notes')
      await h.expect(
        (name, own, said) => {
          const values = [...document.querySelectorAll('#pane-notes .notes-shared textarea')].map(
            (el) => el.value
          )
          return (
            values.includes('Notes by ' + name) &&
            values.includes(own) &&
            values.some((line) => line.startsWith('✦ ' + said))
          )
        },
        'ana’s shared lines, with the AI’s points marked, in the shared notes',
        { args: [ANA(h), PRICING, SAID_PRICE], ms: 120000, every: 500 }
      )
      await h.shot('b-shared')
      h.signal('b-done')
    }
  }
}

async function write(h, text, { enter = false } = {}) {
  if (enter) {
    const before = await h.js(() => document.querySelectorAll('#pane-call .my-notes__line').length)
    await h.key(LAST, 'Enter')
    await h.until(
      (n) => document.querySelectorAll('#pane-call .my-notes__line').length === n + 1,
      'a new line',
      { args: [before] }
    )
  }
  await h.type(LAST, text)
}

async function talk(h, script) {
  const call = h.worker.messages.filter((m) => m.type === 'call' && m.callId).at(-1)
  await h.js(
    async (roomId, callId, lines) => {
      const bus = await import('./js/bus.js')
      for (const [startMs, text] of lines) {
        bus.send('add-segment', {
          roomId,
          callId,
          startMs,
          endMs: startMs + 2500,
          text,
          lang: 'en'
        })
      }
    },
    call.roomId,
    call.callId,
    script
  )
}

async function openNotes(h) {
  await h.clickSelector('#pane-chat .call-card__open', { timeout: 60000 })
  await h.until(() => document.getElementById('pane')?.dataset.pane === 'notes', 'the notes')
}

async function notesTab(h, label) {
  await h.until(
    (want) => {
      const tab = [...document.querySelectorAll('#pane-notes .notes__tab')].find(
        (el) => el.textContent === want
      )
      tab?.click()
      return tab?.classList.contains('is-on')
    },
    `the notes' ${label} tab`,
    { args: [label], ms: 120000, every: 500 }
  )
}

async function look(h, { language, theme }) {
  await h.js(
    async (code, shade) => {
      const settings = await import('./js/settings.js')
      if (code) settings.set('language', code)
      if (shade) {
        settings.set('theme', shade)
        window.dispatchEvent(new Event('capy:look'))
      }
    },
    language || null,
    theme || null
  )
  await h.sleep(500)
}

function notesFile(h, text) {
  const dir = path.join(h.storage, 'app-storage', 'my-notes')
  return fs.existsSync(dir) ? kit.findOnDisk(dir, [text])[0]?.file : null
}
