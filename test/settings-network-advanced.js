const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const NODE = '203.0.113.10:49742'
const OTHER = '198.51.100.20:49742'

function sentOf(app, type) {
  return app.ipc.sent
    .map(({ data }) => {
      try {
        return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
      } catch {
        return null
      }
    })
    .filter((message) => message?.type === type)
}

async function open(t) {
  const { boot } = require('./helpers/boot-app.js')
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
  const proto = Object.getPrototypeOf(document.createElement('dialog'))
  const close = proto.close
  proto.close = function () {
    const was = this.open
    close.call(this)
    if (was) this.dispatchEvent(new Event('close'))
  }
  t.teardown(() => (proto.close = close))
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Lia', look: 1, status: '', words: true }
  })
  await app.settle(1300)
  const events = await app.load('js/events.js')
  events.emit('open-settings', { tab: 'network' })
  await app.settle(50)
  const card = document.querySelector('.net-advanced')
  const field = card.querySelector('#net-node-input')
  const hint = card.querySelector('#net-node-hint')
  const add = [...card.querySelectorAll('button')].find((b) => b.textContent === 'Add')
  const modes = card.querySelectorAll('.net-mode')
  const toasts = () => document.getElementById('toasts').textContent
  const type = (value) => {
    field.value = value
    field.dispatchEvent(new Event('input'))
  }
  const bootstrap = async (nodes, mode = 'public', restart = false) => {
    app.frame({ type: 'bootstrap', nodes, mode, active: { nodes: [], mode: 'public' }, restart })
    await app.settle(10)
  }
  return { app, card, field, hint, add, modes, toasts, type, bootstrap }
}

test(
  'should read the worker’s bootstrap reply and say each node’s reach',
  { skip: isBare },
  async (t) => {
    const { app } = await open(t)
    const { cleanBootstrap, reachOf, addProblem } = await app.load(
      'js/views/settings/network-advanced.js'
    )
    t.is(cleanBootstrap(null), null)
    t.alike(cleanBootstrap({ nodes: [NODE, 7, null, NODE, ''], mode: 'private', restart: true }), {
      nodes: [NODE, '7'],
      mode: 'private',
      restart: true
    })
    t.alike(
      cleanBootstrap({ nodes: [], mode: 'private', restart: 'yes' }),
      { nodes: [], mode: 'public', restart: false },
      'no node: the public network, whatever the mode says'
    )
    t.is(cleanBootstrap({ nodes: Array.from({ length: 40 }, (_, i) => i + ':1') }).nodes.length, 16)
    t.alike(reachOf(undefined), { state: 'none', text: 'Not tested', tone: '' })
    t.alike(reachOf('checking'), { state: 'checking', text: 'Checking', tone: 'accent' })
    t.alike(reachOf({ reachable: false, ms: null }), {
      state: 'down',
      text: 'Unreachable',
      tone: 'danger'
    })
    t.is(reachOf({ reachable: true, ms: 36.6 }).text, 'Reachable · 37 ms')
    t.is(reachOf({ reachable: true, ms: null }).text, 'Reachable')
    t.is(
      addProblem('invalid-node'),
      'That isn’t an address. Use host:port, such as 203.0.113.10:49742.'
    )
    t.is(addProblem('too-many-nodes'), 'Capy takes up to 16 nodes. Remove one to add another.')
    t.is(addProblem(undefined), 'Something went wrong. Try again.')
  }
)

