import * as bus from './bus.js'
import { setPhoto } from './ui/avatar.js'

let me = null
let state = null
let locked = false
const listeners = new Set()

bus.on('identity', (message) => {
  state = message.state
  me = message.state === 'ready' ? message.me : false
  locked = !me && message.wordsLocked === true
  if (me) setPhoto(me.key, me.photo)
  for (const fn of listeners) fn(me)
})

export function getMe() {
  return me
}

export function getState() {
  return state
}

export function wordsLocked() {
  return locked
}

export function onMe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function tagOf(key) {
  return typeof key === 'string' ? key.slice(0, 4) : ''
}

export function displayName(person) {
  return person.name ? person.name + '#' + (person.tag || tagOf(person.key)) : tagOf(person.key)
}
