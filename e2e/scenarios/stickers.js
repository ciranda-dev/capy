// Stickers: the picker's Stickers tab has four packs (Everyday, Work and calls, Feelings), every
// sticker draws with its word under it, and a search reaches across the packs: ana searches "mute"
// and sends "you're on mute". Bruno sees the same art.
const pair = require('../lib/pair')

const ROOM = (h) => `Stickers ${h.tag}`
const PICKER = '#pane-chat .picker'
const SEARCH = '#pane-chat .picker .picker__search-input'
const PACKS = [
  ['Everyday', 21],
  ['Work and calls', 8],
  ['Feelings', 16]
]
const SENT = "you're on mute"

module.exports = {
  order: 27,
  plan: [['a', 'b']],
  timeout: 240000,
  speech: false,
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h))
      await h.focus()

      await h.clickSelector('#pane-chat form.composer .composer__emoji')
      await h.click('Stickers', { within: PICKER })
      const tabs = await h.expect(
        (picker) => {
          const list = [...document.querySelectorAll(picker + ' .picker__pack')].map((el) =>
            el.textContent.trim()
          )
          return list.length === 3 ? list : null
        },
        'the three sticker packs are tabs of the picker',
        { args: [PICKER] }
      )
      h.check(
        tabs.join('|') === PACKS.map(([name]) => name).join('|'),
        `the packs, in order (${tabs.join(', ')})`
      )

      // Each pack: every sticker is a drawing with its word under it
      let total = 0
      for (const [index, [name, count]] of PACKS.entries()) {
        await h.clickSelector(`${PICKER} .picker__pack:nth-of-type(${index + 1})`)
        const drawn = await h.expect(
          (picker, title, want) => {
            const heading = document.querySelector(picker + ' .picker__heading')?.textContent.trim()
            if (heading !== title.toUpperCase()) return null
            const buttons = [...document.querySelectorAll(picker + ' .picker__stickers .sticker')]
            if (buttons.length !== want) return null
            const ok = buttons.every(
              (button) =>
                button.querySelector('svg.sticker__art') &&
                button.querySelector('.sticker__label')?.textContent.trim()
            )
            return ok ? buttons.length : null
          },
          `${name}: every sticker draws with its word`,
          { args: [PICKER, name, count] }
        )
        total += drawn
      }
      h.check(total === 45, `every sticker of the three packs draws (${total})`)

      // Search reaches across the packs; the first result goes as it's picked
      await h.type(SEARCH, 'mute')
      await h.until(
        (picker, text) => {
          const button = [
            ...document.querySelectorAll(picker + ' .picker__stickers .sticker')
          ].find((el) => el.querySelector('.sticker__label')?.textContent.trim() === text)
          button?.click()
          return !!button
        },
        'the "you\'re on mute" sticker in the search results',
        { args: [PICKER, SENT] }
      )
      await h.expect(
        (text) =>
          !!document.querySelector(
            `#pane-chat .bubble--sticker[aria-label="Sticker: ${text}"] svg`
          ),
        'my sticker is in the room',
        { args: [SENT] }
      )
      h.signal('sticker')
      await h.untilFile('b-done', 120000)
    },

    async b(h) {
      await pair.guest(h, ROOM(h))
      await h.untilFile('sticker', 120000)
      await h.expect(
        (text) =>
          !!document.querySelector(
            `#pane-chat .bubble--sticker[aria-label="Sticker: ${text}"] svg`
          ),
        "ana's sticker draws here too",
        { ms: 60000, args: [SENT] }
      )
      await h.expect(
        (text) =>
          ![...document.querySelectorAll('#pane-chat .bubble__text')].some((el) =>
            el.textContent.includes(text)
          ),
        'and its word is not shown as a text message',
        { args: [SENT] }
      )
      h.signal('b-done')
    }
  }
}
