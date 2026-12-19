function blurred(filter) {
  return typeof filter === 'string' && /blur\((?!0px)/.test(filter)
}

function isShown(sel) {
  const el = document.querySelector(sel)
  if (!el) return false
  const filter = window.getComputedStyle(el).filter
  return filter === 'none' || filter === 'blur(0px)'
}

function isBlurred(sel) {
  const el = document.querySelector(sel)
  if (!el) return false
  const filter = window.getComputedStyle(el).filter
  return filter !== 'none' && filter !== 'blur(0px)'
}

function boxes(secrets) {
  const one = (sel) => document.querySelector(sel)
  const box = (sel) => {
    const el = one(sel)
    if (!el) return null
    const r = el.getBoundingClientRect()
    return {
      x: Math.round(r.x),
      y: Math.round(r.y),
      w: Math.round(r.width),
      h: Math.round(r.height)
    }
  }
  const filter = (sel) => {
    const el = one(sel)
    return el ? window.getComputedStyle(el).filter : null
  }
  const THEIRS = '#pane-chat .group:not(.group--mine) .bubble__text'
  const MINE = '#pane-chat .group--mine .bubble__text'
  const PHOTO = '#pane-chat .files-cell:not(.files-cell--video)'
  const VIDEO = '#pane-chat .files-cell--video'
  const cells = [...document.querySelectorAll('#pane-chat .files-cell')]
  return {
    boxes: {
      theirs: box(THEIRS),
      mine: box(MINE),
      bubble: box('#pane-chat .group:not(.group--mine) .bubble'),
      mybubble: box('#pane-chat .group--mine .bubble'),
      photo: box(PHOTO),
      video: box(VIDEO),
      preview: box('#sidebar .room-row__preview'),
      row: box('#sidebar .room-row'),
      title: box('#pane-chat .chat-header__title'),
      invite: box('#pane-chat .invite'),
      actions: box('#pane-chat .chat-header__actions'),
      note: box('#pane-chat .secure-note'),
      composer: box('#pane-chat form.composer'),
      eye: box('#sidebar .side__privacy')
    },
    filters: {
      theirs: filter(THEIRS),
      mine: filter(MINE),
      preview: filter('#sidebar .room-row__preview'),
      name: filter('#sidebar .room-row__name'),
      who: filter('#pane-chat .group__name')
    },
    pressed: one('#sidebar [data-privacy="toggle"]')?.getAttribute('aria-pressed'),
    note: one('#pane-chat .secure-note__text')?.textContent,
    live: one('#privacy-live')?.textContent,
    veils: [...document.querySelectorAll('#pane-chat .privacy-veil__label')].map(
      (el) => el.textContent
    ),
    drawn: {
      photo: window.getComputedStyle(one(PHOTO + ' .files-cell__img')).visibility,
      video: window.getComputedStyle(one(VIDEO + ' .files-cell__img')).visibility
    },
    leaks: secrets.filter((word) => document.body.textContent.includes(word)),
    leakAt: secrets
      .map((word) => {
        const walker = document.createTreeWalker(document.body, window.NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (node.data.includes(word)) {
            const el = node.parentElement
            return `${word} in ${el.tagName.toLowerCase()}.${el.className}`
          }
        }
        return null
      })
      .filter(Boolean),
    decoyed: document.querySelectorAll('.privacy-decoy[aria-hidden="true"]').length,
    decoyText: one(THEIRS)?.textContent,
    cellLabels: cells.map((el) => el.getAttribute('aria-label')),
    cellTitles: cells.filter((el) => el.hasAttribute('title')).length,
    select: one(THEIRS) ? window.getComputedStyle(one(THEIRS)).userSelect : null
  }
}

function faces(row, name) {
  const one = (scope) => {
    const root = scope ? document.querySelector(scope) : null
    const face = root?.querySelector('.avatar--photo')
    if (!face) return {}
    const img = face.querySelector(':scope > .avatar__photo')
    const words = root.querySelector('.member__name, .side__me-name')
    const origin = root.getBoundingClientRect()
    const at = (el) => {
      const r = el?.getBoundingClientRect()
      return r
        ? [r.x - origin.x, r.y - origin.y, r.width, r.height].map((n) => n.toFixed(2)).join(',')
        : null
    }
    return {
      drawn: img ? window.getComputedStyle(img).visibility : null,
      glow: /radial-gradient/.test(window.getComputedStyle(face).backgroundImage),
      box: at(face),
      dot: at(face.querySelector('.avatar__online')),
      text: words?.textContent || '',
      named: !!words && words.textContent.includes(name),
      hidden: !!words && words.hasAttribute('data-privacy-words'),
      blurred: !!words && /blur\((?!0px)/.test(window.getComputedStyle(words).filter),
      label: face.getAttribute('aria-label')
    }
  }
  const chip = one('#sidebar .side__me')
  const list = row ? one(row) : {}
  const scopes = [document.querySelector('#sidebar .side__me'), row && document.querySelector(row)]
  return {
    chip,
    row: list,
    leak: scopes.some((el) => !!el && el.textContent.includes(name))
  }
}

function startProbe(secrets) {
  const read = () =>
    [...document.querySelectorAll('#pane-chat ol.messages .bubble__text')].map((el) => {
      const rect = (el.closest('.bubble') || el).getBoundingClientRect()
      return {
        text: el.textContent,
        w: rect.width,
        h: rect.height
      }
    })
  const probe = {
    frames: 0,
    sizes: 0,
    letters: 0,
    leaks: 0,
    repaints: 0,
    sizeAt: [],
    letterAt: [],
    bubbles: 0,
    running: true
  }
  const base = read()
  probe.bubbles = base.length
  let decoys = null
  const watcher = new window.MutationObserver((records) => {
    probe.repaints += records.length
  })
  watcher.observe(document.querySelector('#pane-chat ol.messages'), {
    childList: true,
    subtree: true,
    characterData: true
  })
  const tick = () => {
    if (!probe.running) return
    probe.frames++
    const now = read()
    const on = document.documentElement.classList.contains('privacy-on')
    if (on && !decoys) decoys = now.slice(0, base.length)
    base.forEach((was, at) => {
      const cur = now[at]
      if (!cur) return
      if (Math.abs(cur.w - was.w) > 0.5 || Math.abs(cur.h - was.h) > 0.5) {
        probe.sizes++
        if (probe.sizeAt.length < 4) {
          probe.sizeAt.push(
            `#${at} ${was.w.toFixed(1)}x${was.h.toFixed(1)}-> ${cur.w.toFixed(1)}x${cur.h.toFixed(1)}`
          )
        }
      }
      if (!on) return
      if (secrets.includes(cur.text.trim())) probe.leaks++
      if (decoys[at] && decoys[at].text !== cur.text) {
        probe.letters++
        if (probe.letterAt.length < 4) {
          probe.letterAt.push(`#${at} "${decoys[at].text}" -> "${cur.text}"`)
        }
      }
    })
    window.requestAnimationFrame(tick)
  }
  window.__probe = { probe, watcher }
  window.requestAnimationFrame(tick)
  return true
}

function stopProbe() {
  const { probe, watcher } = window.__probe
  probe.running = false
  watcher.disconnect()
  return probe
}

function cardOf(sel, name) {
  const card = document.querySelector(sel)
  const who = card.querySelector('.trust-person__who')
  const presence = card.querySelector('.trust-person__presence')
  return {
    who: {
      text: who.textContent,
      named: who.textContent.includes(name),
      hidden: who.hasAttribute('data-privacy-words'),
      blurred: /blur\((?!0px)/.test(window.getComputedStyle(who).filter)
    },
    letter: !!card.querySelector('.trust-person__head .avatar[data-privacy-words]'),
    label: card.getAttribute('aria-label'),
    labelledby: card.getAttribute('aria-labelledby'),
    focus: document.activeElement?.textContent?.trim(),
    leak: card.textContent.includes(name),
    presence: !!presence && !presence.hasAttribute('data-privacy-words') && !!presence.textContent,
    presenceText: presence?.textContent
  }
}

function profileOf(name) {
  const hero = document.querySelector('.profile-hero')
  const title = hero.querySelector('.profile-hero__name')
  const lede = hero.querySelector('.set-hero__lede')
  const photo = hero.querySelector('.avatar--photo > .avatar__photo')
  const look = document.querySelector('.profile-look__photo')
  const sample = document.querySelector('.profile-samples .member__name')
  const samples = document.querySelector('.profile-samples')
  return {
    name: {
      text: title.textContent,
      named: title.textContent.includes(name),
      hidden: title.hasAttribute('data-privacy-words'),
      blurred: /blur\((?!0px)/.test(window.getComputedStyle(title).filter)
    },
    tag: !!hero.querySelector('.profile-hero__tag[data-privacy-words]'),
    key: !!hero.querySelector('.profile-key-pill[data-privacy-words]'),
    letter: !!hero.querySelector('.profile-hero__avatar .avatar[data-privacy-words]'),
    photo: photo ? window.getComputedStyle(photo).visibility : null,
    lede: lede?.textContent,
    ledeHidden: lede?.hasAttribute('data-privacy-words'),
    field: window.getComputedStyle(document.getElementById('profile-name')).color,
    beside: [
      document.querySelector('.profile-name-tag'),
      document.getElementById('profile-name-hint')
    ]
      .filter(Boolean)
      .map((el) => window.getComputedStyle(el).color),
    chipTag: [...document.querySelectorAll('.side__me-meta')].every((el) =>
      el.hasAttribute('data-privacy-words')
    ),
    looks: look ? window.getComputedStyle(look).visibility : null,
    samples: {
      hidden: !!sample && sample.hasAttribute('data-privacy-words'),
      named: samples.textContent.includes(name)
    },
    leak: hero.textContent.includes(name) || samples.textContent.includes(name)
  }
}

function tilesOf(mine, his) {
  const probe = document.createElement('span')
  probe.style.color = 'var(--danger)'
  document.body.append(probe)
  const red = window.getComputedStyle(probe).color
  probe.remove()
  const one = (tile, name) => {
    const words = tile?.querySelector('.call__name-text')
    return {
      text: words?.textContent || '',
      named: !!words && words.textContent.includes(name),
      hidden: !!words && words.hasAttribute('data-privacy-words'),
      blurred: !!words && /blur\((?!0px)/.test(window.getComputedStyle(words).filter)
    }
  }
  const me = document.querySelector('#pane .call__tile.is-me')
  const icon = me?.querySelector('.call__name > svg.call__muted')
  const style = icon ? window.getComputedStyle(icon) : null
  const box = icon?.getBoundingClientRect()
  const photo = me?.querySelector('.avatar--photo > .avatar__photo')
  const stage = [...document.querySelectorAll('#pane .call__tile[data-tile^="person:"]')]
  return {
    mine: {
      ...one(me, mine),
      icon: {
        there: !!icon && !icon.closest('.privacy-decoy, [data-privacy-words]'),
        sharp:
          !!style &&
          style.filter === 'none' &&
          window.getComputedStyle(icon.parentElement).filter === 'none',
        red: !!style && style.color === red,
        width: box ? Math.round(box.width) : 0,
        height: box ? Math.round(box.height) : 0,
        label: icon?.getAttribute('aria-label')
      },
      photo: photo ? window.getComputedStyle(photo).visibility : null,
      glow:
        !!me &&
        /radial-gradient/.test(window.getComputedStyle(me.querySelector('.avatar')).backgroundImage)
    },
    his: one(document.querySelector('#pane .call__tile[data-tile^="person:"]:not(.is-me)'), his),
    leak: stage.some((tile) => tile.textContent.includes(mine) || tile.textContent.includes(his))
  }
}

module.exports = {
  blurred,
  isShown,
  isBlurred,
  boxes,
  faces,
  startProbe,
  stopProbe,
  cardOf,
  profileOf,
  tilesOf
}
