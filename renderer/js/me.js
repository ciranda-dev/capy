// Who is using this device: the worker's { type: 'identity' } messages, kept for every view. me is null until the
// worker says; then { key, tag, name, look, status } once there is an identity, or false when this device has none
// (onboarding). me.photo is a data URL or null. While this device waits for another one of yours to let it in, me is
// false and the state is 'pairing'. me.wordsSealed says whether the 24 words here are sealed by this computer's
// keychain, and wordsLocked() whether nobody is signed in because they are sealed and the keychain didn't open them
// (onboarding offers Recovery).
import * as bus from './bus.js'
import { setPhoto } from './ui/avatar.js'

let me = null
let state = null // 'none', 'pairing' or 'ready', as the worker last said
let locked = false // the worker's wordsLocked, with nobody signed in
const listeners = new Set()

bus.on('identity', (message) => {
  state = message.state
  me = message.state === 'ready' ? message.me : false
  locked = !me && message.wordsLocked === true
  if (me) setPhoto(me.key, me.photo) // your own photo, on every avatar of yours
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

// The 4 characters after # come from the identity key, so two people can both be "ana"
export function tagOf(key) {
  return typeof key === 'string' ? key.slice(0, 4) : ''
}

export function displayName(person) {
  return person.name ? person.name + '#' + (person.tag || tagOf(person.key)) : tagOf(person.key)
}
