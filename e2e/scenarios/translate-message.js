// Translate a message, with a FAKE QVAC worker (e2e/lib/fake-qvac.js, `fakeQvac`): its
// translate-message is capy-worker's own cut of the text (lib/translate.js: code and links kept as
// they are) with each line's words marked «to», and its Bergamot registry has every pair at one
// size. Bruno writes in the room; ana's More menu has Translate, and the translation shows under
// his words, marked as made on this computer, his link untouched (code: test/translate-message.js);
// Show original folds it; Translate to… Español asks again and is kept as her pick on this device.
// Nothing of it reaches bruno: his worker hears no translation and the room gets no message. Ana's
// Settings → Notes & AI lists the translation models with the registry's size, downloads one on a
// click (its progress as the worker says it) and removes it.
const pair = require('../lib/pair')

const ROOM = (h) => `Translate ${h.tag}`
const SAID = (h) => `Vamos lançar primeiro ${h.tag}, veja https://example.com/a`

module.exports = {
  order: 44,
  plan: [['a', 'b']],
  timeout: 360000,
  speech: false,
  fakeQvac: true,
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h))
      await h.focus()
      await h.js(`window.bubbleOf = ${bubbleOf}; true`)
      const said = SAID(h)
      await h.expectMessage(said, 120000)

      const from = h.worker.messages.length
      await menuItem(h, said, 'Translate')
      await h.expect(
        (text) => {
          const block = window.bubbleOf(text)?.querySelector('.bubble__translation')
          const words = block?.querySelector('.bubble__translated')?.textContent || ''
          return (
            words.includes('«en»') &&
            words.includes('https://example.com/a') &&
            block
              .querySelector('.bubble__translation-foot')
              .textContent.includes('Translated on this computer · from English')
          )
        },
        'the translation under his words, his link as typed, marked as made here',
        { ms: 30000, args: [said] }
      )
      h.check(
        !h.worker.messages
          .slice(from)
          .some((m) => m.type === 'messages' && m.messages.some((x) => x.mine)),
        'nothing went to the room'
      )
      await h.js(
        (text) => window.bubbleOf(text).querySelector('.bubble__translation-toggle').click(),
        said
      )
      await h.expect(
        (text) => {
          const block = window.bubbleOf(text).querySelector('.bubble__translation')
          return (
            !block.querySelector('.bubble__translated') &&
            !!block.querySelector('.bubble__translation-foot')
          )
        },
        'Show original folds it to its line',
        { args: [said] }
      )
      await menuItem(h, said, 'Translate to…')
      await h.click('Español', { within: '.menu--scroll' })
      await h.expect(
        (text) =>
          window.bubbleOf(text)?.querySelector('.bubble__translated')?.textContent.includes('«es»'),
        'Translate to… Español translates it again',
        { ms: 30000, args: [said] }
      )
      const settings = require('../lib/settings')(h)
      h.check((await settings.stored()).translateTo === 'es', 'the pick is kept on this device')
      h.signal('translated')

      // Settings → Notes & AI: the models, a download on a click, a removal
      await settings.open('Notes & AI')
      await h.until(
        () => document.querySelectorAll('.ai-trans .ai-pair').length > 0,
        'the translation models listed',
        30000
      )
      const row = (model) => `.ai-trans .ai-pair[data-model="${model}"]`
      await h.expect(
        (sel) =>
          document.querySelector(sel + ' .ai-pair__status')?.textContent ===
            'Not downloaded · 36 MB' && !!document.querySelector(sel + ' .ai-pair__for'),
        'the messages’ model first, with the registry’s size',
        { args: [row('BERGAMOT_EN_ES')] }
      )
      await h.js((sel) => document.querySelector(sel + ' button').click(), row('BERGAMOT_EN_ES'))
      await h.expect(
        (sel) =>
          document.querySelector(sel + ' .ai-pair__status')?.textContent === 'Downloaded · 36 MB',
        'Download, on a click',
        { ms: 30000, args: [row('BERGAMOT_EN_ES')] }
      )
      await h.js((sel) => document.querySelector(sel + ' button').click(), row('BERGAMOT_EN_ES'))
      await h.expect(
        (sel) =>
          document.querySelector(sel + ' .ai-pair__status')?.textContent ===
          'Not downloaded · 36 MB',
        'Remove, on a click',
        { ms: 30000, args: [row('BERGAMOT_EN_ES')] }
      )
      await settings.close()
      await h.untilFile('b-done', 120000)
    },

    async b(h) {
      await pair.guest(h, ROOM(h))
      await h.focus()
      await h.sendMessage(SAID(h))
      await h.untilFile('translated', 240000)
      h.check(
        !h.worker.messages.some(
          (m) => m.type === 'messages' && m.messages.some((x) => /«/.test(x.text || ''))
        ),
        'no translation reached this device'
      )
      h.signal('b-done')
    }
  }
}

async function menuItem(h, words, label) {
  await h.until(
    (text) => {
      const bubble = window.bubbleOf(text)
      if (!bubble) return false
      bubble.scrollIntoView({ block: 'center' })
      bubble.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }))
      const more = document.querySelector(
        '#pane-chat .bubble-actions:not([hidden]) [aria-label="More"]'
      )
      if (!more || more.hidden) return false
      more.click()
      return true
    },
    `the More button on "${words}"`,
    { args: [words] }
  )
  await h.click(label, { within: '.menu' })
}

// In the page: the bubble whose text is `text`
function bubbleOf(text) {
  return [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
    (el) => el.querySelector('.bubble__text')?.textContent.trim() === text
  )
}
