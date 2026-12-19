// The call's one-time line over the Decision and Task buttons: "Mark a decision or a task at this
// moment of the call…" belongs to the call screen. It goes when the call ends, and while the
// messages, the notes or Settings take the window it isn't over them; back on the call screen it
// shows again, until Got it. The whole renderer, booted on the fake DOM (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const HINT = 'Mark a decision or a task at this moment of the call.'

test('should close the call’s one-time line with the call', { skip: isBare }, async (t) => {
  const { boot } = require('./helpers/boot-app.js') // Node's fs, os and url: never in Bare
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Lia', look: 1, status: '', words: true }
  })
  await app.settle(1300)
  const events = await app.load('js/events.js')
  const router = await app.load('js/router.js')
  const settings = await app.load('js/settings.js')
  const marks = await app.load('js/views/call/marks.js')
  const line = () => document.querySelector('.call-marks-note')

  // The call's bar, as call.js draws it: the two buttons
  const bar = document.createElement('div')
  bar.append(
    marks.markButton('decision', { roomId: 'r', moment: () => 1000, onChange() {} }),
    marks.markButton('task', { roomId: 'r', moment: () => 1000, onChange() {} })
  )
  document.body.append(bar)

  router.setPane('call')
  events.emit('call-state', { roomId: 'r', name: 'Team' })
  marks.markHint()
  t.ok(line()?.textContent.includes(HINT), 'pointed out on the call screen')

  // The messages take the window while the call goes on: not over them, and not drawn there
  router.setPane('chat')
  t.absent(line(), 'gone with the call screen')
  marks.markHint()
  t.absent(line(), 'a redraw of the call behind the messages draws nothing over them')
  // Settings too
  router.setPane('call')
  marks.markHint()
  t.ok(line(), 'back with the call screen')
  router.go('settings')
  t.absent(line(), 'not over Settings')
  router.go('main')
  router.setPane('call')
  marks.markHint()
  t.ok(line())

  // The call ends: it goes with it, Got it unpressed, and stays off the notes of the call
  events.emit('call-state', null)
  t.absent(line(), 'gone when the call ends')
  router.setPane('notes')
  marks.markHint()
  t.absent(line(), 'never over the call’s notes')
  t.not(settings.get('marksHint'), true, 'not dismissed: the next call points it out again')

  // Got it: never again on this device
  router.setPane('call')
  marks.markHint()
  const gotIt = line().querySelector('button')
  t.is(gotIt.textContent, 'Got it')
  gotIt.click()
  t.absent(line())
  t.is(settings.get('marksHint'), true)
  marks.markHint()
  t.absent(line(), 'dismissed for good')
  t.alike(app.uncaught, [], 'nothing thrown')
})
