const pair = require('../../lib/pair')
const flows = require('../../lib/flows')
const calls = require('../../lib/calls')
const { MEMBERS, HIS_ROW, CARD, STATUS } = require('./consts')
const { cardOf, profileOf, tilesOf } = require('./page')
const { hover, press, backInRoom } = require('./steps')

// With the screen on: bruno's card, Settings → Profile, the mention list by keyboard and a live call
async function leftovers(h, NAME) {
  const BRUNO = `Bruno ${h.tag}`
  const call = calls(h)

  // 1 · bruno's card, opened from the member list with a real click
  await h.click('Members', { within: MEMBERS })
  await h.expect((sel) => !!document.querySelector(sel), "bruno's row in the member list", {
    args: [HIS_ROW]
  })
  await pair.mouse(h, HIS_ROW + ' .member__text', { what: "bruno's row to click" })
  await h.expect((sel) => !!document.querySelector(sel), 'his card opens', { args: [CARD] })
  await h.sleep(400)
  const card = await h.js(cardOf, CARD, BRUNO)
  h.check(
    card.who.hidden && card.who.blurred && !card.who.named,
    `his name on the card is a blurred decoy ("${card.who.text}")`
  )
  h.check(card.letter, 'his face’s letter is a decoy too')
  h.check(
    card.label === 'Hidden' && card.labelledby === null,
    `the card says Hidden to a screen reader, not his name (${card.label}, ${card.labelledby})`
  )
  h.check(card.focus === 'Close', `the card opens with the focus on Close (${card.focus})`)
  h.check(!card.leak, 'his name is nowhere in the card')
  h.check(card.presence, `Capy’s word for the link stays readable (${card.presenceText})`)
  await h.shot('privacy-card')

  await hover(h, CARD + ' .trust-person__name')
  await h.expect(
    (sel, name) => document.querySelector(sel + ' .trust-person__who')?.textContent === name,
    'the pointer on the head shows his name',
    { args: [CARD, BRUNO] }
  )
  await h.shot('privacy-card-hover')
  await hover(h, CARD + ' .trust-person__foot')
  await h.expect(
    (sel) =>
      document.querySelector(sel + ' .trust-person__who')?.hasAttribute('data-privacy-words'),
    'the pointer leaving hides it again',
    { args: [CARD] }
  )

  // the keyboard: a focus Capy puts on his face shows nothing; Shift+Tab onto it does
  await h.js((sel) => document.querySelector(sel + ' .trust-person__head .avatar')?.focus(), CARD)
  await h.sleep(600)
  h.check(
    await h.js(
      (sel) =>
        document.activeElement?.matches('.trust-person__head .avatar') &&
        document.querySelector(sel + ' .trust-person__who').hasAttribute('data-privacy-words'),
      CARD
    ),
    'a focus Capy moves onto his face by itself shows nothing'
  )
  await h.js((sel) => document.querySelector(sel + ' .trust-person__rows button')?.focus(), CARD)
  await press(h, 'Tab', ['shift'])
  await h.expect(
    (sel, name) =>
      document.activeElement?.matches('.trust-person__head .avatar') &&
      document.querySelector(sel + ' .trust-person__who')?.textContent === name,
    'Shift+Tab onto his face shows the head',
    { args: [CARD, BRUNO] }
  )
  await press(h, 'Tab')
  await h.expect(
    (sel) =>
      document.querySelector(sel + ' .trust-person__who')?.hasAttribute('data-privacy-words'),
    'Tab off it hides it again',
    { args: [CARD] }
  )
  await h.click('Close', { within: CARD })
  await h.until(
    () => !document.querySelector('dialog.trust-modal--person[open]'),
    'the card closes'
  )
  await hover(h, '#pane-chat .composer__field')
  await h.click('Members', { within: MEMBERS })
  await h.until(
    () => !document.querySelector('aside.members:not(.tasks):not(.ask):not([hidden])'),
    'the member list to close'
  )

  // 2 · Settings → Profile, the pointer away from the header
  await flows.openSettings(h, 'Profile')
  await hover(h, '.set-nav')
  await h.sleep(500)
  const profile = await h.js(profileOf, NAME)
  h.check(
    profile.name.hidden && profile.name.blurred && !profile.name.named,
    `her name in the header is a blurred decoy ("${profile.name.text}")`
  )
  h.check(profile.tag && profile.key, 'her #tag and her key there are decoys too')
  h.check(profile.letter, 'and her face’s letter, under its glow')
  h.check(profile.photo === 'hidden', 'her photo in the header is not drawn')
  h.check(
    profile.lede === 'No status yet' && !profile.ledeHidden,
    `"No status yet" stays: Capy’s words (${profile.lede})`
  )
  h.check(profile.field === 'rgba(0, 0, 0, 0)', `the Nickname field blurs (${profile.field})`)
  h.check(
    profile.beside.every((color) => color === 'rgba(0, 0, 0, 0)'),
    `and its #tag and the line naming her (${profile.beside.join(', ')})`
  )
  h.check(profile.chipTag, 'her chip’s #tag is a decoy with her name')
  h.check(profile.looks === 'hidden', `her photo in the five looks is not drawn (${profile.looks})`)
  h.check(
    profile.samples.hidden && !profile.samples.named,
    'the samples of how her rooms see her are hidden'
  )
  h.check(!profile.leak, 'her name is nowhere in the header or the samples')
  await h.shot('privacy-profile')

  // a status typed there is hers: the header hides it as it comes, and Capy's words come back
  await h.type('#profile-status', STATUS)
  await h.expect(
    (status) => {
      const lede = document.querySelector('.profile-hero .set-hero__lede')
      return (
        !!lede &&
        lede.hasAttribute('data-privacy-words') &&
        !document.querySelector('.profile-hero').textContent.includes(status)
      )
    },
    'a status she types is a decoy in the header',
    { args: [STATUS] }
  )
  h.check(
    await h.js(
      () =>
        window.getComputedStyle(document.getElementById('profile-status')).color !==
        'rgba(0, 0, 0, 0)'
    ),
    'the field she types in shows'
  )
  await h.click('Discard')
  await h.expect(() => {
    const lede = document.querySelector('.profile-hero .set-hero__lede')
    return lede?.textContent === 'No status yet' && !lede.hasAttribute('data-privacy-words')
  }, 'discarded: "No status yet" again, readable')
  await h.js(() => document.activeElement?.blur())

  await hover(h, '.profile-hero .set-hero__title')
  await h.expect(
    (name) => {
      const hero = document.querySelector('.profile-hero')
      const sample = document.querySelector('.profile-samples .member__name')
      const img = hero?.querySelector('.avatar--photo > .avatar__photo')
      return (
        hero.querySelector('.profile-hero__name')?.textContent === name &&
        !!sample &&
        sample.textContent.includes(name) &&
        !!img &&
        window.getComputedStyle(img).visibility === 'visible'
      )
    },
    'the pointer on the header shows it, her photo and the samples under it',
    { args: [NAME] }
  )
  await h.shot('privacy-profile-hover')
  await hover(h, '.set-nav')
  await h.expect(
    () => document.querySelector('.profile-hero__name')?.hasAttribute('data-privacy-words'),
    'the pointer leaving hides it again'
  )
  await flows.backToRooms(h)
  await backInRoom(h)

  // 3 · the mention list, by the keyboard: the composer keeps the focus
  const INPUT = '#pane-chat form.composer textarea.composer__input'
  await h.focus()
  await h.js((sel) => document.querySelector(sel).focus(), INPUT)
  await h.type(INPUT, '@')
  await h.expect(
    (name) => {
      const row = document.querySelector('#pane-chat .mention-list:not([hidden]) .is-active')
      return (
        !!row &&
        row.classList.contains('is-revealed') &&
        row.querySelector('.mention-list__name').textContent === name
      )
    },
    'the list opens with its lit row shown: his real name',
    { args: [BRUNO] }
  )
  await press(h, 'Down')
  const lit = await h.js((name) => {
    const rows = [...document.querySelectorAll('#pane-chat .mention-list__item')]
    return {
      shown: rows.filter((row) => row.classList.contains('is-revealed')).length,
      name: document.querySelector('#pane-chat .mention-list .is-active .mention-list__name')
        ?.textContent,
      focus: document.activeElement?.matches('textarea.composer__input'),
      blurred: rows.some((row) =>
        /blur\((?!0px)/.test(
          window.getComputedStyle(row.querySelector('.mention-list__name')).filter
        )
      ),
      named: name
    }
  }, BRUNO)
  h.check(
    lit.shown === 1 && lit.name === BRUNO && lit.focus && !lit.blurred,
    `ArrowDown: the lit row stays shown, one row, the focus in the composer (${JSON.stringify(lit)})`
  )
  await h.shot('privacy-mention')
  await press(h, 'Escape')
  await h.expect(
    () =>
      document.querySelector('#pane-chat .mention-list')?.hidden &&
      !document.querySelector('#pane-chat .mention-list .is-revealed'),
    'Escape closes the list and leaves nothing shown'
  )
  await h.type(INPUT, '')

  // 4 · a live call, bruno talking: she starts it, he joins, she mutes her mic
  await call.start()
  h.signal('call-on')
  await h.untilFile('b-in-call', 180000)
  await call.untilTiles(2, 'bruno on her stage')
  await h.clickSelector('#pane .call__mic')
  await h.expect(
    () => document.querySelector('#pane .call__mic')?.getAttribute('aria-label') === 'Unmute',
    'she mutes her mic'
  )
  await hover(h, '#pane .call__controls')
  await h.sleep(500)
  const tiles = await h.js(tilesOf, NAME, BRUNO)
  h.check(
    tiles.mine.hidden && tiles.mine.blurred && !tiles.mine.named,
    `her name on her tile is a blurred decoy ("${tiles.mine.text}")`
  )
  h.check(
    tiles.mine.icon.there && tiles.mine.icon.sharp && tiles.mine.icon.red,
    `her mic-off icon stays, sharp and red (${JSON.stringify(tiles.mine.icon)})`
  )
  h.check(
    tiles.mine.icon.width === 18 &&
      tiles.mine.icon.height === 18 &&
      tiles.mine.icon.label === 'Muted',
    'at its 18 px, saying Muted'
  )
  h.check(tiles.mine.photo === 'hidden' && tiles.mine.glow, 'her photo is a glow on her tile')
  h.check(
    tiles.his.hidden && tiles.his.blurred && !tiles.his.named,
    `his name on his tile is a blurred decoy ("${tiles.his.text}")`
  )
  h.check(!tiles.leak, 'no name is on the stage')
  await h.expect(
    () => {
      const tile = document.querySelector('#pane .call__tile[data-tile^="person:"]:not(.is-me)')
      if (!tile?.classList.contains('is-speaking')) return false
      const probe = document.createElement('span')
      probe.style.color = 'var(--success)'
      document.body.append(probe)
      const green = window.getComputedStyle(probe).color
      probe.remove()
      const shadow = window.getComputedStyle(tile.querySelector('.avatar')).boxShadow
      const ring = [...shadow.matchAll(/0px 0px 0px ([\d.]+)px/g)].some(([, px]) => Number(px) > 0)
      return (
        window.getComputedStyle(tile).borderTopColor === green &&
        ring &&
        tile.querySelector('.call__name-text').hasAttribute('data-privacy-words')
      )
    },
    'he talks: his green border and his level ring, his name still hidden',
    60000
  )
  await h.shot('privacy-call')
  await hover(h, '#pane .call__tile[data-tile^="person:"]:not(.is-me) .call__name')
  await h.expect(
    (name) =>
      document.querySelector('#pane .call__tile[data-tile^="person:"]:not(.is-me) .call__name-text')
        ?.textContent === name,
    'the pointer on his tile shows his name',
    { args: [BRUNO] }
  )
  await h.shot('privacy-call-hover')
  await hover(h, '#pane .call__controls')
  await h.expect(
    () =>
      document
        .querySelector('#pane .call__tile[data-tile^="person:"]:not(.is-me) .call__name-text')
        ?.hasAttribute('data-privacy-words'),
    'the pointer leaving hides it again'
  )

  // the Insights rows and the raised hands, as the tiles
  await call.tab('insights')
  await h.expect(
    () => {
      const names = [...document.querySelectorAll('#pane .call-ins__row .call-ins__name')]
      return names.length > 0 && names.every((el) => el.hasAttribute('data-privacy-words'))
    },
    'the Insights rows’ names are decoys',
    60000
  )
  // the Connection cards too: a name, a letter and a label each
  const insights = await h.js(
    (names) => {
      const panel = document.querySelector('#pane .call-ins')
      const where = []
      const walker = document.createTreeWalker(panel, window.NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (names.some((name) => node.data.includes(name))) {
          where.push(node.parentElement.className)
        }
      }
      for (const el of panel.querySelectorAll('[aria-label]')) {
        if (names.some((name) => el.getAttribute('aria-label').includes(name))) {
          where.push(el.className + ' (label)')
        }
      }
      const cards = [...panel.querySelectorAll('.conn-card__name')]
      return {
        where,
        cards: cards.length,
        hidden: cards.every((el) => el.hasAttribute('data-privacy-words'))
      }
    },
    [NAME, BRUNO]
  )
  h.check(
    insights.where.length === 0,
    `and no name is in Insights, nor in a label (${insights.where.join('; ') || 'none'})`
  )
  h.check(
    insights.cards > 0 && insights.hidden,
    `the Connection cards’ names are decoys (${insights.cards})`
  )
  // his card (hers, first, says You)
  await hover(h, '#pane .conn-list > .conn-card:nth-child(2)')
  await h.expect(
    (name) =>
      document
        .querySelector('#pane .conn-list > .conn-card:nth-child(2).is-revealed .conn-card__name')
        ?.textContent.includes(name),
    'the pointer on his Connection card shows his name',
    { args: [BRUNO] }
  )
  await hover(h, '#pane .call-ins__row:has(.call-ins__name)')
  await h.expect(
    (names) => {
      const row = document.querySelector('#pane .call-ins__row.is-revealed .call-ins__name')
      return !!row && names.some((name) => row.textContent.includes(name))
    },
    'the pointer on a row of Insights shows its name',
    { args: [[NAME, BRUNO]] }
  )
  await hover(h, '#pane .call__controls')
  await h.clickSelector('#pane .call__react')
  await h.clickSelector('.call-react .call-react__hand')
  await h.expect(
    (name) => {
      const el = document.querySelector('#pane .call-hands__row .call-hands__name')
      return !!el && el.hasAttribute('data-privacy-words') && !el.textContent.includes(name)
    },
    'her raised hand’s row names nobody',
    { args: [NAME] }
  )
  await hover(h, '#pane .call-hands__row')
  await h.expect(
    (name) =>
      document
        .querySelector('#pane .call-hands__row .call-hands__name')
        ?.textContent.includes(name),
    'the pointer on it shows her name',
    { args: [NAME] }
  )
  await h.clickSelector('#pane .call-hands__row .call-hands__lower')
  await h.until(() => !document.querySelector('#pane .call-hands'), 'her hand to come down')
  await hover(h, '#pane .call__controls')
  // the owner's hang-up menu, while bruno is in the call
  await h.clickSelector('#pane .call__leave')
  await h.click('Leave call', { within: '.menu' })
  await h.expect(
    () => document.getElementById('pane')?.dataset.pane === 'chat',
    'she left the call, back in the room'
  )
}

module.exports = { leftovers }
