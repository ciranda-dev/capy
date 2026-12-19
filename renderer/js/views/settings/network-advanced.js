import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { toast } from '../../ui/toast.js'
import { fitLabel } from '../../ui/fit.js'
import { el, append, panel, pill, button, row } from './ui.js'
import { confirmDialog } from './dialog.js'
import { attempt, numberOf, safely, textOf } from '../../safe.js'

const MAX_NODES = 16 // the worker's limit (addProblem says it)
const WAIT = 20000

export function advancedNetwork() {
  let saved = null
  const results = new Map()
  const rows = new Map()
  let adding = false

  const count = el('span', 'net-count')
  const input = el('input', 'input__control')
  input.id = 'net-node-input'
  input.type = 'text'
  input.placeholder = 'host:port'
  input.autocomplete = 'off'
  input.spellcheck = false
  const box = el('label', 'input input--mono')
  box.append(input)
  const label = el('label', 'input-label', t('Bootstrap node|setting'))
  label.htmlFor = input.id
  const add = button('', 'btn')
  add.append(icon('plus'), el('span', '', t('Add')))
  const hint = el('p', 'input-hint')
  hint.id = 'net-node-hint'
  hint.setAttribute('aria-live', 'polite')
  input.setAttribute('aria-describedby', hint.id)
  const field = append(el('div', 'set-field'), label, append(el('div', 'net-add'), box, add), hint)

  const list = el('div', 'set-rows net-nodes')
  const empty = el('p', 'set-hint', t('No nodes added. Capy uses the public network.'))

  const modes = el('div', 'net-modes')
  modes.setAttribute('role', 'radiogroup')
  modes.setAttribute('aria-label', t('Mode'))
  const publicMode = modeCard(
    t('Public DHT plus your nodes'),
    t('Capy uses your nodes and the public network. The default when nodes are listed.')
  )
  const privateMode = modeCard(
    t('Private DHT only'),
    t('Isolated. Capy asks only your nodes, so you reach only people on the same private network.')
  )
  modes.append(publicMode, privateMode)
  const noMode = el('p', 'set-hint', t('Add a node to choose a mode.'))

  const restartLabel = fitLabel([t('Restart now'), t('Restarting…')])
  const restartNow = button('', 'btn btn--sm btn--primary')
  restartNow.append(restartLabel.element)
  const restart = append(
    el('div', 'net-strip net-strip--info net-restart'),
    icon('info'),
    el('p', 'net-strip__text', t('Restart Capy to use the new network.')),
    restartNow
  )
  restart.setAttribute('role', 'status')

  const warning = el('div', 'net-strip')
  const warningText = el('p', 'net-strip__text')
  warningText.append(
    el('strong', '', t('A wrong node means Capy finds nobody')),
    t('If people stop appearing, remove the nodes you added here.')
  )
  warning.append(icon('alert'), warningText)

  const card = panel(
    {
      title: t('Advanced network'),
      description: t(
        'Add your own bootstrap nodes to join a private network. Most people never need this.'
      ),
      aside: count
    },
    field,
    list,
    empty,
    modes,
    noMode,
    restart,
    warning
  )
  card.classList.add('net-card', 'net-advanced')
  card.hidden = true

  add.addEventListener('click', safely(addNode))
  input.addEventListener(
    'keydown',
    safely((event) => {
      if (event.key !== 'Enter') return
      event.preventDefault()
      addNode()
    })
  )
  input.addEventListener(
    'input',
    safely(() => say(null))
  )
  publicMode.addEventListener(
    'click',
    safely(() => pickMode('public'))
  )
  privateMode.addEventListener(
    'click',
    safely(() => pickMode('private'))
  )
  restartNow.addEventListener('click', safely(relaunch))

  bus.on('bootstrap', (message) => {
    const next = cleanBootstrap(message)
    if (!next) return
    saved = next
    attempt(paint, null)
  })

  function paint() {
    card.hidden = !saved
    if (!saved) return
    const { nodes, mode } = saved
    count.textContent = nodes.length ? String(nodes.length) : ''
    for (const [node, parts] of rows) {
      if (nodes.includes(node)) continue
      parts.element.remove()
      rows.delete(node)
    }
    for (const gone of [...results.keys()]) if (!nodes.includes(gone)) results.delete(gone)
    list.replaceChildren(...nodes.map((node) => rowOf(node).element))
    for (const node of nodes) paintRow(node)
    list.hidden = nodes.length === 0
    empty.hidden = nodes.length > 0
    noMode.hidden = nodes.length > 0
    for (const [choice, id] of [
      [publicMode, 'public'],
      [privateMode, 'private']
    ]) {
      choice.setAttribute('aria-checked', String(nodes.length > 0 && mode === id))
      choice.setAttribute('aria-disabled', String(nodes.length === 0))
      choice.tabIndex = nodes.length === 0 ? -1 : 0
    }
    restart.hidden = !saved.restart
    add.classList.toggle('is-busy', adding)
    add.setAttribute('aria-busy', String(adding))
  }

  function rowOf(node) {
    if (rows.has(node)) return rows.get(node)
    const chip = pill('')
    const test = button(t('Test'), 'btn btn--sm')
    test.setAttribute('aria-label', t('Test {node}', { node }))
    const remove = button(t('Remove'), 'btn btn--sm btn--danger')
    remove.setAttribute('aria-label', t('Remove {node}', { node }))
    const element = row({
      icon: 'server',
      tone: 0,
      title: node,
      badges: [chip],
      actions: [test, remove]
    })
    element.classList.add('net-node-row')
    element.dataset.node = node
    element.querySelector('.set-item__name > span')?.classList.add('net-node')
    test.addEventListener(
      'click',
      safely(() => testNode(node))
    )
    remove.addEventListener(
      'click',
      safely(() => removeNode(node))
    )
    const parts = { element, chip, test }
    rows.set(node, parts)
    return parts
  }

  function paintRow(node) {
    const { chip, test } = rows.get(node)
    const reach = reachOf(results.get(node))
    chip.className = 'chip' + (reach.tone ? ' chip--' + reach.tone : '')
    chip.dataset.reach = reach.state
    chip.replaceChildren(...(reach.state === 'ok' ? [el('i', 'chip__dot')] : []), reach.text)
    const checking = reach.state === 'checking'
    test.classList.toggle('is-busy', checking)
    test.setAttribute('aria-busy', String(checking))
  }

  function say(problem) {
    hint.textContent = problem || t('A node is given as host:port, such as 203.0.113.10:49742.')
    hint.classList.toggle('is-invalid', Boolean(problem))
    hint.setAttribute('role', problem ? 'alert' : 'status')
    box.classList.toggle('is-invalid', Boolean(problem))
    input.setAttribute('aria-invalid', String(Boolean(problem)))
  }
  say(null)

  async function addNode() {
    if (adding || !saved) return
    const text = input.value.trim()
    if (!text) {
      say(addProblem('invalid-node'))
      return
    }
    if (text.split(/[\s,]+/).filter(Boolean)[0] === 'private' && saved.mode !== 'private') {
      adding = true
      const ok = await askPrivate()
      adding = false
      if (!ok) return
    }
    adding = true
    paint()
    const answer = await ask('add-bootstrap', { text }, 'bootstrap')
    adding = false
    if (answer.reply) {
      input.value = ''
      say(null)
      toast(t('Node added'))
    } else {
      say(addProblem(answer.error?.code))
    }
    attempt(paint, null)
  }

  async function testNode(node) {
    if (results.get(node) === 'checking') return
    const before = results.get(node)
    results.set(node, 'checking')
    paintRow(node)
    const answer = await ask(
      'test-bootstrap-node',
      { node },
      'bootstrap-node',
      (message) => message?.node === node
    )
    if (!rows.has(node)) return
    if (answer.reply) {
      results.set(node, {
        reachable: answer.reply.reachable === true,
        ms: numberOf(answer.reply.ms, null)
      })
    } else if (before) results.set(node, before)
    else results.delete(node)
    if (!answer.reply) toast(t('Something went wrong. Try again.'))
    attempt(() => paintRow(node), null)
  }

  async function removeNode(node) {
    const ok = await confirmDialog({
      title: t('Remove this node?'),
      value: node,
      foot: t(
        'Capy stops asking this node. With no node left, Capy uses the public network again.'
      ),
      confirmLabel: t('Remove node'),
      danger: true
    })
    if (!ok) return
    const answer = await ask('remove-bootstrap', { node }, 'bootstrap')
    toast(answer.reply ? t('Node removed') : t('Something went wrong. Try again.'))
  }

  async function pickMode(mode) {
    if (!saved || saved.nodes.length === 0 || saved.mode === mode) return
    if (mode === 'private' && !(await askPrivate())) return
    const answer = await ask('set-bootstrap-mode', { mode }, 'bootstrap')
    toast(answer.reply ? t('Saved') : t('Something went wrong. Try again.'))
  }

  function askPrivate() {
    return confirmDialog({
      title: t('Use the private DHT only?'),
      body: t(
        'Capy stops using the public network to find people. It asks only the nodes you added, so you reach only people on the same private network.'
      ),
      warning: {
        title: t('When every node is down'),
        text: t('Capy finds nobody new until one answers. Connections that are already open stay.')
      },
      confirmLabel: t('Use private DHT only')
    })
  }

  async function relaunch() {
    restartNow.disabled = true
    restartLabel.show(t('Restarting…'))
    const ok = await Promise.resolve(window.bridge?.relaunch?.()).catch(() => false)
    if (ok) return
    restartNow.disabled = false
    restartLabel.show(t('Restart now'))
  }

  return {
    element: card,
    show() {
      bus.send('get-bootstrap')
    },
    hide() {
      if (!hint.classList.contains('is-invalid')) return
      input.value = ''
      say(null)
    }
  }
}

