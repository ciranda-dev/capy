import * as bus from './bus.js'
import { onMe } from './me.js'
import { listOf, safely } from './safe.js'

const READ_AFTER = 500 // a burst of changes in several rooms reads the ledger once
const EMPTY = { owe: [], owed: [] }

let ledger = EMPTY
let reading = null
let identity = null
const listeners = new Set()

function show(next) {
  ledger = next
  for (const fn of listeners) safely(fn)()
}

function read() {
  clearTimeout(reading)
  reading = setTimeout(() => bus.send('get-commitments'), READ_AFTER)
}

bus.on(
  'commitments',
  safely(({ owe, owed }) => show({ owe: listOf(owe), owed: listOf(owed) }))
)
for (const type of ['tasks', 'members', 'room-left', 'rooms']) bus.on(type, read)
onMe((me) => {
  const key = me ? me.key : null
  if (key === identity) return
  identity = key
  show(EMPTY)
  if (me) read()
})

export function commitments() {
  return ledger
}

export function onChange(fn) {
  listeners.add(fn)
}

export function between(keys) {
  const people = new Set(keys)
  return {
    owe: ledger.owe.filter((one) => people.has(one.with)),
    owed: ledger.owed.filter((one) => people.has(one.with))
  }
}
