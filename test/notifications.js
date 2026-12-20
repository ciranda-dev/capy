const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef

function load(t) {
  const Module = require('module')
  const shown = []
  class Notification {
    static isSupported() {
      return true
    }

    constructor(options) {
      this.options = options
      this.handlers = {}
    }

    on(name, fn) {
      this.handlers[name] = fn
    }

    show() {
      shown.push(this)
    }

    close() {}
  }
  const at = require.resolve('electron')
  const stub = new Module(at)
  stub.exports = { Notification }
  stub.loaded = true
  const before = require.cache[at]
  require.cache[at] = stub
  const file = require.resolve('../electron/notifications')
  delete require.cache[file]
  const notifications = require(file)
  t.teardown(() => {
    delete require.cache[file]
    if (before) require.cache[at] = before
    else delete require.cache[at]
  })
  return { notifications, shown }
}

const CALL = '001797726291733-d048b5c1'

test('a click opens what the notification is about', { skip: isBare }, (t) => {
  const { notifications, shown } = load(t)
  const did = []
  const ways = { show: () => did.push('show'), command: (cmd) => did.push(cmd) }
  const open = { type: 'open-panel', roomId: 'r1', panel: 'decisions', callId: CALL }
  notifications.openNotice({ title: 'Still true?', body: 'We ship on Friday' }, open, ways)
  t.is(shown.length, 1)
  t.alike([shown[0].options.title, shown[0].options.body], ['Still true?', 'We ship on Friday'])
  shown[0].handlers.click()
  t.alike(did, ['show', open], 'the window comes forward, then the decision opens')

  notifications.openNotice({ title: 'Still true?' }, open, ways)
  let closed = false
  shown[1].close = () => (closed = true)
  notifications.clearRoom('r1')
  t.ok(closed, 'leaving its room takes it away')
})

test('an id is one of ours or nothing', { skip: isBare }, (t) => {
  const { notifications } = load(t)
  t.is(notifications.idOf(CALL), CALL)
  t.is(notifications.idOf('../x'), null)
  t.is(notifications.idOf(7), null)
})

test(
  'Mark as read marks what the notification showed, and a reply goes to its room',
  { skip: isBare },
  (t) => {
    const { notifications, shown } = load(t)
    const did = []
    const ways = {
      show: () => did.push('show'),
      command: (cmd) => did.push(cmd),
      t: (text) => text
    }
    notifications.roomNotice({ title: 'Bo', body: 'Lunch?', until: CALL }, 'r1', ways)
    shown[0].handlers.action({}, 0)
    notifications.roomNotice({ title: 'Bo', body: 'Lunch?', until: '../x' }, 'r1', ways)
    shown[1].handlers.reply({}, ' On my way ')
    t.alike(did, [
      { type: 'mark-read', roomId: 'r1', until: CALL },
      { type: 'reply', roomId: 'r1', text: ' On my way ' }
    ])
  }
)
