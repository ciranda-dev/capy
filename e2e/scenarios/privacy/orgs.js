const { hover } = require('./steps')

const SHOWN = '.side-group--org .side-group__name'

function orgs(names) {
  const all = (sel) => [...document.querySelectorAll(sel)]
  const hidden = (el) => el.hasAttribute('data-privacy-words')
  const blurred = (el) => window.getComputedStyle(el).filter.includes('blur')
  const words = all(
    '.side-group--org .side-group__name, .side-group--org .side-group__empty, .chat-header__meta .org-tag__name'
  )
  const marks = all(
    '.side-group__mark:not(.side-group__mark--personal), .chat-header__meta .org-tag__mark, .rail-group__mark'
  )
  const seen = ['#sidebar', '.chat-header'].map(
    (sel) => document.querySelector(sel)?.textContent || ''
  )
  const personal = document.querySelector('.side-group:not(.side-group--org) .side-group__name')
  if (words.length < 4 || marks.length < 3) return null
  return {
    hidden: [...words, ...marks].every((el) => hidden(el) && blurred(el)),
    leak: names.some((name) => seen.some((text) => text.includes(name))),
    personal: personal?.textContent === 'Personal' && !hidden(personal)
  }
}

async function orgGroups(h, names) {
  await h.click('general', { within: '#sidebar .side' })
  await h.expect(
    () =>
      document.querySelector('.chat-header__meta .org-tag__name')?.textContent === 'Room of Acme',
    'in a room of Acme'
  )
  await h.clickSelector('#sidebar [data-privacy="toggle"]')
  await h.expect(
    () => document.documentElement.classList.contains('privacy-on'),
    'the privacy screen is on'
  )
  const found = await h.until(orgs, 'the sections and the header’s tag', { args: [names] })
  h.check(found.hidden, 'every organisation’s name, mark and empty line is a blurred decoy')
  h.check(!found.leak, 'no organisation’s name is in the sidebar or the header')
  h.check(found.personal, 'Capy’s Personal stays readable')
  await h.shot('privacy-org-sections')

  await hover(h, '.side-group--org .side-group__head')
  await h.expect(
    (sel, names) => {
      const [first, ...rest] = document.querySelectorAll(sel)
      return (
        names.includes(first?.textContent) &&
        rest.every((el) => el.hasAttribute('data-privacy-words'))
      )
    },
    'the pointer on a section shows its name, and only that one',
    { args: [SHOWN, names] }
  )
  await h.shot('privacy-org-hover')
  await hover(h, '#pane-chat .composer__field')
  await h.expect(
    (sel) =>
      [...document.querySelectorAll(sel)].every((el) => el.hasAttribute('data-privacy-words')),
    'leaving it hides it again',
    { args: [SHOWN] }
  )

  await h.clickSelector('.chat-header .invite__more')
  await h.clickSelector('.menu .invite-menu__qr')
  await h.expect(() => {
    const tag = document.querySelector('.trust-qr__room .org-tag')
    const name = tag?.querySelector('.org-tag__name')
    const mark = tag?.querySelector('.org-tag__mark')
    return (
      !!name &&
      name.hasAttribute('data-privacy-words') &&
      mark.hasAttribute('data-privacy-words') &&
      !tag.textContent.includes('Acme')
    )
  }, 'the QR code’s tag hides whose room it is')
  await h.shot('privacy-org-qr')
  await hover(h, '.trust-qr__room .org-tag')
  await h.expect(
    () => document.querySelector('.trust-qr__room .org-tag__name')?.textContent === 'Room of Acme',
    'the pointer on it shows it'
  )
  await h.key('dialog[open]', 'Escape')
  await h.js(() => document.querySelector('dialog[open]')?.close())

  await h.clickSelector('#sidebar .side__toggle')
  await h.expect(() => {
    const mark = document.querySelector('.rail .rail-group__mark')
    return !!mark && mark.hasAttribute('data-privacy-words') && mark.textContent !== 'A'
  }, 'the rail’s mark of Acme is hidden')
  await h.shot('privacy-org-rail')
  await h.clickSelector('#sidebar .rail .rail__btn:not(.rail__privacy)')

  await h.clickSelector('#sidebar [data-privacy="toggle"]')
  await h.expect(
    (sel, names) =>
      !document.documentElement.classList.contains('privacy-on') &&
      [...document.querySelectorAll(sel)]
        .map((el) => el.textContent)
        .sort()
        .join() === names.toSorted().join() &&
      !document.querySelector('#sidebar [data-privacy-words], .chat-header [data-privacy-words]'),
    'the screen off: every organisation’s name is back and no decoy is left',
    { args: [SHOWN, names] }
  )
}

module.exports = { orgGroups }