test(
  'should show the card from the worker’s reply, empty or with nodes',
  { skip: isBare },
  async (t) => {
    const { app, card, modes, bootstrap } = await open(t)
    t.ok(sentOf(app, 'get-bootstrap').length > 0, 'it asks the worker when the tab opens')
    t.ok(card.hidden, 'nothing until the worker says what it keeps')
    const panel = document.querySelector('.net-panel')
    const cards = [...panel.children]
    t.is(
      cards.indexOf(card),
      cards.indexOf(panel.querySelector('.net-card')) + 1,
      'under Connection'
    )
    const hints = () =>
      [...card.querySelectorAll('.set-card__body > .set-hint')]
        .filter((hint) => !hint.hidden)
        .map((hint) => hint.textContent)

    await bootstrap([])
    t.absent(card.hidden)
    t.is(card.querySelector('.set-card__title').textContent, 'Advanced network')
    t.ok(card.textContent.includes('No nodes added. Capy uses the public network.'))
    t.absent(card.querySelector('.net-node-row'), 'no rows')
    t.ok(
      [...modes].every((mode) => mode.getAttribute('aria-disabled') === 'true'),
      'no mode to choose'
    )
    t.ok(
      [...modes].every((mode) => mode.getAttribute('aria-checked') === 'false'),
      'none picked'
    )
    t.alike(hints(), [
      'No nodes added. Capy uses the public network.',
      'Add a node to choose a mode.'
    ])
    t.ok(card.querySelector('.net-restart').hidden, 'no restart line')
    t.is(card.querySelector('.net-count').textContent, '', 'no count')
    modes[1].click()
    await app.settle(10)
    t.absent(document.querySelector('dialog.set-modal'), 'a mode off does nothing')

    await bootstrap([NODE, OTHER], 'public')
    const rows = card.querySelectorAll('.net-node-row')
    t.is(rows.length, 2)
    t.is(rows[0].querySelector('.net-node').textContent, NODE)
    t.is(rows[0].querySelector('.chip').textContent, 'Not tested')
    t.is(card.querySelector('.net-count').textContent, '2')
    t.is(modes[0].getAttribute('aria-checked'), 'true', 'public plus your nodes')
    t.is(modes[1].getAttribute('aria-checked'), 'false')
    t.ok([...modes].every((mode) => mode.getAttribute('aria-disabled') === 'false'))
    t.alike(hints(), [], 'the list in their place')
    t.alike(app.uncaught, [], 'nothing thrown')
  }
)

