// Capy’s own emoji: ana picks one from the picker’s Capy tab, searching in Portuguese ("beijo"),
// and it goes as its name (`:capy-kiss:`) and draws in her bubble, big because it is alone. She
// reacts to it with another Capy face (capy:laugh) from the React panel. Bruno sees both drawn, not
// as text.
const pair = require('../lib/pair')

const ROOM = (h) => `Capy ${h.tag}`
const PICKER = '#pane-chat .picker'
const SEARCH = '#pane-chat .picker .picker__search-input'
const INPUT = '#pane-chat form.composer textarea.composer__input'
const COMPOSER = '#pane-chat form.composer'
const SENT = ':capy-kiss:'

module.exports = {
  order: 26,
  plan: [['a', 'b']],
  timeout: 240000,
  speech: false,
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h))
      await h.focus()

      // The picker's Capy tab: fifty faces, each a name the worker knows
      await h.clickSelector('#pane-chat form.composer .composer__emoji')
      await h.until((picker) => !document.querySelector(picker)?.hidden, 'the picker', {
        args: [PICKER]
      })
      await h.click('Capy', { within: PICKER })
      const faces = await h.expect(
        (picker) => {
          const buttons = document.querySelectorAll(picker + ' .picker__capy .capy')
          return buttons.length === 50 ? buttons.length : null
        },
        'the Capy tab lists all fifty faces',
        { args: [PICKER] }
      )
      h.check(faces === 50, `the picker draws fifty Capy emoji (${faces})`)

      // "beijo" finds the kiss, whose name goes into the composer
      await h.type(SEARCH, 'beijo')
      await h.until(
        (picker) => {
          const button = document.querySelector(picker + ' .picker__capy .capy')
          button?.click()
          return !!button
        },
        'the kiss in the "beijo" results',
        { args: [PICKER] }
      )
      await h.expect(
        (input, text) => document.querySelector(input).value === text + ' ',
        'the Capy name goes into the composer',
        { args: [INPUT, SENT] }
      )
      await h.js((composer) => document.querySelector(composer).requestSubmit(), COMPOSER)

      // In the bubble the name is art, big: a message of Capy names alone
      await h.expect(() => {
        const text = document.querySelector('#pane-chat .group--mine .bubble__text')
        return (
          text?.classList.contains('bubble__text--jumbo') &&
          !!text.querySelector('.capy-inline svg')
        )
      }, 'my Capy draws in the bubble, big')

      // React with capy:laugh from the whole set, found by "risada"
      await h.until(() => {
        const bubble = document.querySelector('#pane-chat .group--mine .bubble[data-id]')
        bubble?.scrollIntoView({ block: 'nearest' })
        bubble?.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }))
        return !!bubble && !!document.querySelector('#pane-chat .bubble-actions:not([hidden])')
      }, 'the toolbar on my Capy')
      await h.click('React', { within: '#pane-chat .bubble-actions' })
      await h.click('More emoji', { within: '.react-pop' })
      await h.type('.react-pop .react-pop__search', 'risada')
      await h.until(() => {
        const button = document.querySelector('.react-pop .react-pop__capy')
        button?.click()
        return !!button
      }, 'the laughing Capy in the React panel')
      await h.expect(() => {
        const chip = document.querySelector('#pane-chat .reaction[data-emoji="capy:laugh"]')
        return !!chip?.querySelector('.reaction__capy svg') && chip.textContent.includes('1')
      }, 'my Capy reaction shows under it, drawn')
      h.signal('capy')
      await h.untilFile('b-done', 120000)
    },

    async b(h) {
      await pair.guest(h, ROOM(h))
      await h.untilFile('capy', 120000)
      await h.expect(() => {
        const text = [...document.querySelectorAll('#pane-chat .bubble__text')].find((el) =>
          el.querySelector('.capy-inline svg')
        )
        return (
          !!text?.classList.contains('bubble__text--jumbo') && !text.textContent.includes(':capy-')
        )
      }, 'ana’s Capy draws in the bubble, big, not as its name')
      await h.expect(() => {
        const chip = document.querySelector('#pane-chat .reaction[data-emoji="capy:laugh"]')
        return !!chip?.querySelector('.reaction__capy svg')
      }, 'and her Capy reaction is drawn too')
      h.signal('b-done')
    }
  }
}
