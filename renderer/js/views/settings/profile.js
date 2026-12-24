import * as bus from '../../bus.js'
import * as settings from '../../settings.js'
import * as ai from '../../ai.js'
import { getMe, onMe, tagOf } from '../../me.js'
import { LOOKS } from '../../ui/avatar.js'
import { icon } from '../../ui/icons.js'
import { fitLabel } from '../../ui/fit.js'
import { squarePhoto, PICTURE_TYPES } from '../../ui/photo.js'
import { guardPane } from './dialog.js'
import { editWithAi, fitText } from './photo-ai.js'
import { attempt, safely, textOf, within } from '../../safe.js'
import { t, clockLocale, arrowStep, liveWords } from '../../i18n.js'
import { TEXT } from '../../limits.js'
import { limitField } from '../../ui/limit.js'
import { openStatus } from '../chat/status.js'
import { untilLabel } from '../../status.js'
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

// longer than the worker's own 3-minute wait for QVAC, which starts once its fit queue is free
const FIT_WAIT = 4 * 60 * 1000
const MIN_NAME = TEXT.nickname.min
const MAX_NAME = TEXT.nickname.max
const LOOK_NAMES = liveWords(() => [t('Lavender'), t('Mint'), t('Honey'), t('Sky'), t('Rose')])

export const render = guardPane(build)

