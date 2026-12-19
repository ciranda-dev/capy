const test = require('brittle')
const { page, element, fake, watcher, row } = require('./helpers/privacy-page.js')

// renderer/js/privacy.js: the privacy screen's rules. The eye in the sidebar turns it
// on and off, and it stays on until it is turned off; Settings → Privacy can turn it on by
// itself when Capy goes to the background, when you are away or while you share your
// screen in a call. The pointer (or the focus) on one message, photo or room shows it until
// it leaves; what a screen reader would say aloud is hidden from it. Run here with a stand-in
// page: an <html>, a settings store, a status and a toast

test('privacy: the eye turns the screen on and off, and it stays on', (t) => {
  const p = page()
  t.is(p.api.on(), false, 'off to begin with')
  t.is(p.lit(), false, 'and the window says nothing about it')

  p.api.toggle()
  t.is(p.api.on(), true, 'the eye turns it on')
  t.is(p.store.privacyScreen, true, 'this device keeps the choice')
  t.is(p.lit(), true, 'the window blurs what is said')

  t.is(p.api.on(), true, 'it stays on')
  t.is(p.api.manual(), true, 'and the eye is the one that turned it on')

  p.api.toggle()
  t.is(p.api.on(), false, 'the eye again turns it off')
  t.is(p.lit(), false, 'and the window shows everything')
})

test('privacy: it is kept on this device, and the window only', (t) => {
  const p = page({ privacyScreen: true })
  t.is(p.api.on(), true, 'a window that opens with it on keeps it on')
  t.is(p.lit(), true)
  t.is(p.toasts.length, 0, 'and says nothing')
})

test('privacy: away turns it on by itself', (t) => {
  const p = page({ privacyAway: true })
  t.is(p.api.on(), false, 'not while you are here')
  p.sayStatus('away')
  t.is(p.api.on(), true, 'away: on')
  t.is(p.lit(), true)
  p.sayStatus('active')
  t.is(p.api.on(), false, 'back: off')
})

test('privacy: the background turns it on by itself', (t) => {
  const p = page({ privacyBackground: true })
  t.is(p.api.on(), false)
  p.background(true)
  t.is(p.api.on(), true, 'Capy in the background: on')
  p.background(false)
  t.is(p.api.on(), false, 'and back')
})

test('privacy: a window minimized in a call, whose page still says it is visible, is in the background', (t) => {
  const p = page({ privacyBackground: true })
  p.away(true) // main stops throttling the page in a call, so only main can tell
  t.is(p.api.on(), true, 'minimized or hidden away: on')
  t.is(p.lit(), true)
  p.away(false)
  t.is(p.api.on(), false, 'and back')
  t.is(p.lit(), false)
})

test('privacy: sharing your screen turns it on by itself', (t) => {
  const p = page({ privacyShare: true })
  t.is(p.api.on(), false)
  p.api.setSharing(true)
  t.is(p.api.on(), true, 'sharing: on')
  p.api.setSharing(false)
  t.is(p.api.on(), false, 'and not sharing: off')
})

test('privacy: a setting that holds it on says why', (t) => {
  const p = page({ privacyAway: true })
  p.sayStatus('away')
  t.is(p.api.on(), true)
  p.api.toggle()
  t.is(p.api.on(), true, 'the screen stays on: the setting holds it')
  t.is(p.store.privacyScreen, false, 'and the eye is off')
  t.is(p.toasts.length, 1, 'the window says why')
  t.ok(/away/.test(p.toasts[0]), 'it says it is away')
})

test('privacy: the pointer shows one thing, until it leaves it', (t) => {
  const p = page({ privacyScreen: true })
  const item = element().item
  const target = { closest: () => item }
  p.over(target)
  t.ok(item.named.has('is-revealed'), 'the pointer shows it')
  p.out(target)
  t.ok(!item.named.has('is-revealed'), 'and leaving takes it away')
  p.out(target, { other: true })
  t.ok(!item.named.has('is-revealed'), 'still inside it: nothing changes')

  p.key()
  p.focus(target)
  t.ok(item.named.has('is-revealed'), 'the keyboard focus shows it too')
  p.blur(target)
  t.ok(!item.named.has('is-revealed'), 'and the focus leaving takes it away')
})

test('privacy: with the screen off the pointer marks nothing', (t) => {
  const p = page()
  const item = element().item
  p.over({ closest: () => item })
  t.ok(!item.named.has('is-revealed'), 'nothing is hidden, nothing is marked')
})

