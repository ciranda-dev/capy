// Profile: your identity card. The hero is you as your rooms see you (avatar in your look,
// name#tag, status); below it you pick a look, change your name and status, see the result drawn
// with the chat's own message and member styles, and find your key and backup. Save publishes the
// profile to every room (set-profile). A photo is cut to a square and made a small WebP here, in
// the window: the worker checks it again and signs it into the profile, and every room shows it in
// place of the letter.
import * as bus from '../../bus.js'
import * as settings from '../../settings.js'
import { getMe, onMe, tagOf } from '../../me.js'
import { LOOKS } from '../../ui/avatar.js'
import { icon } from '../../ui/icons.js'
import { fitLabel } from '../../ui/fit.js'
import { squarePhoto, PICTURE_TYPES } from '../../ui/photo.js'
import { guardPane } from './dialog.js'
import { attempt, safely, textOf, within } from '../../safe.js'
import { t, clockLocale, arrowStep, liveWords } from '../../i18n.js'
import { TEXT } from '../../limits.js'
import { limitField } from '../../ui/limit.js'
import {
  el,
  append,
  hero,
  pill,
  panel,
  rows,
  row,
  button,
  copyButton,
  inkedAvatar,
  ago,
  backupCheckedAt
} from './ui.js'

export const id = 'profile'
export const label = () => t('Profile')
export const blurb = () => t('Name, look and status')
export const navIcon = 'user'
export const tone = 0

// the worker's numbers (limits.js): a nickname of 3 to 24 code points, a status of 80
const MIN_NAME = TEXT.nickname.min
const MAX_NAME = TEXT.nickname.max
const LOOK_NAMES = liveWords(() => [t('Lavender'), t('Mint'), t('Honey'), t('Sky'), t('Rose')])

export const render = guardPane(build)