function build(panelRoot, { open } = {}) {
  let me = null
  let draft = { name: '', look: 0, photo: undefined }
  let photoError = null
  let check = { name: '', state: 'idle' }
  let saving = false
  let saved = false
  let saveError = null
  let checkTimer = null
  let aiFit = null

  const lead = el('span', 'profile-hero__avatar')
  const top = hero({ eyebrow: t('Profile'), title: [], lede: '', lead })
  top.head.classList.add('profile-hero')
  const status = top.copy.querySelector('.set-hero__lede')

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
  const aiButton = button('', 'btn')
  aiButton.append(icon('sparkle'), t('Edit with AI'))
  aiButton.addEventListener(
    'click',
    safely(async () => {
      const photo = photoUrl()
      if (!photo) return
      const made = await editWithAi({ photo, size: aiFit.size, cached: aiFit.cached })
      askAi()
      if (!made) return
      draft = { ...draft, photo: made }
      photoError = null
      saveError = null
      paint()
    })
  )
  const aiRow = row({
    icon: 'sparkle',
    tone: 1,
    title: t('Edit with AI'),
    description: fitText(null),
    actions: [aiButton]
  })
  const aiSub = aiRow.querySelector('.set-item__sub')
  const lookPanel = panel(
    { title: t('Your look'), description: t('The colour next to your name, in every room.') },
    looks,
    rows(photoRow, aiRow),
    picker
  )
  const lookSub = lookPanel.querySelector('.set-card__desc')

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
  const nameLimit = el('span')
  const nameHeld = limitField(nameInput, TEXT.nickname, nameLimit)

  const statusLine = el('span', 'profile-status__text')
  statusLine.dir = 'auto'
  const statusUntil = el('span', 'profile-status__until')
  const statusButton = button(t('Set a status'), 'btn')
  statusButton.addEventListener('click', () => openStatus())

  const namePanel = panel(
    {
      title: t('Name and status'),
      description: t('Names don’t have to be unique: the #tag tells two people apart.')
    },
    append(el('div', 'set-field'), nameLabel, nameBox, nameHint, nameLimit),
    append(
      el('div', 'set-field'),
      el('span', 'input-label', t('Status')),
      append(
        el('div', 'profile-status'),
        append(el('span', 'profile-status__copy'), statusLine, statusUntil),
        statusButton
      )
    )
  )
  namePanel.classList.add('profile-namecard')

  nameInput.addEventListener('input', () => {
    draft = { ...draft, name: nameInput.value }
    saveError = null
    scheduleCheck()
    paint()
  })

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
  keyPanel.classList.add('profile-keycard')
  const backupSub = backupRow.querySelector('.set-item__sub') || el('div', 'set-item__sub')
  if (!backupSub.parentNode) backupRow.querySelector('.set-item__info').append(backupSub)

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
    const problem = result.reason === 'short' || result.reason === 'long' ? result.reason : null
    check = { name: result.name, state: problem || 'available' }
    paint()
  })

  onMe((raw) => {
    if (!raw) return
    const next = cleanMe(raw)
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
    draft = { name: me.name || '', look: me.look || 0, photo: undefined }
    photoError = null
    check = { name: draft.name, state: 'idle' }
    nameInput.value = draft.name
  }

  function isDirty() {
    if (!me) return false
    return draft.name.trim() !== (me.name || '') || draft.look !== (me.look || 0) || photoChanged()
  }

  function liveStatus() {
    return me.clears > 0 && me.clears <= Date.now() ? '' : me.status || ''
  }

  function photoChanged() {
    if (draft.photo === undefined) return false
    return draft.photo === null ? !!me.photo : true
  }

  function photoUrl() {
    if (draft.photo === undefined) return me?.photo || null
    return draft.photo ? draft.photo.url : null
  }

  function askAi() {
    aiFit ??= { verdict: 'checking' }
    within(ai.photoFit(), FIT_WAIT, 'The AI stopped answering.')
      .then(
        (answer) => (aiFit = answer),
        (err) => {
          console.error('photo fit:', err?.message)
          if (aiFit.verdict === 'checking') aiFit = { verdict: 'unknown' }
        }
      )
      .finally(paint)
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
    return isDirty() && !saving && (state === 'yours' || state === 'available')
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
      status: liveStatus()
    }
    if (photoChanged()) change.photo = draft.photo ? draft.photo.base64 : null
    bus.send('set-profile', change)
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
    const statusText = liveStatus()
    const checkedAt = backupCheckedAt(me.key)
    const version = window.bridge.pkg?.().version

    top.metaRow.replaceChildren()
    const photo = photoUrl()
    const face = [photo, name, draft.look].join('\n')
    if (lead.dataset.face !== face) {
      lead.dataset.face = face
      lead.replaceChildren(
        inkedAvatar({ who: me.key, photo, name, look: draft.look, size: 104, zoom: true })
      )
    }
    removePhoto.hidden = !photo
    if (photo && aiFit === null) askAi()
    aiRow.hidden = !photo || aiFit?.verdict === 'unavailable'
    aiButton.hidden = aiFit?.verdict !== 'fits'
    aiSub.textContent = fitText(aiFit)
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
      long: ['', 'error']
    }[state]
    nameHint.textContent = hint[0]
    nameHint.className = 'input-hint' + (hint[1] ? ' is-invalid' : '')
    nameBox.classList.toggle('is-invalid', hint[1] === 'error')
    nameInput.setAttribute('aria-invalid', String(hint[1] === 'error'))
    nameHeld.paint()
    statusLine.textContent = statusText || t('No status yet')
    statusLine.classList.toggle('profile-status__text--empty', !statusText)
    statusUntil.textContent = me.clears > Date.now() ? untilLabel(me.clears) : ''

    const nameLine = el('span', 'group__name')
    nameLine.dataset.look = String(draft.look)
    nameLine.append(name, el('span', 'group__tag mono', '#' + tag))
    const bubble = el('div', 'bubble')
    bubble.append(t('Your messages look like this.'), el('span', 'bubble__time', clock()))
    const stack = append(el('div', 'group__stack'), nameLine, bubble)
    message.replaceChildren(
      append(
        el('li', 'group'),
        inkedAvatar({ photo, name, look: draft.look, size: 32, zoom: true, who: me.key }),
        stack
      )
    )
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
      if (aiFit && aiFit.verdict !== 'fits' && aiFit.verdict !== 'checking') askAi()
      paint()
    }
  }
}

function clock() {
  return new Date().toLocaleTimeString(clockLocale, { hour: '2-digit', minute: '2-digit' })
}

function keyPill(key) {
  const element = pill(key.slice(0, 8) + '…' + key.slice(-4), '', { mono: true })
  element.classList.add('profile-key-pill')
  return element
}

function cleanMe(raw) {
  return {
    ...raw,
    key: textOf(raw.key, 200),
    tag: textOf(raw.tag, 20),
    name: textOf(raw.name, 100),
    status: textOf(raw.status, 200),
    clears: Number.isSafeInteger(raw.clears) ? raw.clears : 0,
    look: Number.isInteger(raw.look) && raw.look >= 0 && raw.look < LOOKS.length ? raw.look : 0,
    photo: typeof raw.photo === 'string' && raw.photo ? raw.photo : null
  }
}