test('should send what was typed and say why it was refused', { skip: isBare }, async (t) => {
  const { app, card, field, hint, add, toasts, type, bootstrap } = await open(t)
  await bootstrap([])
  t.is(hint.textContent, 'A node is given as host:port, such as 203.0.113.10:49742.')

  add.click()
  await app.settle(10)
  t.is(sentOf(app, 'add-bootstrap').length, 0, 'an empty field sends nothing')
  t.ok(hint.classList.contains('is-invalid'), 'and says it isn’t an address')

  type('203.0.113.10')
  t.absent(hint.classList.contains('is-invalid'), 'typing again clears it')
  add.click()
  await app.settle(10)
  t.alike(sentOf(app, 'add-bootstrap').pop(), { type: 'add-bootstrap', text: '203.0.113.10' })
  t.ok(add.classList.contains('is-busy'), 'Add waits for the worker')
  app.frame({
    type: 'error',
    request: 'add-bootstrap',
    message: 'not a node',
    code: 'invalid-node'
  })
  await app.settle(10)
  t.absent(add.classList.contains('is-busy'))
  t.is(hint.textContent, 'That isn’t an address. Use host:port, such as 203.0.113.10:49742.')
  t.ok(hint.classList.contains('is-invalid'))
  t.ok(card.querySelector('.input').classList.contains('is-invalid'), 'the field too')
  t.is(field.getAttribute('aria-invalid'), 'true')
  t.is(field.value, '203.0.113.10', 'what was typed stays to be fixed')

  type('203.0.113.10:49742 198.51.100.20:49742')
  add.click()
  await app.settle(10)
  t.absent(document.querySelector('dialog.set-modal'), 'nodes alone ask nothing')
  app.frame({
    type: 'error',
    request: 'add-bootstrap',
    message: 'too many',
    code: 'too-many-nodes'
  })
  await app.settle(10)
  t.is(hint.textContent, 'Capy takes up to 16 nodes. Remove one to add another.')
  add.click()
  await app.settle(10)
  app.frame({ type: 'error', request: 'add-bootstrap', message: 'disk full' })
  await app.settle(10)
  t.is(hint.textContent, 'Something went wrong. Try again.', 'no code: the usual failure')

  const sentBefore = sentOf(app, 'add-bootstrap').length
  type(' private 203.0.113.10:49742 198.51.100.20:49742 ')
  add.click()
  await app.settle(10)
  let dialog = document.querySelector('dialog.set-modal')
  t.is(dialog?.querySelector('.set-modal__title').textContent, 'Use the private DHT only?')
  t.is(sentOf(app, 'add-bootstrap').length, sentBefore, 'nothing sent before the confirm')
  ;[...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Cancel').click()
  await app.settle(10)
  t.is(sentOf(app, 'add-bootstrap').length, sentBefore, 'Cancel sends nothing')
  t.is(field.value, ' private 203.0.113.10:49742 198.51.100.20:49742 ', 'and keeps the text')

  field.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Enter' }))
  await app.settle(10)
  dialog = document.querySelector('dialog.set-modal')
  dialog.querySelector('.btn--primary').click()
  await app.settle(10)
  t.alike(sentOf(app, 'add-bootstrap').pop(), {
    type: 'add-bootstrap',
    text: 'private 203.0.113.10:49742 198.51.100.20:49742'
  })
  await bootstrap([NODE, OTHER], 'private', true)
  t.is(field.value, '', 'the field empties')
  t.is(hint.textContent, 'A node is given as host:port, such as 203.0.113.10:49742.')
  t.is(toasts(), 'Node added')
  t.is(card.querySelectorAll('.net-node-row').length, 2)
  t.is(card.querySelectorAll('.net-mode')[1].getAttribute('aria-checked'), 'true', 'private')

  type('private 192.0.2.21:49742')
  add.click()
  await app.settle(10)
  t.absent(document.querySelector('dialog.set-modal'), 'no confirm when already private')
  t.alike(sentOf(app, 'add-bootstrap').pop(), {
    type: 'add-bootstrap',
    text: 'private 192.0.2.21:49742'
  })
  t.alike(app.uncaught, [], 'nothing thrown')
})

test('should test a node and say how fast it answered', { skip: isBare }, async (t) => {
  const { app, card, bootstrap } = await open(t)
  await bootstrap([NODE, OTHER])
  const [first, second] = card.querySelectorAll('.net-node-row')
  const testOf = (row) => [...row.querySelectorAll('button')].find((b) => b.textContent === 'Test')
  testOf(first).click()
  await app.settle(10)
  t.alike(sentOf(app, 'test-bootstrap-node').pop(), { type: 'test-bootstrap-node', node: NODE })
  t.is(first.querySelector('.chip').textContent, 'Checking')
  t.ok(testOf(first).classList.contains('is-busy'))
  app.frame({ type: 'bootstrap-node', node: OTHER, reachable: false, ms: null })
  await app.settle(10)
  t.is(first.querySelector('.chip').textContent, 'Checking', 'another node’s answer isn’t this one')
  app.frame({ type: 'bootstrap-node', node: NODE, reachable: true, ms: 37.2 })
  await app.settle(10)
  t.is(first.querySelector('.chip').textContent, 'Reachable · 37 ms')
  t.ok(first.querySelector('.chip').classList.contains('chip--ok'))
  t.ok(first.querySelector('.chip__dot'), 'with its dot')
  t.absent(testOf(first).classList.contains('is-busy'))

  testOf(second).click()
  await app.settle(10)
  app.frame({ type: 'bootstrap-node', node: OTHER, reachable: false, ms: null })
  await app.settle(10)
  t.is(second.querySelector('.chip').textContent, 'Unreachable')
  t.ok(second.querySelector('.chip').classList.contains('chip--danger'))

  await bootstrap([NODE, OTHER], 'public', true)
  t.is(
    card.querySelectorAll('.net-node-row')[0].querySelector('.chip').textContent,
    'Reachable · 37 ms'
  )
  t.alike(app.uncaught, [], 'nothing thrown')
})

test('should remove a node and pick the mode after their confirms', { skip: isBare }, async (t) => {
  const { app, card, modes, toasts, bootstrap } = await open(t)
  await bootstrap([NODE, OTHER])
  const remove = [...card.querySelectorAll('.net-node-row')[0].querySelectorAll('button')].find(
    (b) => b.textContent === 'Remove'
  )
  remove.click()
  await app.settle(10)
  let dialog = document.querySelector('dialog.set-modal')
  t.is(dialog.querySelector('.set-modal__title').textContent, 'Remove this node?')
  t.is(dialog.querySelector('.set-modal__value').textContent, NODE)
  t.ok(dialog.querySelector('.set-modal__foot').textContent.startsWith('Capy stops asking'))
  dialog.querySelector('.btn--danger').click()
  await app.settle(10)
  t.alike(sentOf(app, 'remove-bootstrap').pop(), { type: 'remove-bootstrap', node: NODE })
  await bootstrap([OTHER], 'public', true)
  t.is(toasts(), 'Node removed')
  t.is(card.querySelectorAll('.net-node-row').length, 1)

  modes[0].click()
  await app.settle(10)
  t.is(sentOf(app, 'set-bootstrap-mode').length, 0, 'the mode it has already')

  modes[1].click()
  await app.settle(10)
  dialog = document.querySelector('dialog.set-modal')
  t.is(dialog.querySelector('.set-modal__title').textContent, 'Use the private DHT only?')
  t.is(dialog.querySelector('.set-modal__warning-title').textContent, 'When every node is down')
  const cancel = [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')
  cancel.click()
  await app.settle(10)
  t.is(sentOf(app, 'set-bootstrap-mode').length, 0, 'Cancel keeps the mode')

  modes[1].click()
  await app.settle(10)
  dialog = document.querySelector('dialog.set-modal')
  dialog.querySelector('.btn--primary').click()
  await app.settle(10)
  t.alike(sentOf(app, 'set-bootstrap-mode').pop(), { type: 'set-bootstrap-mode', mode: 'private' })
  await bootstrap([OTHER], 'private', true)
  t.is(toasts(), 'Saved')
  t.is(modes[1].getAttribute('aria-checked'), 'true')

  modes[0].click()
  await app.settle(10)
  t.absent(document.querySelector('dialog.set-modal[open]'), 'back to public asks nothing')
  t.alike(sentOf(app, 'set-bootstrap-mode').pop(), { type: 'set-bootstrap-mode', mode: 'public' })
  t.alike(app.uncaught, [], 'nothing thrown')
})

test(
  'should offer the app’s restart while the saved network isn’t the running one',
  { skip: isBare },
  async (t) => {
    const { app, card, bootstrap } = await open(t)
    const asked = []
    window.bridge.relaunch = () => {
      asked.push(true)
      return Promise.resolve(true)
    }
    await bootstrap([NODE], 'public', false)
    const line = card.querySelector('.net-restart')
    t.ok(line.hidden, 'what runs is what is saved: no line')
    await bootstrap([NODE], 'public', true)
    t.absent(line.hidden)
    t.ok(line.textContent.includes('Restart Capy to use the new network.'))
    const restart = line.querySelector('button')
    t.is(restart.textContent, 'Restart now')
    restart.click()
    await app.settle(10)
    t.is(asked.length, 1, 'main’s relaunch')
    t.ok(restart.disabled)
    t.is(restart.textContent, 'Restarting…')

    window.bridge.relaunch = () => Promise.resolve(false)
    await bootstrap([], 'public', true)
    await bootstrap([NODE], 'public', true)
    t.alike(app.uncaught, [], 'nothing thrown')
  }
)
