// The call's shared notes: ana and bruno are in a call and write one document together, started
// from the Daily template. What one writes shows on the other's screen, attributed to its last
// editor; a block someone is typing in is locked for the other (read-only, "Ana is typing…") until
// they leave it; a checkbox with an @name becomes a task of the room whose owner is that person;
// and when both write in the same block at the same moment, neither loses words: the two texts end
// up in the document, one of them in a new line, on both screens. After the call the notes have a
// Notes tab with the same document.
const ROOM = (h) => `Notes ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`

// The lines of the document in `root`: kind, words, done, whether it has an owner and a task
const DOC = '#pane .notes-doc'

module.exports = {
  order: 62,
  plan: [['a', 'b']],
  timeout: 420000,
  roles: {
    async a(h) {
      const call = require('../lib/calls')(h)
      await h.signUp(ANA(h))
      const mine = (await h.waitMessage('identity', (m) => m.me?.key, 30000, 'who I am')).me.key
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')
      await h.startCall()
      h.signal('calling')
      await h.untilFile('b-in-call')
      await call.untilTiles(2)

      // The Notes tab starts empty: pick the Daily template, and both have its lines
      await call.tab('notes')
      await h.expect(
        () => !!document.querySelector('#pane .notes-start .notes-start__choice'),
        'the Notes tab offers the templates'
      )
      await h.click('Daily', { within: '#pane .notes-start' })
      const lines = await untilLines(h, DOC, 6, 'the Daily template: three headings, three bullets')
      h.check(
        lines
          .filter((line) => line.kind === 'heading')
          .map((line) => line.text)
          .join() === 'Yesterday,Today,Blockers',
        'the template has Yesterday, Today and Blockers'
      )
      h.signal('started')

      // What I type shows on bruno's screen, attributed to me
      await write(h, 2, 'Shipped the shared notes')
      h.signal('wrote-yesterday')
      await h.untilFile('b-saw-yesterday')

      // A block I am typing in is locked for him, with my name on it, until I leave it
      await write(h, 4, 'Reviewing the notes')
      h.signal('typing-today')
      // (still typing until he has seen it: the lock lasts a few seconds after the last word)
      for (let i = 0; i < 40 && !(await h.hasFile('b-saw-lock')); i++) {
        await write(h, 4, 'Reviewing the notes')
        await h.sleep(500)
      }
      await h.untilFile('b-saw-lock')
      await blur(h, 4)
      h.signal('left-today')
      await h.untilFile('b-saw-unlock')

      // His checkbox with my @name shows here, with me as its owner, and becomes a task
      await h.untilFile('b-made-task')
      const check = await untilLines(h, DOC, 7, 'his checkbox', (all) =>
        all.some((line) => line.kind === 'check' && /Review the PR/.test(line.text))
      )
      const task = check.find((line) => line.kind === 'check')
      h.check(task.owner && task.task, 'his checkbox shows me as its owner and a task of the room')
      await h.waitMessage(
        'tasks',
        (m) => m.tasks.some((it) => /Review the PR/.test(it.title) && it.owner === mine),
        60000,
        "the task 'Review the PR' is mine in the room's tasks"
      )

      // Both of us write in one block at the same moment (neither focused, so nobody is told
      // of the other in time): both texts stay
      const at = Date.now() + 2500
      h.signal('race-at', String(at))
      await h.sleep(Math.max(0, at - Date.now()))
      await bypass(h, 6, 'Blocked by the build')
      h.signal('a-raced')
      await h.untilFile('b-raced')
      await bothTexts(
        h,
        DOC,
        ['Blocked by the build', 'Blocked by the VPN'],
        'in the Blockers block'
      )
      h.signal('a-saw-both')
      await h.untilFile('b-saw-both')

      // And with both of us in the block, typing: the app of the one with the smaller key gives
      // its words a new line, or the lock keeps the other out; either way nothing is lost
      const again = Date.now() + 2500
      h.signal('again-at', String(again))
      await h.sleep(Math.max(0, again - Date.now()))
      await write(h, 4, 'Today: ana’s plan')
      h.signal('a-typed')
      await h.untilFile('b-typed')
      await bothTexts(h, DOC, ['Today: ana’s plan', 'Today: bruno’s plan'], 'in the Today block')
      h.signal('a-saw-plans')
      await h.untilFile('b-saw-plans')

      await h.shot('notes-tab')
      await h.leaveCall('End call for everyone')

      // After the call: the same document, in the call's notes
      await h.clickSelector('#pane-chat li.call-card button.call-card__open', { timeout: 60000 })
      await h.until(() => document.getElementById('pane')?.dataset.pane === 'notes', 'the notes')
      await h.click('Notes', { within: '#pane-notes .notes__tabs' })
      await bothTexts(
        h,
        '#pane-notes .notes-doc',
        [
          'Shipped the shared notes',
          'Blocked by the build',
          'Blocked by the VPN',
          'Today: ana’s plan',
          'Today: bruno’s plan'
        ],
        'in the call’s notes'
      )
      await h.shot('notes-after')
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
      await call.tab('notes')

      await h.untilFile('started')
      await untilLines(h, DOC, 6, 'the Daily template, started by ana')

      await h.untilFile('wrote-yesterday')
      const seen = await untilLines(h, DOC, 6, 'ana’s words', (all) =>
        all.some((line) => line.text === 'Shipped the shared notes')
      )
      const line = seen.find((it) => it.text === 'Shipped the shared notes')
      h.check(
        line.title.includes(`Ana ${h.tag}`),
        `the line says who last edited it (${line.title})`
      )
      h.signal('b-saw-yesterday')

      // Ana is typing in a block: it is read-only here, her name on it, her words as she types
      await h.untilFile('typing-today')
      await h.expect(
        () => {
          const input = document.querySelectorAll('#pane .notes-doc__list textarea')[3]
          const tag = input?.closest('li').querySelector('.notes-line__tag.is-typing')
          return !!input && input.readOnly && !!tag && /typing/.test(tag.textContent)
        },
        'ana’s block is locked for me, with “is typing…”',
        60000
      )
      h.signal('b-saw-lock')
      await h.untilFile('left-today')
      await h.expect(
        () => {
          const input = document.querySelectorAll('#pane .notes-doc__list textarea')[3]
          return !!input && !input.readOnly && input.value === 'Reviewing the notes'
        },
        'the block opens again, with her words, when she leaves it',
        60000
      )
      h.signal('b-saw-unlock')

      // A checkbox with @Ana: the shortcut makes the line a checkbox, the picker makes her its
      // owner, and the line's menu makes it a task
      await h.clickSelector('#pane .notes-doc__add')
      await untilLines(h, DOC, 7, 'a new line at the end')
      await write(h, 7, '[] Review the PR @An')
      await h.expect(
        () => !!document.querySelector('#pane .notes-people .notes-people__item'),
        'the people picker offers ana'
      )
      await h.js(() => {
        const item = [...document.querySelectorAll('#pane .notes-people__item')][0]
        item.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, cancelable: true }))
      })
      const made = await untilLines(h, DOC, 7, 'the checkbox with its owner', (all) =>
        all.some((it) => it.kind === 'check' && it.owner && /Review the PR @/.test(it.text))
      )
      h.check(made.length === 7, 'the line is a checkbox owned by ana')
      await h.clickSelector('#pane .notes-doc__list > li:nth-child(7) .notes-line__more')
      await h.click('Make a task', { within: '#pane .notes-menu' })
      await untilLines(h, DOC, 7, 'the checkbox as a task', (all) => all[6].task)
      h.signal('b-made-task')

      // The same block, at the same moment as ana
      const at = Number(await h.untilFile('race-at'))
      await h.sleep(Math.max(0, at - Date.now()))
      await bypass(h, 6, 'Blocked by the VPN')
      h.signal('b-raced')
      await h.untilFile('a-raced')
      await bothTexts(
        h,
        DOC,
        ['Blocked by the build', 'Blocked by the VPN'],
        'in the Blockers block'
      )
      h.signal('b-saw-both')
      await h.untilFile('a-saw-both')
      const again = Number(await h.untilFile('again-at'))
      await h.sleep(Math.max(0, again - Date.now()))
      await write(h, 4, 'Today: bruno’s plan')
      h.signal('b-typed')
      await h.untilFile('a-typed')
      await bothTexts(h, DOC, ['Today: ana’s plan', 'Today: bruno’s plan'], 'in the Today block')
      h.signal('b-saw-plans')
      await h.untilFile('a-saw-plans')
      await h.until(
        () => document.getElementById('pane')?.dataset.pane !== 'call',
        'the call to end',
        60000
      )
    }
  }
}