test('privacy: a screen reader is told when it goes on and off', (t) => {
  const p = page()
  t.is(p.live.textContent, '', 'nothing before')
  p.api.toggle()
  t.is(p.live.textContent, 'Privacy screen on', 'on')
  p.api.toggle()
  t.is(p.live.textContent, 'Privacy screen off', 'off')
  p.sayStatus('away')
  t.is(p.live.textContent, 'Privacy screen off', 'a change that changes nothing says nothing')
})

test('privacy: a screen reader gets no name from a label or a tooltip, and they come back', (t) => {
  const p = page()
  const photo = fake('.files-cell', { 'aria-label': 'Open passport.png', title: 'passport.png' })
  const fine = fake('.nothing', { 'aria-label': 'Send' })
  p.elements.push(photo, fine)

  p.api.toggle()
  t.is(photo.getAttribute('aria-label'), 'Hidden', 'a picture says nothing of its name')
  t.is(photo.getAttribute('title'), null, 'and has no tooltip with it')
  t.is(fine.getAttribute('aria-label'), 'Send', 'what says nothing private is as it was')
  t.ok(
    p.calls.some(([what]) => what === 'hide'),
    'the words are handed to the decoys'
  )

  p.api.toggle()
  t.is(photo.getAttribute('aria-label'), 'Open passport.png', 'the screen off: the label is back')
  t.is(photo.getAttribute('title'), 'passport.png', 'and the tooltip')
  t.ok(
    p.calls.some(([what]) => what === 'show'),
    'and the words are put back'
  )
})

test('privacy: the pointer brings the real words back, and its leaving the decoys', (t) => {
  const p = page({ privacyScreen: true })
  const item = element().item
  const target = { closest: () => item }
  p.calls.length = 0
  p.over(target)
  t.ok(
    p.calls.some(([what, node]) => what === 'show' && node === item),
    'the words come back'
  )
  p.calls.length = 0
  p.out(target)
  t.ok(
    p.calls.some(([what, node]) => what === 'hide' && node === item),
    'and go again when the pointer does'
  )
})

test('privacy: a hidden element the page wrote into is rewritten once for the batch', (t) => {
  const { Observer, watchers } = watcher()
  const p = page({ privacyScreen: true }, Observer)
  const text = { nodeType: 3 }
  const other = { nodeType: 3 }
  const bubble = { hiddenWords: true, closest: () => null }
  p.calls.length = 0
  // the page wrote twice into the same bubble before the observer ran: one rewrite, not two,
  // or the second would take the first's decoy for the words
  watchers[0].fn([
    { type: 'childList', target: bubble, addedNodes: [text] },
    { type: 'childList', target: bubble, addedNodes: [other] }
  ])
  t.is(p.calls.filter(([what]) => what === 'rewrite').length, 1, 'once')
  t.is(p.calls.filter(([what]) => what === 'hide').length, 0, 'and nothing else is hidden')
})

test('privacy: the decoys it draws and the words it puts back are not the page writing', (t) => {
  const { Observer, watchers } = watcher()
  const p = page({ privacyScreen: true }, Observer)
  const mine = { nodeType: 1, ours: true }
  const hidden = { hiddenWords: true, closest: () => null }
  const revealed = { closest: (selector) => (selector === '.is-revealed' ? revealed : null) }
  const back = { nodeType: 1, querySelectorAll: () => [], matches: () => false }
  p.calls.length = 0
  watchers[0].fn([
    { type: 'childList', target: hidden, addedNodes: [mine] }, // our own decoy
    { type: 'childList', target: revealed, addedNodes: [back] } // the words, back for the pointer
  ])
  t.is(p.calls.length, 0, 'nothing is rewritten or hidden again')
  const fresh = { nodeType: 1, querySelectorAll: () => [], matches: () => false }
  watchers[0].fn([{ type: 'childList', target: { closest: () => null }, addedNodes: [fresh] }])
  t.alike(
    p.calls.map(([what]) => what),
    ['hide'],
    'but what the page draws new is hidden'
  )
})

// A page for js/decoy.js: elements with a text, a box that depends on the text (an emoji is

test('privacy: the pointer on a member, a call tile, a mention or your chip shows that one', (t) => {
  const p = page({ privacyScreen: true })
  for (const scope of [
    '.member',
    '.call__tile',
    '.call-ins__row',
    '.call-hands__row',
    '.mention-list__item',
    '.side__me',
    '.decision__by',
    '.ring__face',
    '.lobby__faces .avatar',
    '.who__person',
    '.trust-person__head',
    '.conn-card'
  ]) {
    const item = element().item
    const target = { closest: (selector) => (selector.split(', ').includes(scope) ? item : null) }
    p.calls.length = 0
    p.over(target)
    t.ok(item.named.has('is-revealed'), `the pointer on ${scope} shows it`)
    t.ok(
      p.calls.some(([what, node]) => what === 'show' && node === item),
      `and the name in ${scope} comes back`
    )
    p.out(target)
    t.absent(item.named.has('is-revealed'), `and leaving ${scope} hides it again`)
  }
})

