// The room's frame. Nothing resizes or pushes anything.
//
// The header never overflows at any width the window allows (720 up): Tasks, Decisions and Meetings
// are always in the Room menu, Search and then Members join them in one fixed order as the window
// narrows, and Copy invite stays readable. Every side panel the header opens (Members, Tasks,
// Decisions, Meetings, Search & ask) has one width (--side-width), so the column of messages and
// the side's box are the same whichever is open.
//
// At 900, 1100 and 1400 px: each panel is opened in turn and the message column, the side's box and
// the panel's own head are measured; then the window is walked from 1400 down to the minimum to see
// the header's buttons leave in order and never past the edge.
const WIDTHS = [900, 1100, 1400]
const HEIGHT = 780
// Close is the head's last button (Tasks and Decisions have Export before it)
const CLOSE = '.members__head > .btn--icon:last-child'
// the header button (its aria-label starts with this) → the title of the panel it opens
const PANELS = [
  ['Members', 'Members'],
  ['Tasks', 'Tasks'],
  ['Decisions', 'Decisions'],
  ['Meetings', 'Meetings'],
  ['Search and ask', 'Search & ask']
]

module.exports = {
  order: 64,
  plan: [['a']],
  timeout: 420000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Frame ${h.tag}`)
      await h.createRoom(`Room ${h.tag}`)
      for (const text of ['hello', 'a longer message to give the column some content']) {
        await h.sendMessage(text)
      }
      await resize(h, 1400)
      // a task whose words don't break: the panel scrolls or truncates, it doesn't grow
      await openPanel(h, 'Tasks')
      await h.type(
        '#pane-chat aside.tasks .tasks__input',
        'Send_the_deck_to_everyone_before_the_review_on_Friday_' + 'x'.repeat(60)
      )
      await h.js(() => document.querySelector('#pane-chat aside.tasks .tasks__add').requestSubmit())
      await h.until(
        () => !!document.querySelector('#pane-chat aside.tasks .task'),
        'the task to be listed'
      )
      await closePanel(h)
      h.win.show()
      h.win.focus()
      await h.sleep(300)

      const boxes = {}
      for (const width of WIDTHS) {
        await resize(h, width)
        await h.sleep(400)
        const closed = await frame(h)
        h.check(
          closed.scrollW <= closed.innerW,
          `${width}: the page has no horizontal scroll (${closed.scrollW} of ${closed.innerW})`
        )
        headerChecks(h, `${width} closed`, closed)
        await h.shot(`w${width}-closed`)

        const seen = []
        for (const [button, title] of PANELS) {
          await openPanel(h, button)
          await h.until(
            (name) => {
              const side = [...document.querySelectorAll('.chat-body > aside')].find(
                (el) => !el.hidden
              )
              return side?.querySelector('.members__title')?.textContent === name
            },
            `${width}: ${title} to open`,
            { args: [title] }
          )
          await h.sleep(300)
          const open = await frame(h)
          headerChecks(h, `${width} ${title}`, open)
          h.check(
            open.sideScroll <= 0,
            `${width}: ${title} has nothing past its box sideways (${open.sideScroll})`
          )
          seen.push({ title, open })
          await h.shot(`w${width}-${title.replace(/\W+/g, '-').toLowerCase()}`)
          await closePanel(h)
          await h.until(
            () => ![...document.querySelectorAll('.chat-body > aside')].some((el) => !el.hidden),
            `${width}: ${title} to close`
          )
          await h.sleep(150)
          const after = await frame(h)
          h.check(
            same(after.main, closed.main),
            `${width}: the messages are back in the same box once ${title} is closed`
          )
        }

        // the same boxes, whichever panel is open
        const first = seen[0].open
        for (const { title, open } of seen) {
          h.check(
            same(open.main, first.main),
            `${width}: the message column is the same with ${title} as with Members ` +
              `(${box(open.main)} vs ${box(first.main)})`
          )
          h.check(
            same(open.side, first.side),
            `${width}: the side's box is the same with ${title} as with Members ` +
              `(${box(open.side)} vs ${box(first.side)})`
          )
          h.check(
            same(open.head, first.head) && same(open.closeBtn, first.closeBtn),
            `${width}: ${title}'s head and close button sit where Members' do`
          )
          h.check(
            open.side.w === open.token,
            `${width}: ${title} is --side-width wide (${open.side.w} of ${open.token})`
          )
        }
        boxes[width] = { closed: closed.main, main: first.main, side: first.side }

        // The Room menu, open (the room's records and the buttons the header put in it)
        if (closed.more) {
          await h.clickSelector('.chat-header__room')
          await h.until(() => !!document.querySelector('.menu'), `${width}: the More menu`)
          const items = await h.js(() =>
            [...document.querySelectorAll('.menu .menu__label')].map((el) => el.textContent)
          )
          h.log(`${width}: the Room menu holds`, items.join(' | '))
          await h.shot(`w${width}-more`)
          await h.key('.menu', 'Escape')
          await h.js(() => document.querySelector('.menu')?.remove())
        } else {
          h.log(`${width}: no Room menu`)
        }
      }
      h.log('boxes', JSON.stringify(boxes))

      // ---- Walking the window down: the buttons leave in one order and never overflow
      let before = null
      const order = []
      for (let width = 1400; width >= 720; width -= 20) {
        await resize(h, width)
        await h.sleep(120)
        const now = await frame(h)
        headerChecks(h, `${width} walking`, now)
        // narrower header → everything that was in More still is (a window's width isn't the
        // header's: the sidebar gets narrower at 1040 and 860)
        if (before && now.header.w <= before.header.w) {
          for (const name of before.inMore) {
            h.check(now.inMore.includes(name), `${width}: ${name} stays in More once it went`)
          }
        }
        for (const name of now.inMore) if (!order.includes(name)) order.push(name)
        // the same buttons in the header, the same padding → each where it was
        if (before && sameList(before.inMore, now.inMore) && before.padR === now.padR) {
          h.check(
            sameEdges(before.edges, now.edges),
            `${width}: the buttons sit where they did at ${before.innerW}`
          )
        }
        before = now
      }
      h.log('More took, in order:', order.join(' > ') || 'nothing')
      h.check(order.length > 0, 'the header put buttons into More at the narrowest')
      await h.shot('walk-min')

      // ---- With the next meeting in the header (its chip, "Join" while it's on) and a call going
      await h.js(() => {
        const chip = document.querySelector('.meeting-chip')
        chip.hidden = false
        chip.className = 'meeting-chip is-on'
        chip.innerHTML =
          '<button class="meeting-chip__open"><span class="meeting-chip__title">Weekly design review with everyone</span>' +
          '<span class="meeting-chip__when">now</span></button><button class="meeting-chip__join">Join</button>'
      })
      for (const width of [720, 900, 1100, 1400]) {
        await resize(h, width + 20)
        await resize(h, width)
        await h.sleep(200)
        headerChecks(h, `${width} with a meeting`, await frame(h))
        await h.shot(`w${width}-meeting-chip`)
      }
    }
  }
}

