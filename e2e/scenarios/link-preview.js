// Link previews: ana types links in the composer. They are off until she turns them on in Settings
// → Privacy & security: a link typed before fetches nothing. Then one on this computer (the blob
// server's 127.0.0.1) gets no card: her worker refuses it. A real page's card comes into a bar over
// the field that keeps its height while it loads and once it's there, with the page's picture made
// a small WebP in her window, and goes with the message. Bruno sees the card under it, the same,
// and his worker never fetched anything (it never answered a link-preview). A card dropped with ×
// goes nowhere. The page is a real public one: the only way out a preview has is the internet, and
// the guards that refuse 127.0.0.1 are the production ones (no test-only allowlist).
const pair = require('../lib/pair')

const ROOM = (h) => `Links ${h.tag}`
const LINK = 'https://en.wikipedia.org/wiki/Capybara'
const TEXT = `Read this: ${LINK}`
const BLOCKED = 'http://127.0.0.1:9/admin'
const DROPPED = 'Not this card https://example.com/'
const KEPT = 'And this https://example.com/?kept'
const INPUT = '#pane-chat form.composer textarea.composer__input'
const BAR = '#pane-chat form.composer .link-bar'

module.exports = {
  order: 36,
  plan: [['a', 'b']],
  timeout: 360000,
  speech: false,
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h))
      await h.js(`window.cardBubble = ${cardBubble}; true`)
      await h.focus()

      // off until she turns it on, so a link typed before asks her worker for nothing
      await h.type(INPUT, `first ${LINK}`)
      await h.sleep(1600) // the composer looks at a link 600 ms after the typing stops
      h.check(
        !h.worker.messages.some((m) => m.type === 'link-preview'),
        'with Link previews as they start (off), a typed link fetches nothing'
      )
      await h.type(INPUT, '')
      const settings = require('../lib/settings')(h)
      h.check(!(await settings.linkPreviews(true)), 'the switch was off, and she turns it on')
      h.check((await settings.stored()).linkPreviewsOn === true, 'kept on on this device')
      await h.focus()

      // A link to this computer: the worker says there is no card, and none shows
      await h.type(INPUT, `look ${BLOCKED}`)
      const refused = await h.waitMessage(
        'link-preview',
        (m) => m.url === BLOCKED,
        20000,
        'the worker’s answer for a 127.0.0.1 link'
      )
      h.check(refused.preview === null, 'a link to 127.0.0.1 gets no card: the worker refused it')
      await h.until(
        (sel) => document.querySelector(sel).dataset.state === 'closed',
        'the link bar closed',
        { args: [BAR] }
      )

      // The bar's card keeps one height while it loads and once it's there
      await h.js((sel) => {
        const bar = document.querySelector(sel)
        window.__barHeights = []
        new MutationObserver(() => {
          const card = bar.querySelector('.link-card')
          window.__barHeights.push([bar.dataset.state, card.getBoundingClientRect().height])
        }).observe(bar, { attributes: true, attributeFilter: ['data-state'] })
      }, BAR)
      await h.type(INPUT, TEXT)
      const card = await h.expect(
        (sel) => {
          const bar = document.querySelector(sel)
          const img = bar.querySelector('.link-card__img')
          if (bar.dataset.state !== 'ready' || !img || img.naturalWidth === 0) return null
          return {
            title: bar.querySelector('.link-card__title').textContent,
            site: bar.querySelector('.link-card__site').textContent,
            webp: img.src.startsWith('data:image/webp;base64,')
          }
        },
        'the card of the page, with its picture, over the composer',
        { ms: 30000, args: [BAR] }
      )
      h.check(/capybara/i.test(card.title), `the page's title (${card.title})`)
      h.check(card.site.includes('wikipedia.org'), `its site (${card.site})`)
      h.check(card.webp, 'its picture made a WebP in the window')
      await h.sleep(400) // the bar's opening animation
      const heights = await h.js((sel) => {
        const bar = document.querySelector(sel)
        return {
          seen: window.__barHeights,
          bar: bar.getBoundingClientRect().height,
          card: bar.querySelector('.link-card').getBoundingClientRect().height
        }
      }, BAR)
      const shown = heights.seen.filter(([state]) => state !== 'closed').map(([, px]) => px)
      h.check(
        shown.length >= 2 && shown.every((px) => px === shown[0]) && heights.bar === heights.card,
        `the card keeps its height loading and loaded (${JSON.stringify(heights)})`
      )

      await h.js(() => document.querySelector('#pane-chat form.composer').requestSubmit())
      await h.untilMessage(TEXT)
      await h.expect(
        (text) => {
          const bubble = [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
            (b) => b.querySelector('.bubble__text')?.textContent.trim() === text
          )
          return /capybara/i.test(bubble?.querySelector('.link-card__title')?.textContent || '')
        },
        'my message shows its card',
        { args: [TEXT] }
      )
      await h.until(
        (sel) => document.querySelector(sel).dataset.state === 'closed',
        'the bar closed once it was sent',
        { args: [BAR] }
      )
      h.signal('sent')

      // × drops the card: the message goes without it
      await h.type(INPUT, DROPPED)
      await h.until(
        (sel) => document.querySelector(sel).dataset.state === 'ready',
        'the card of example.com',
        { ms: 30000, args: [BAR] }
      )
      await h.clickSelector('#pane-chat form.composer .link-bar__cancel')
      await h.until(
        (sel) => document.querySelector(sel).dataset.state === 'closed',
        'the bar closed by ×',
        { args: [BAR] }
      )
      await h.js(() => document.querySelector('#pane-chat form.composer').requestSubmit())
      await h.untilMessage(DROPPED)
      h.signal('dropped')

      // A card she sent and removes for everyone from its More menu: the message stays
      await h.untilFile('b-saw', 120000)
      await menuItem(h, TEXT, 'Remove preview')
      await h.expect(
        (text) => {
          const bubble = window.cardBubble(text)
          return !!bubble && !bubble.querySelector('.link-card')
        },
        'her card is gone, her message is not',
        { args: [TEXT] }
      )
      h.signal('removed')

      // One more card, which Bruno hides on his device only: hers stays
      await h.type(INPUT, KEPT)
      await h.until(
        (sel) => document.querySelector(sel).dataset.state === 'ready',
        'the card of the third link',
        { ms: 30000, args: [BAR] }
      )
      await h.js(() => document.querySelector('#pane-chat form.composer').requestSubmit())
      await h.untilMessage(KEPT)
      h.signal('kept')
      await h.untilFile('b-hid', 120000)
      await h.sleep(1500)
      h.check(
        await h.js((text) => !!window.cardBubble(text)?.querySelector('.link-card'), KEPT),
        'the card Bruno hid is still on her device'
      )
      await h.untilFile('b-done', 120000)
    },

    async b(h) {
      await pair.guest(h, ROOM(h))
      await h.js(`window.cardBubble = ${cardBubble}; true`)
      await h.untilFile('sent', 180000)
      await h.expectMessage(TEXT, 60000)
      const card = await h.expect(
        (text) => {
          const bubble = [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
            (b) => b.querySelector('.bubble__text')?.textContent.trim() === text
          )
          const img = bubble?.querySelector('.link-card__img')
          if (!img || img.naturalWidth === 0) return null
          return {
            title: bubble.querySelector('.link-card__title').textContent,
            site: bubble.querySelector('.link-card__site').textContent,
            webp: img.src.startsWith('data:image/webp;base64,'),
            anchors: bubble.querySelectorAll('a').length
          }
        },
        'the card under ana’s message, with its picture',
        { ms: 30000, args: [TEXT] }
      )
      h.check(/capybara/i.test(card.title), `the same title (${card.title})`)
      h.check(card.site.includes('wikipedia.org'), `and site (${card.site})`)
      h.check(card.webp, 'the picture came with the message')
      h.check(card.anchors === 0, 'nothing in it opens a page')
      h.check(!h.worker.counts['link-preview'], 'this worker never fetched a preview')

      await h.untilFile('dropped', 120000)
      await h.expectMessage(DROPPED, 60000)
      const dropped = await h.js((text) => {
        const bubble = [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
          (b) => b.querySelector('.bubble__text')?.textContent.trim() === text
        )
        return bubble.querySelectorAll('.link-card').length
      }, DROPPED)
      h.check(dropped === 0, 'a card dropped with × never reached the room')
      h.signal('b-saw')

      // Ana removed her card: it goes here too, the message stays
      await h.untilFile('removed', 120000)
      await h.expect(
        (text) => {
          const bubble = window.cardBubble(text)
          return !!bubble && !bubble.querySelector('.link-card')
        },
        'the card ana removed is gone here, her message is not',
        { ms: 60000, args: [TEXT] }
      )

      // A card he hides on this device only, from the same menu (he may not remove ana's)
      await h.untilFile('kept', 120000)
      await h.expectMessage(KEPT, 60000)
      await h.until(
        (text) => !!window.cardBubble(text)?.querySelector('.link-card'),
        'the third card',
        {
          ms: 30000,
          args: [KEPT]
        }
      )
      const labels = await menuLabels(h, KEPT)
      h.check(
        labels.includes('Hide preview') && !labels.includes('Remove preview'),
        `a member gets Hide preview, not Remove preview (${labels.join(', ')})`
      )
      await h.click('Hide preview', { within: '.menu' })
      await h.expect(
        (text) => {
          const bubble = window.cardBubble(text)
          return !!bubble && !bubble.querySelector('.link-card')
        },
        'the card is hidden here',
        { args: [KEPT] }
      )
      h.signal('b-hid')
      h.signal('b-done')
    }
  }
}

// Opens a message's More menu (the hover toolbar's last button), as delete.js does
async function openMenu(h, text) {
  await h.until(
    (words) => {
      const bubble = [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
        (b) => b.querySelector('.bubble__text')?.textContent.trim() === words
      )
      if (!bubble) return false
      bubble.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }))
      const more = document.querySelector(
        '#pane-chat .bubble-actions:not([hidden]) [aria-label="More"]'
      )
      if (!more || more.hidden) return false
      more.click()
      return !!document.querySelector('.menu')
    },
    `the More menu on "${text}"`,
    { args: [text] }
  )
}

async function menuItem(h, text, label) {
  await openMenu(h, text)
  await h.click(label, { within: '.menu' })
}

// The labels of a message's More menu, left open
async function menuLabels(h, text) {
  await openMenu(h, text)
  return h.js(() =>
    [...document.querySelectorAll('.menu [role="menuitem"], .menu button')].map((el) =>
      el.textContent.trim()
    )
  )
}

// In the page: the bubble whose text is `text` (a function the page gets by its source)
function cardBubble(text) {
  return [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
    (el) => el.querySelector('.bubble__text')?.textContent.trim() === text
  )
}