function build(panelRoot, { open } = {}) {
  let me = null
  // photo: undefined (as saved), null (take it away) or { url, base64 } (a new one)
  let draft = { name: '', look: 0, status: '', photo: undefined }
  let photoError = null
  let check = { name: '', state: 'idle' } // idle | checking | available | short | long
  let saving = false
  let saved = false
  let saveError = null
  let checkTimer = null

  // Hero: you, as your rooms see you
  const lead = el('span', 'profile-hero__avatar')
  const top = hero({ eyebrow: t('Profile'), title: [], lede: '', lead })
  top.head.classList.add('profile-hero')
  const status = top.copy.querySelector('.set-hero__lede')

  // Your look
  const looks = el('div', 'profile-looks')
  looks.setAttribute('role', 'radiogroup')
  looks.setAttribute('aria-label', t('Your look'))
  const lookButtons = LOOKS.map((_, index) => {
    const option = el('button', 'profile-look')
    option.type = 'button'
    option.setAttribute('role', 'radio')
    option.setAttribute('aria-label', LOOK_NAMES[index])
    option.style.setProperty('--look', `var(--look-${index})`)
    option.dataset.look = String(index)
    option.addEventListener('click', () => pickLook(index))
    option.addEventListener('keydown', (event) => {
      const step = arrowStep(event.key) || { ArrowDown: 1, ArrowUp: -1 }[event.key]
      if (!step) return
      event.preventDefault()
      const next = (index + step + LOOKS.length) % LOOKS.length
      pickLook(next)
      lookButtons[next].focus()
    })
    looks.append(option)
    return option
  })
  // The buttons keep the width of their longest label, so nothing beside them moves
  const uploadLabel = fitLabel([t('Upload a photo'), t('Change photo')])
  const upload = button('', 'btn')
  upload.append(icon('upload'), uploadLabel.element)
  const removePhoto = button(t('Remove photo'), 'btn btn--quiet')
  const picker = el('input')
  picker.type = 'file'
  picker.accept = PICTURE_TYPES
  picker.hidden = true
  picker.className = 'profile-photo-input'
  upload.addEventListener('click', () => picker.click())
  picker.addEventListener(
    'change',
    safely(async () => {
      const file = picker.files[0]
      picker.value = ''
      if (!file) return
      try {
        draft = { ...draft, photo: await squarePhoto(file) }
        photoError = null
      } catch (err) {
        photoError = textOf(err?.message, 300) || t('Something went wrong. Try again.')
      }
      saveError = null
      paint()
    })
  )
  removePhoto.addEventListener('click', () => {
    draft = { ...draft, photo: null }
    photoError = null
    saveError = null
    paint()
  })
  const photoRow = row({
    icon: 'upload',
    tone: 3,
    title: t('A photo instead'),
    description: t('Any picture, cut to a small square here. Your rooms see it, nobody else.'),
    actions: [removePhoto, upload]
  })
  const photoSub = photoRow.querySelector('.set-item__sub')
  const lookPanel = panel(
    { title: t('Your look'), description: t('The colour next to your name, in every room.') },
    looks,
    rows(photoRow),
    picker
  )
  const lookSub = lookPanel.querySelector('.set-card__desc')

  // Name and status
  const nameLabel = el('label', 'input-label', t('Nickname'))
  nameLabel.htmlFor = 'profile-name'
  const nameBox = el('div', 'input input--lg')
  const nameInput = el('input', 'input__control')
  nameInput.id = 'profile-name'
  nameInput.autocomplete = 'off'
  nameInput.spellcheck = false
  const nameTag = el('span', 'input__suffix mono profile-name-tag')
  nameBox.append(nameInput, nameTag)
  const nameHint = el('p', 'input-hint')
  nameHint.id = 'profile-name-hint'
  nameHint.setAttribute('aria-live', 'polite')
  nameInput.setAttribute('aria-describedby', 'profile-name-hint')
  // what is left near its 24, and how much is over past it, on a line of its own (the hint above it
  // names your #tag, which the test release doesn't show)
  const nameLimit = el('span')
  const nameHeld = limitField(nameInput, TEXT.nickname, nameLimit)

  const statusLabel = el('label', 'input-label', t('Status'))
  statusLabel.htmlFor = 'profile-status'
  const statusBox = el('div', 'input')
  const statusInput = el('input', 'input__control')
  statusInput.id = 'profile-status'
  statusInput.placeholder = t('What are you up to?')
  statusInput.autocomplete = 'off'
  statusBox.append(statusInput)
  // what is left near its 80, and how much is over past it, on its own line under the box
  const statusLimit = el('span')
  const statusHeld = limitField(statusInput, TEXT.status, statusLimit)

  const namePanel = panel(
    {
      title: t('Name and status'),
      description: t('Names don’t have to be unique: the #tag tells two people apart.')
    },
    append(el('div', 'set-field'), nameLabel, nameBox, nameHint, nameLimit),
    append(el('div', 'set-field'), statusLabel, statusBox, statusLimit)
  )
  namePanel.classList.add('profile-namecard')

  nameInput.addEventListener('input', () => {
    draft = { ...draft, name: nameInput.value }
    saveError = null
    scheduleCheck()
    paint()
  })
  statusInput.addEventListener('input', () => {
    draft = { ...draft, status: statusInput.value }
    saveError = null
    paint()
  })

  // How your rooms see you, drawn with the chat's own styles
  const message = el('ol', 'profile-sample profile-sample--chat')
  const member = el('div', 'profile-sample profile-sample--members')
  const previewPanel = panel(
    {
      title: t('How your rooms see you'),
      description: t('Updates as you edit. Nothing changes for others until you save.'),
      tone: 'accent'
    },
    append(
      el('div', 'profile-samples'),
      append(
        el('div', 'profile-samples__col'),
        el('p', 'profile-samples__label', t('In a room')),
        message
      ),
      append(
        el('div', 'profile-samples__col'),
        el('p', 'profile-samples__label', t('In the member list')),
        member
      )
    )
  )

  // Your key and your backup
  const keyText = el('code', 'profile-key mono')
  const backupState = el('span')
  const backupLabel = fitLabel([t('Back up'), t('See words')])
  const backupButton = button('', 'btn')
  backupButton.append(backupLabel.element)
  backupButton.addEventListener('click', () => open('recovery'))
  const backupRow = row({
    icon: 'key',
    tone: 2,
    title: t('Your 24 words are your account'),
    description: '',
    badges: [backupState],
    actions: [backupButton]
  })
  const keyPanel = panel(
    {
      title: t('Your key'),
      description: t('Your identity on Capy. Others check every message you send against it.'),
      aside: copyButton(() => (me ? me.key : ''), {
        label: t('Copy your key')
      })
    },
    keyText,
    rows(backupRow)
  )
  // The key and its Copy stay out of the test release's screens (css/simple.css)
  keyPanel.classList.add('profile-keycard')
  const backupSub = backupRow.querySelector('.set-item__sub') || el('div', 'set-item__sub')
  if (!backupSub.parentNode) backupRow.querySelector('.set-item__info').append(backupSub)

  // Save bar, pinned to the bottom while there are changes
  const bar = el('div', 'profile-bar')
  bar.setAttribute('role', 'region')
  bar.setAttribute('aria-label', t('Unsaved changes'))
  const barText = el('p', 'profile-bar__text')
  const discard = button(t('Discard'), 'btn btn--quiet')
  const saveLabel = fitLabel([t('Save changes'), t('Saving…')])
  const save = button('', 'btn btn--primary')
  save.append(saveLabel.element)
  bar.append(barText, discard, save)
  discard.addEventListener('click', () => {
    saveError = null
    reset()
    paint()
  })
  save.addEventListener('click', safely(submit))
  panelRoot.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.matches('.input__control') && canSave()) {
      safely(submit)()
    }
  })

  panelRoot.append(top.head, lookPanel, namePanel, previewPanel, keyPanel, bar)

  bus.on('name-check', (result) => {
    if (!result || typeof result.name !== 'string' || result.name !== draft.name.trim()) return
    // Only the length is checked: names needn't be unique, the #tag tells people apart
    const problem = result.reason === 'short' || result.reason === 'long' ? result.reason : null
    check = { name: result.name, state: problem || 'available' }
    paint()
  })

  onMe((raw) => {
    if (!raw) return
    const next = cleanMe(raw)
    // keep an edit in progress, unless it was for another identity (log out, log in)
    const keep = isDirty() && !saving && me && me.key === next.key
    me = next
    if (!keep) reset()
    paint()
  })
  settings.onChange(
    'backupChecked',
    safely(() => paint())
  )

  function pickLook(index) {
    draft = { ...draft, look: index }
    saveError = null
    paint()
  }

  function reset() {
    const known = getMe()
    me = known ? cleanMe(known) : me
    if (!me) return
    draft = { name: me.name || '', look: me.look || 0, status: me.status || '', photo: undefined }
    photoError = null
    check = { name: draft.name, state: 'idle' }
    nameInput.value = draft.name
    statusInput.value = draft.status
  }

  function isDirty() {
    if (!me) return false
    return (
      draft.name.trim() !== (me.name || '') ||
      draft.look !== (me.look || 0) ||
      draft.status.trim() !== (me.status || '') ||
      photoChanged()
    )
  }

  // A new photo, or the saved one taken away
  function photoChanged() {
    if (draft.photo === undefined) return false
    return draft.photo === null ? !!me.photo : true
  }

  // The photo to show: the new one, none, or the saved one
  function photoUrl() {
    if (draft.photo === undefined) return me?.photo || null
    return draft.photo ? draft.photo.url : null
  }

  function nameState() {
    const name = draft.name.trim()
    if (me && name === (me.name || '')) return 'yours'
    if ([...name].length < MIN_NAME) return 'short'
    if ([...name].length > MAX_NAME) return 'long'
    if (check.name === name) return check.state
    return 'checking'
  }

  function canSave() {
    const state = nameState()
    const fits = statusHeld.ok()
    return isDirty() && !saving && fits && (state === 'yours' || state === 'available')
  }

  function scheduleCheck() {
    clearTimeout(checkTimer)
    const name = draft.name.trim()
    const length = [...name].length
    if ((me && name === (me.name || '')) || length < MIN_NAME || length > MAX_NAME) return
    checkTimer = setTimeout(
      safely(() => bus.send('check-name', { name })),
      250
    )
  }

  async function submit() {
    if (!canSave()) return
    saving = true
    paint()
    const done = Promise.race([
      bus.once('identity', (message) => message.state === 'ready'),
      bus.once('error', (message) => message.request === 'set-profile')
    ])
    const change = {
      name: draft.name.trim(),
      look: draft.look,
      status: draft.status.trim()
    }
    if (photoChanged()) change.photo = draft.photo ? draft.photo.base64 : null
    bus.send('set-profile', change)
    // A save the worker never answers does not leave the bar saving for ever: after 20 s it says
    // so, and Save works again
    const result = await within(done, 20000, 'no answer').catch(() => ({
      type: 'error',
      message: 'Something went wrong. Try again.'
    }))
    saving = false
    if (result?.type === 'error') {
      saveError = textOf(result.message, 300) || 'Something went wrong. Try again.'
      paint()
      return
    }
    reset()
    saved = true
    paint()
    setTimeout(() => {
      saved = false
      paint()
    }, 1800)
  }

  function paint() {
    attempt(draw, null)
  }

  function draw() {
    if (!me) {
      panelRoot.classList.add('profile--waiting')
      return
    }
    panelRoot.classList.remove('profile--waiting')
    const tag = me.tag || tagOf(me.key)
    const name = draft.name.trim() || me.name || t('You')
    const statusText = draft.status.trim()
    const checkedAt = backupCheckedAt(me.key)
    const version = window.bridge.pkg?.().version

    top.metaRow.replaceChildren()
    const photo = photoUrl()
    // drawn again only when it changed, so a focused avatar keeps its focus
    const face = [photo, name, draft.look].join('\n')
    if (lead.dataset.face !== face) {
      lead.dataset.face = face
      lead.replaceChildren(
        inkedAvatar({ who: me.key, photo, name, look: draft.look, size: 104, zoom: true })
      )
    }
    removePhoto.hidden = !photo
    uploadLabel.show(photo ? t('Change photo') : t('Upload a photo'))
    if (photoSub) {
      photoSub.textContent =
        photoError ||
        (photo
          ? t('Your rooms see this photo instead of the letter.')
          : t('Any picture, cut to a small square here. Your rooms see it, nobody else.'))
      photoSub.classList.toggle('set-item__sub--error', Boolean(photoError))
    }
    top.heading.replaceChildren(
      el('span', 'profile-hero__name', name),
      el('span', 'profile-hero__tag mono', '#' + tag)
    )
    status.textContent = statusText || t('No status yet')
    status.classList.toggle('profile-hero__status--empty', !statusText)
    append(
      top.metaRow,
      keyPill(me.key),
      checkedAt
        ? pill(t('Backup tested {time}', { time: ago(checkedAt) }), 'ok')
        : pill(t('Backup not tested on this device'), 'warm'),
      version ? pill('v' + version, '', { mono: true }) : null
    )

    // looks: your letter on each colour or, with a photo, the photo inside a ring of it, as
    // your rooms will see it
    lookSub.textContent = photo
      ? t('The colour of your name and around your photo, in every room.')
      : t('The colour next to your name, in every room.')
    lookButtons.forEach((option, index) => {
      const selected = index === draft.look
      if (photo) {
        const img = option.querySelector('.profile-look__photo') || el('img', 'profile-look__photo')
        img.alt = ''
        img.draggable = false
        if (img.getAttribute('src') !== photo) img.src = photo
        option.replaceChildren(img)
      } else {
        option.textContent = [...name.trim()][0]?.toUpperCase() || '?'
      }
      option.setAttribute('aria-checked', String(selected))
      option.tabIndex = selected ? 0 : -1
    })

    nameTag.textContent = '#' + tag
    const state = nameState()
    const hint = {
      yours: [t('Others see {name}#{tag}', { name, tag }), ''],
      checking: [t('Checking…'), ''],
      idle: [t('Checking…'), ''],
      available: [t('Others see {name}#{tag}', { name: draft.name.trim(), tag }), ''],
      short: [t('At least 3 characters.'), 'error'],
      long: ['', 'error'] // the line under it says by how much (nameHeld)
    }[state]
    nameHint.textContent = hint[0]
    // (the test release shows this line only when it is an error, css/simple.css)
    nameHint.className = 'input-hint' + (hint[1] ? ' is-invalid' : '')
    nameBox.classList.toggle('is-invalid', hint[1] === 'error')
    nameInput.setAttribute('aria-invalid', String(hint[1] === 'error'))
    nameHeld.paint()
    statusHeld.paint()

    // preview, with the chat's group/bubble and member classes
    const nameLine = el('span', 'group__name')
    nameLine.dataset.look = String(draft.look)
    nameLine.append(name, el('span', 'group__tag mono', '#' + tag))
    const bubble = el('div', 'bubble')
    // no message you never sent: the bubble says what it is
    bubble.append(t('Your messages look like this.'), el('span', 'bubble__time', clock()))
    const stack = append(el('div', 'group__stack'), nameLine, bubble)
    message.replaceChildren(
      append(
        el('li', 'group'),
        inkedAvatar({ photo, name, look: draft.look, size: 32, zoom: true, who: me.key }),
        stack
      )
    )
    // what the people connected to you see: your online status as you set it (Privacy)
    const shown = attempt(() => settings.privacy().online !== false, true)
    const memberName = el('span', 'member__name')
    memberName.append(
      name,
      el('span', 'member__tag mono', '#' + tag),
      el('span', 'member__you', t('you'))
    )
    member.replaceChildren(
      append(
        el('div', 'member'),
        inkedAvatar({
          photo,
          name,
          look: draft.look,
          size: 36,
          online: shown,
          zoom: true,
          who: me.key
        }),
        append(
          el('div', 'member__text'),
          memberName,
          el(
            'span',
            'member__status',
            statusText || (shown ? t('Online') : t('Not connected to you'))
          )
        )
      )
    )

    keyText.textContent = (me.key || '').match(/.{1,8}/g)?.join(' ') || ''
    backupState.replaceChildren(
      checkedAt ? pill(t('Checked'), 'ok') : pill(t('Not checked'), 'warm')
    )
    backupSub.textContent = checkedAt
      ? t('You tested your words {time}.', { time: ago(checkedAt) })
      : t('Write them on paper and test them, so you never lose this identity.')
    backupLabel.show(checkedAt ? t('See words') : t('Back up'))

    bar.classList.toggle('profile-bar--open', isDirty() || saving || saved)
    bar.classList.toggle('profile-bar--saved', saved)
    barText.classList.toggle('profile-bar__text--error', Boolean(saveError))
    barText.textContent = saved
      ? t('Saved. Your rooms see the new profile.')
      : saveError
        ? t("Couldn't save: {reason}", { reason: t(saveError) })
        : t('Unsaved changes')
    save.hidden = discard.hidden = saved
    save.disabled = !canSave()
    saveLabel.show(saving ? t('Saving…') : t('Save changes'))
    discard.disabled = saving
  }

  return {
    show() {
      if (!isDirty()) reset()
      paint()
    }
  }
}

function clock() {
  return new Date().toLocaleTimeString(clockLocale, { hour: '2-digit', minute: '2-digit' })
}

// The key, shortened; out of the test release's screens with the #tag (css/simple.css)
function keyPill(key) {
  const element = pill(key.slice(0, 8) + '…' + key.slice(-4), '', { mono: true })
  element.classList.add('profile-key-pill')
  return element
}

// Who the worker says you are, every field as the type it should be (a name that is a number, a
// look that is not one of the five, a key that is not text), so the screen draws it as it would
// any other
function cleanMe(raw) {
  return {
    ...raw,
    key: textOf(raw.key, 200),
    tag: textOf(raw.tag, 20),
    name: textOf(raw.name, 100),
    status: textOf(raw.status, 200),
    look: Number.isInteger(raw.look) && raw.look >= 0 && raw.look < LOOKS.length ? raw.look : 0,
    photo: typeof raw.photo === 'string' && raw.photo ? raw.photo : null
  }
}