async function resize(h, width) {
  h.win.setContentSize(width, HEIGHT)
  await h.until((w) => Math.abs(window.innerWidth - w) <= 1, `the window to be ${width} wide`, {
    args: [width],
    every: 60
  })
}

// Opens the panel of a header button, through More when the header put it there
async function openPanel(h, label) {
  const direct = await h.js((name) => {
    const button = [
      ...document.querySelectorAll('.chat-header__actions .btn--icon:not(.chat-header__room)')
    ].find((el) => (el.getAttribute('aria-label') || '').startsWith(name) && el.offsetParent)
    if (!button) return false
    button.click()
    return true
  }, label)
  if (direct) return
  await h.clickSelector('.chat-header__room')
  await h.until(() => !!document.querySelector('.menu'), 'the More menu')
  await h.click(label, { within: '.menu' })
}

async function closePanel(h) {
  await h.js((close) => {
    const side = [...document.querySelectorAll('.chat-body > aside')].find((el) => !el.hidden)
    side.querySelector(close).click()
  }, CLOSE)
}

// The boxes of the frame, measured in the page
function frame(h) {
  return h.js((close) => {
    const round = (n) => Math.round(n * 10) / 10
    const rect = (el) => {
      if (!el) return null
      const b = el.getBoundingClientRect()
      return { x: round(b.left), y: round(b.top), w: round(b.width), h: round(b.height) }
    }
    const shown = (el) => !!el && !el.hidden && window.getComputedStyle(el).display !== 'none'
    const side = [...document.querySelectorAll('.chat-body > aside')].find((el) => !el.hidden)
    const header = document.querySelector('.chat-header')
    const actions = document.querySelector('.chat-header__actions')
    const right = header.getBoundingClientRect().right
    const nameOf = (el) => el.dataset.more || el.getAttribute('aria-label') || el.className
    const edges = {}
    for (const el of [...actions.children].filter(shown)) {
      edges[nameOf(el)] = round(right - el.getBoundingClientRect().left)
    }
    const label = document.querySelector('.invite__label .fit__v:not(.is-off)')
    const token = parseFloat(
      window.getComputedStyle(document.documentElement).getPropertyValue('--side-width')
    )
    return {
      innerW: window.innerWidth,
      scrollW: document.documentElement.scrollWidth,
      main: rect(document.querySelector('.chat-room .chat-main')),
      side: rect(side),
      sideScroll: side ? side.scrollWidth - side.clientWidth : 0,
      head: side ? rect(side.querySelector('.members__head')) : null,
      closeBtn: side ? rect(side.querySelector(close)) : null,
      token: round(token),
      header: rect(header),
      padR: parseFloat(window.getComputedStyle(header).paddingRight),
      headerScroll: header.scrollWidth - header.clientWidth,
      actions: rect(actions),
      invite: rect(document.querySelector('.invite')),
      inviteLabel: label
        ? { text: label.textContent, over: label.scrollWidth - label.clientWidth }
        : null,
      more: shown(document.querySelector('.chat-header__room')),
      title: rect(document.querySelector('.chat-header__title')),
      // the buttons that exist in this room and that the header drew in More
      inMore: [
        ...[...actions.querySelectorAll('[data-more]')]
          .filter((el) => !el.hidden && !shown(el))
          .map(nameOf),
        // at the compact tier the Call pill's words and caret go (its rows to the Room menu)
        ...(header.classList.contains('chat-header--compact') ? ['call-caret'] : [])
      ],
      edges
    }
  }, CLOSE)
}

function headerChecks(h, where, f) {
  const edge = f.header.x + f.header.w
  h.check(
    f.actions.x + f.actions.w <= edge + 0.5,
    `${where}: the header's buttons end inside the header (${f.actions.x + f.actions.w} of ${edge})`
  )
  h.check(
    f.invite.x + f.invite.w <= f.innerW,
    `${where}: Copy invite is inside the window (${f.invite.x + f.invite.w} of ${f.innerW})`
  )
  h.check(f.headerScroll <= 0, `${where}: the header has nothing past its edge`)
  h.check(
    !!f.inviteLabel && f.inviteLabel.text === 'Copy invite' && f.inviteLabel.over <= 0,
    `${where}: Copy invite is readable (${JSON.stringify(f.inviteLabel)})`
  )
  h.check(f.title.w >= 96, `${where}: the room's name keeps room (${f.title.w})`)
}

function box(b) {
  return b ? `${b.x},${b.y} ${b.w}x${b.h}` : 'none'
}
function same(a, b) {
  return !!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h
}
function sameList(a, b) {
  return a.length === b.length && a.every((name, i) => name === b[i])
}
function sameEdges(a, b) {
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => key in b && Math.abs(a[key] - b[key]) <= 0.5)
  )
}