test('privacy: an avatar that opens a photo, and a member, say no name while it is on', (t) => {
  const p = page()
  const face = fake(".avatar[data-zoom='button']", { 'aria-label': 'See Ana’s photo' })
  const row = fake('.member--opens', { 'aria-label': 'Ana Souza' })
  const pin = fake('.call__pin', { 'aria-label': 'Pin Ana', title: 'Pin' })
  p.elements.push(face, row, pin)
  p.api.toggle()
  t.is(face.getAttribute('aria-label'), 'Hidden', 'the avatar is a button that names nobody')
  t.is(row.getAttribute('aria-label'), 'Hidden', 'nor does the member’s row')
  t.is(pin.getAttribute('aria-label'), 'Hidden', 'nor the tile’s pin')
  t.is(pin.getAttribute('title'), null)
  p.api.toggle()
  t.is(face.getAttribute('aria-label'), 'See Ana’s photo', 'the screen off: the names are back')
  t.is(row.getAttribute('aria-label'), 'Ana Souza')
  t.is(pin.getAttribute('title'), 'Pin')
})

test('privacy: a picture open full size closes when the screen comes on, by itself too', (t) => {
  const p = page({ privacyBackground: true })
  p.viewer.open = true
  p.background(true)
  t.ok(p.lit(), 'Capy went to the background: the screen is on')
  t.absent(p.viewer.open, 'and the photo open full size is closed')
  t.is(p.viewer.refocus, false, 'with no focus handed back to what it came from, which it shows')
  p.background(false)
  p.viewer.open = true
  p.sayStatus('active')
  t.ok(p.viewer.open, 'with the screen off nothing closes it')
  p.api.toggle()
  t.absent(p.viewer.open, 'the eye closes it too')
})

// One rule for a person's card, your profile's header, the mention list's keyboard and your
// tile's mic-off icon (the menu bar's popover is in test/privacy-dom.js): a focus Capy moves by
// itself shows nothing
test('privacy: a focus Capy moves by itself shows nothing, one the person moved does', (t) => {
  const p = page({ privacyScreen: true })
  const now = Date.now
  let clock = 1_000_000
  Date.now = () => clock
  t.teardown(() => {
    Date.now = now
  })
  const item = element().item
  const target = { closest: () => item }
  p.calls.length = 0
  p.focus(target)
  t.absent(item.named.has('is-revealed'), 'a dialog that opens on a name shows nothing')
  t.absent(
    p.calls.some(([what]) => what === 'show'),
    'and no word comes back'
  )

  p.key()
  clock += 120
  p.focus(target)
  t.ok(item.named.has('is-revealed'), 'Tab, and the focus it moved: shown')
  p.blur(target)
  t.absent(item.named.has('is-revealed'), 'Shift+Tab off it: hidden again')

  clock += 1000
  p.focus(target)
  t.absent(item.named.has('is-revealed'), 'a second after the last key, a focus is Capy’s own')

  p.press()
  clock += 50
  p.focus(target)
  t.ok(item.named.has('is-revealed'), 'a click that moved the focus shows it')
  p.blur(target)

  // and a focus nobody moved hides nothing either: what the pointer shows stays
  const pointed = element().item
  p.over({ closest: () => pointed })
  clock += 1000
  p.focus(target)
  t.ok(pointed.named.has('is-revealed'), 'what the pointer shows stays')
  t.absent(item.named.has('is-revealed'))
})

test('privacy: what a click opens under a pointer that stayed still shows nothing', (t) => {
  const p = page({ privacyScreen: true })
  const item = element().item
  const target = { closest: () => item }
  p.press({ clientX: 40, clientY: 30 })
  p.over(target, { clientX: 40, clientY: 30 })
  t.absent(item.named.has('is-revealed'), 'a card that opened under the click shows nothing')
  p.slide(target, { clientX: 41, clientY: 30 })
  t.ok(item.named.has('is-revealed'), 'the pointer moving, on the same element, shows it')
  p.out(target)
  p.over(target, { clientX: 40, clientY: 30 })
  t.ok(item.named.has('is-revealed'), 'once it moved, the place it was pressed shows again')
})