function modeCard(name, line) {
  const card = button('', 'net-mode')
  card.setAttribute('role', 'radio')
  card.setAttribute('aria-checked', 'false')
  const text = el('span', 'net-mode__text')
  text.append(el('span', 'net-mode__name', name), el('span', 'net-mode__line', line))
  card.append(el('span', 'net-mode__dot'), text)
  return card
}

function ask(type, payload, replyType, match = () => true) {
  return new Promise((resolve) => {
    const done = (answer) => {
      clearTimeout(timer)
      offReply()
      offError()
      resolve(answer)
    }
    const offReply = bus.on(replyType, (message) => {
      if (match(message)) done({ reply: message })
    })
    const offError = bus.on('error', (message) => {
      if (message?.request === type) done({ error: message })
    })
    const timer = setTimeout(
      safely(() => done({})),
      WAIT
    )
    bus.send(type, payload)
  })
}

export function cleanBootstrap(message) {
  if (!message || typeof message !== 'object') return null
  const nodes = (Array.isArray(message.nodes) ? message.nodes : [])
    .map((node) => textOf(node, 300))
    .filter(Boolean)
    .slice(0, MAX_NODES)
  return {
    nodes: [...new Set(nodes)],
    mode: nodes.length > 0 && message.mode === 'private' ? 'private' : 'public',
    restart: message.restart === true
  }
}

export function reachOf(result) {
  if (result === 'checking') return { state: 'checking', text: t('Checking'), tone: 'accent' }
  if (!result) return { state: 'none', text: t('Not tested|node'), tone: '' }
  if (!result.reachable) return { state: 'down', text: t('Unreachable'), tone: 'danger' }
  const ms = numberOf(result.ms, null)
  return {
    state: 'ok',
    text: ms === null ? t('Reachable') : t('Reachable · {ms} ms', { ms: Math.round(ms) }),
    tone: 'ok'
  }
}

export function addProblem(code) {
  if (code === 'invalid-node') {
    return t('That isn’t an address. Use host:port, such as 203.0.113.10:49742.')
  }
  if (code === 'too-many-nodes') {
    return t('Capy takes up to 16 nodes. Remove one to add another.')
  }
  return t('Something went wrong. Try again.')
}
