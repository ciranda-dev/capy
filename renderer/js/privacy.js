// The privacy screen: what is said on screen, blurred, for the people passing behind you. An eye
// button in the sidebar turns it on and off, and this device keeps that choice: it stays on
// until you turn it off. Settings → Privacy can turn it on by itself when Capy goes to the
// background, when you are Away or while you share your screen in a call. The pointer (or the
// keyboard's focus) on a message, a photo, a room shows that one until it leaves; a focus Capy
// moves by itself shows nothing. The blur is CSS (privacy.css, so no box changes size); what the
// blur doesn't cover is here: what a screen reader would say aloud is hidden from it, and a
// hidden thing's label and tooltip carry no name. Only this window changes: nothing is sent and
// nobody else sees a difference.
import * as settings from './settings.js'
import * as status from './status.js'
import * as decoy from './decoy.js'
import * as sight from './sight.js'
import { t } from './i18n.js'
import { toast } from './ui/toast.js'
import { closeViewer } from './ui/viewer.js'

const ROOT = document.documentElement

// What the pointer shows until it leaves: a message, one photo or video of it, a room, a line
// of the call's messages, of its transcript, or a caption; a task, a meeting, a minute of the
// notes; a search result; whoever is named with their face: a member, a call's tile, a row of
// its insights or raised hands, a mention to pick, your own chip, a decision's author, who
// reacted, the ring's caller and the lobby's faces (a task's owner and a call message's author
// come with their task and their message); and the head of a person's card and the hero of
// Settings → Profile, each as one thing, and a call's Connection card
const ITEM = [
  '.bubble',
  '.files-cell',
  '.group__name',
  '.group > .avatar',
  '.call-msg',
  '.call-card',
  '.recap-card__box',
  '.last-time',
  '.agenda-left',
  '.call-live__line',
  '.call-caption',
  '.room-row',
  '.rail-room',
  '.chat-header__avatar',
  '.chat-header__title',
  '.pinned',
  '.reply-bar',
  '.ask-hit',
  '.ask-source',
  '.ask-answer',
  '.task',
  '.meeting-chip',
  '.meeting-card__box',
  '.upcoming-hero',
  '.upcoming-row',
  '.sched-detail',
  '.reminder__text',
  '.notes__title',
  '.notes-minutes__summary',
  '.notes-topic',
  '.notes-agenda__item',
  '.notes-item',
  '.notes-action',
  '.notes-turn',
  '.member',
  '.call__tile',
  '.call-ins__row',
  '.call-hands__row',
  '.mention-list__item',
  '.side__me',
  '.decision__by',
  '.ring__face',
  '.ring__text',
  '.lobby__faces .avatar',
  '.lobby__who',
  '.who__person',
  '.notes-person__head',
  '.trust-person__head',
  '.profile-hero',
  '.conn-card'
].join(', ')

// What names itself (a photo's file name, a sticker's word, a quote, a meeting, a person: an
// avatar that opens their photo, a member's row, a tile's pin, a raised hand's Lower, a person's
// card labelled by their name, and a Connection card, "Ana: Good"): a plain 'Hidden' instead,
// and no tooltip
const LABELLED = [
  '.files-cell',
  '.bubble--sticker',
  '.bubble__sticker',
  '.call-msg__sticker',
  '.quote',
  '.pinned__show',
  '.meeting-chip__open',
  '.upcoming-row__open',
  '.sched-detail',
  ".avatar[data-zoom='button']",
  '.member--opens',
  '.call__pin',
  '.call-hands__lower',
  '.trust-modal--person',
  '.conn-card'
].join(', ')

let watching = null

const peeking = new Set() // what the pointer or the focus has shown, until it leaves it
// A focus shows something only when the person moved it, with a key or the pointer this long
// before; one Capy moves by itself (a dialog that opens on a name) shows nothing
const MOVED_MS = 300
let moved = -Infinity // when the person last pressed a key or the pointer
let pressedAt = null // where the pointer was pressed, while it was the last thing the person did
let lit = null // what the keyboard shows without the focus on it (light)
let sharing = false // you share your screen in a call
const listeners = new Set()

// Is the screen on: because you turned it on, or because a setting says so
export function on() {
  return settings.get('privacyScreen') === true || reason() !== null
}

// Your own switch: on until you turn it off
export function manual() {
  return settings.get('privacyScreen') === true
}

// What turns it on by itself, or null
export function reason() {
  if (settings.get('privacyAway') === true && status.current().now === 'away') return 'away'
  // the page, or its window as main says (during a call the page always says it is visible,
  // since main stops Chromium throttling it; sight.js)
  if (settings.get('privacyBackground') === true && sight.hidden()) return 'background'
  if (settings.get('privacyShare') === true && sharing) return 'share'
  return null
}