test('privacy: the row the arrows are on is shown, one at a time, and the pointer wins', (t) => {
  const p = page({ privacyScreen: true })
  const [one, two, three] = [row(), row(), row()]
  p.calls.length = 0
  p.api.light(one)
  t.ok(one.named.has('is-revealed'), 'the list opens: its first row is shown')
  t.ok(
    p.calls.some(([what, node]) => what === 'show' && node === one),
    'with the real name'
  )

  p.api.light(two)
  t.ok(two.named.has('is-revealed'), 'ArrowDown: the second row')
  t.absent(one.named.has('is-revealed'), 'and the first hides')
  t.ok(
    p.calls.some(([what, node]) => what === 'hide' && node === one),
    'its decoy back'
  )

  p.over(three)
  t.ok(three.named.has('is-revealed'), 'the pointer on the third shows it')
  t.absent(two.named.has('is-revealed'), 'and the lit one hides')
  p.api.light(two)
  t.ok(two.named.has('is-revealed') && !three.named.has('is-revealed'), 'the next arrow: lit again')

  // The list closes (Escape, a pick): what it lit hides, and what the pointer shows elsewhere stays
  p.api.light(null)
  t.absent(two.named.has('is-revealed'), 'Escape hides what the list showed')
  p.api.light(one)
  const bubble = row()
  p.over(bubble)
  t.absent(one.named.has('is-revealed'))
  p.api.light(null)
  t.ok(bubble.named.has('is-revealed'), 'and leaves the message the pointer is on')

  const gone = row()
  gone.isConnected = false
  p.api.light(gone)
  t.absent(gone.named.has('is-revealed'), 'a row that left the page is shown to nobody')
  p.api.reveal(gone)
  t.absent(gone.named.has('is-revealed'), 'nor by the pointer')

  const off = page()
  const lit = row()
  off.api.light(lit)
  t.absent(lit.named.has('is-revealed'), 'with the screen off, nothing is marked')
})

test('privacy: a person’s card says Hidden, not their name, and their name again after', (t) => {
  const p = page()
  const card = fake('.trust-modal--person', {
    'aria-labelledby': 'trust-person-1-name',
    'aria-describedby': 'trust-person-1-meta'
  })
  const own = fake('.trust-modal--person', { 'aria-labelledby': 'heading', 'aria-label': 'Own' })
  const link = fake('.conn-card', { 'aria-label': 'Bruno Lima: Good' })
  p.elements.push(card, own, link)
  p.api.toggle()
  t.is(card.getAttribute('aria-label'), 'Hidden', 'the dialog says Hidden')
  t.is(card.getAttribute('aria-labelledby'), null, 'not their name, which is out of the page')
  t.is(card.getAttribute('data-privacy-labelledby'), 'trust-person-1-name', 'kept aside')
  t.is(
    card.getAttribute('aria-describedby'),
    'trust-person-1-meta',
    'its line says how they are, which names nobody'
  )
  t.is(own.getAttribute('aria-label'), 'Hidden')
  t.is(link.getAttribute('aria-label'), 'Hidden', 'a call’s Connection card says Hidden too')
  p.api.toggle()
  t.is(link.getAttribute('aria-label'), 'Bruno Lima: Good')
  t.is(card.getAttribute('aria-labelledby'), 'trust-person-1-name', 'the screen off: their name')
  t.is(card.getAttribute('aria-label'), null, 'and no Hidden left')
  t.is(card.getAttribute('data-privacy-labelledby'), null)
  t.is(own.getAttribute('aria-labelledby'), 'heading', 'one with a label of its own')
  t.is(own.getAttribute('aria-label'), 'Own', 'gets that label back')
})

test('privacy: the pointer on your profile’s hero shows it and the samples of you under it', (t) => {
  const p = page({ privacyScreen: true })
  const samples = element().item
  const hero = element().item
  hero.matches = (selector) => selector === '.profile-hero'
  hero.parentElement = {
    querySelector: (selector) => (selector === '.profile-samples' ? samples : null)
  }
  const target = { closest: () => hero }
  p.calls.length = 0
  p.over(target)
  t.ok(hero.named.has('is-revealed'), 'the hero: your face, name, status and pills')
  t.ok(samples.named.has('is-revealed'), 'and “How your rooms see you” with it')
  t.ok(
    p.calls.some(([what, node]) => what === 'show' && node === samples),
    'their words come back'
  )
  p.out(target)
  t.absent(hero.named.has('is-revealed') || samples.named.has('is-revealed'), 'and go together')
})