// The document's lines as the page shows them
function lines(h, root) {
  return h.js((sel) => {
    return [...document.querySelectorAll(`${sel} .notes-doc__list > li`)].map((li) => ({
      kind: [...li.classList].find((c) => c.startsWith('notes-line--'))?.slice(12),
      text: li.querySelector('textarea').value,
      done: li.classList.contains('is-done'),
      owner: li.classList.contains('has-owner'),
      task: !li.querySelector('.notes-line__task').hidden,
      title: li.title
    }))
  }, root)
}

// Waits for at least `n` lines (and `test` on them, if given), and resolves with them
async function untilLines(h, root, n, what, test = null) {
  const started = Date.now()
  for (;;) {
    const found = await lines(h, root.replace(' .notes-doc', ''))
    if (found.length >= n && (!test || test(found))) {
      h.check(true, what)
      return found
    }
    if (Date.now() - started > 60000) {
      h.check(false, what)
      throw new Error('FAIL ' + what)
    }
    await h.sleep(250)
  }
}

// Types in the n-th line (1-based) the way the page's own typing does: focus, value, input
function write(h, n, text) {
  return h.type(`${DOC}__list > li:nth-child(${n}) textarea`, text)
}

// The same without focus: the field is not "in", as when nobody told the app of the other
function bypass(h, n, text) {
  return h.js(
    (selector, value) => {
      const el = document.querySelector(selector)
      el.blur()
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set
      setter.call(el, value)
      el.dispatchEvent(new window.Event('input', { bubbles: true }))
    },
    `${DOC}__list > li:nth-child(${n}) textarea`,
    text
  )
}

function blur(h, n) {
  return h.js(
    (selector) => document.querySelector(selector).blur(),
    `${DOC}__list > li:nth-child(${n}) textarea`
  )
}

// Every text is somewhere in the document, and nothing was lost
async function bothTexts(h, root, texts, where) {
  await h.expect(
    (sel, wanted) => {
      const have = [...document.querySelectorAll(`${sel} .notes-doc__list textarea`)].map(
        (el) => el.value
      )
      return wanted.every((text) => have.includes(text))
    },
    `${texts.map((text) => `“${text}”`).join(' and ')} are both kept ${where}`,
    { ms: 90000, args: [root.replace(' .notes-doc', ''), texts] }
  )
}