// The eye button: it turns the screen on and off. A setting that holds it on says so, so the
// button isn't mute
export function toggle() {
  const next = !on()
  settings.set('privacyScreen', next)
  const why = reason()
  if (!next && why) toast(reasonText(why))
}

// What it says when a setting holds the screen on
function reasonText(why) {
  if (why === 'away') return t('The privacy screen stays on while you’re away.')
  if (why === 'background') {
    return t('The privacy screen stays on while Capy is in the background.')
  }
  return t('The privacy screen stays on while you share your screen.')
}

// You share your screen in a call: the rule that hides what is said watches this
export function setSharing(next) {
  const value = !!next
  if (sharing === value) return
  sharing = value
  changed()
}

// Called when the screen goes on or off
export function onChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// Shows one thing until the pointer leaves it: its words come back in place of the decoys
// (a message brings its sender's name and avatar with it). Nothing that left the page
export function reveal(element) {
  const item = element?.closest?.(ITEM)
  if (!item || item.isConnected === false) return
  peeking.add(item)
  for (const root of scopeOf(item)) {
    root.classList.add('is-revealed')
    decoy.show(root)
  }
}

// What the keyboard picks without moving the focus (the mention list's row the arrows are on):
// that one is shown, as the pointer's would be, and whatever else was shown hides. null (the
// list closed) hides what it showed, and leaves what the pointer is on
export function light(element) {
  if (!element) {
    if (lit && peeking.has(lit)) hideAgain(lit)
    lit = null
    return
  }
  for (const item of [...peeking]) {
    if (!item.contains(element)) hideAgain(item)
  }
  lit = null
  if (!on()) return
  reveal(element)
  lit = element.closest?.(ITEM) || null
}

// Hides what was shown, when the pointer leaves it
function hideAgain(item) {
  peeking.delete(item)
  const roots = scopeOf(item)
  for (const root of roots) root.classList.remove('is-revealed')
  if (!on()) return
  for (const root of roots) decoy.hide(root)
}

// What a message shows with it: whoever wrote it; your profile's hero, the samples of you under it
function scopeOf(item) {
  if (item.matches('.profile-hero')) {
    const samples = item.parentElement?.querySelector('.profile-samples')
    return samples ? [item, samples] : [item]
  }
  const group = item.matches('.bubble') ? item.closest('.group') : null
  if (!group) return [item]
  return [
    item,
    ...group.querySelectorAll(':scope > .avatar, :scope > .group__stack > .group__name')
  ]
}

function changed() {
  const was = ROOT.classList.contains('privacy-on')
  apply()
  announce(was)
  for (const fn of listeners) fn(on())
}

// The screen going on or off is said to a screen reader: the button's pressed state is
// heard only where the focus is, and a rule can turn it on from anywhere
function announce(was) {
  const now = on()
  const live = document.getElementById?.('privacy-live')
  if (!live || now === was) return
  live.textContent = now ? t('Privacy screen on') : t('Privacy screen off')
}

// A screen reader gets no name from a label or a tooltip while the screen is on: 'Hidden' and
// nothing. One labelled by its own words (a person's card, by their name: out of the page now)
// keeps the ids aside and says 'Hidden' too
function conceal(element) {
  if (!element.matches?.(LABELLED)) return
  const label = element.getAttribute('aria-label')
  if (label !== null && label !== t('Hidden')) {
    element.setAttribute('data-privacy-label', label)
    element.setAttribute('aria-label', t('Hidden'))
  }
  const labelledBy = element.getAttribute('aria-labelledby')
  if (labelledBy !== null) {
    element.setAttribute('data-privacy-labelledby', labelledBy)
    element.removeAttribute('aria-labelledby')
    if (label === null) element.setAttribute('aria-label', t('Hidden'))
  }
  const title = element.getAttribute('title')
  if (title !== null) {
    element.setAttribute('data-privacy-title', title)
    element.removeAttribute('title')
  }
}

// Hides what is in a node, as it comes: the words are decoys and the labels say nothing
function hideTree(node) {
  if (node.nodeType !== 1) return
  decoy.hide(node)
  conceal(node)
  for (const element of node.querySelectorAll(LABELLED)) conceal(element)
}

// And gives it all back
function uncover() {
  decoy.show(document.body)
  for (const element of document.querySelectorAll('[data-privacy-labelledby]')) {
    element.setAttribute('aria-labelledby', element.getAttribute('data-privacy-labelledby'))
    element.removeAttribute('data-privacy-labelledby')
    // the 'Hidden' it said in their place, unless it had a label of its own (put back below)
    if (!element.hasAttribute('data-privacy-label')) element.removeAttribute('aria-label')
  }
  for (const element of document.querySelectorAll('[data-privacy-label]')) {
    element.setAttribute('aria-label', element.getAttribute('data-privacy-label'))
    element.removeAttribute('data-privacy-label')
  }
  for (const element of document.querySelectorAll('[data-privacy-title]')) {
    element.setAttribute('title', element.getAttribute('data-privacy-title'))
    element.removeAttribute('data-privacy-title')
  }
}

// What is drawn or changed while the screen is on is hidden as it arrives, before it paints
function watch(next) {
  if (typeof MutationObserver === 'undefined') return
  if (!next) {
    watching?.disconnect()
    watching = null
    return
  }
  if (watching) return
  watching = new MutationObserver((records) => {
    const written = new Set() // hidden elements the page wrote into, each once for the batch
    for (const record of records) {
      if (record.type === 'attributes') {
        conceal(record.target)
        continue
      }
      // the real words put back for the pointer are not the page's new words
      if (record.target.closest?.('.is-revealed')) continue
      for (const node of record.addedNodes) {
        if (decoy.ours(node)) continue
        // the page wrote into a hidden element: what it wrote is what is hidden now
        if (decoy.hidden(record.target)) written.add(record.target)
        // words written straight into an element (its textContent): that element may hold
        // words to hide now (your status, where "No status yet" stood)
        else hideTree(node.nodeType === 3 ? record.target : node)
      }
    }
    for (const element of written) decoy.rewrite(element)
  })
  watching.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-label', 'title']
  })
}

// The window's own look: the class the stylesheet hangs the blur on, what a screen reader
// is told, the videos that were playing (the ones in the messages: a call's cameras
// keep going) and a picture open full size, which closes: none opens while it is on
function apply() {
  const next = on()
  ROOT.classList.toggle('privacy-on', next)
  watch(next)
  if (!next) {
    peeking.clear()
    for (const element of document.querySelectorAll('.is-revealed')) {
      element.classList.remove('is-revealed')
    }
    uncover()
    return
  }
  closeViewer({ refocus: false })
  if (document.body) hideTree(document.body)
  for (const video of document.querySelectorAll('video.clip__video, video.files-cell__video')) {
    if (!video.paused) video.pause()
  }
}

// The pointer on one shows it until it leaves it; so does the keyboard's focus
function enter(event, show = true) {
  if (!on()) return
  // The pointer is somewhere else now. Its leaving the last one is not always heard: the words
  // under it were swapped for the real ones, and an event for what was swapped goes nowhere
  for (const item of peeking) {
    if (!item.contains(event.target)) hideAgain(item)
  }
  if (show) reveal(event.target)
}

// What a click opens under a pointer that hasn't moved since (a person's card) shows nothing, as
// a focus Capy moves by itself doesn't: the person pointed at what was there before
function over(event) {
  enter(event, !stillSincePress(event))
}

// The pointer moving after it was pressed shows what is under it now, the same element too
function slide(event) {
  if (!pressedAt || stillSincePress(event)) return
  pressedAt = null
  enter(event)
}

function stillSincePress(event) {
  return !!pressedAt && event.clientX === pressedAt[0] && event.clientY === pressedAt[1]
}

// The focus shows what it lands on only when the person moved it (a key, the pointer);
// one Capy put there by itself (a dialog opening on a name, a list drawn again) shows nothing,
// and hides nothing either
function focused(event) {
  if (Date.now() - moved > MOVED_MS) return
  enter(event)
}

// The pointer left the window: nothing is shown
function leaveAll() {
  for (const item of [...peeking]) hideAgain(item)
}

function leave(event) {
  const item = event.target?.closest?.(ITEM)
  if (!item) return
  if (item.contains(event.relatedTarget)) return // still inside it
  hideAgain(item)
}

// The person moved: a key (Tab, an arrow) or the pointer pressed, heard before anything
// on the page can stop it
function move(event) {
  moved = Date.now()
  pressedAt = event.type === 'pointerdown' ? [event.clientX, event.clientY] : null
}

document.addEventListener('keydown', move, true)
document.addEventListener('pointerdown', move, true)
document.addEventListener('pointerover', over)
document.addEventListener('pointermove', slide)
document.addEventListener('pointerout', leave)
document.addEventListener('focusin', focused)
document.addEventListener('focusout', leave)
document.documentElement.addEventListener('mouseleave', leaveAll)

// Your own switch, and the three that turn it on by themselves
settings.onChange('*', (key) => {
  if (key.startsWith('privacy')) changed()
})

// You went away, or came back
status.onChange(() => changed())

// Capy went to the background, or came back
document.addEventListener('visibilitychange', () => changed())
sight.onChange(() => changed())

apply()
