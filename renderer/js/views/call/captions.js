// Live captions over the call's stage. They come from the transcript: each person's own computer
// turns what they said into text a sentence at a time, so a caption shows a moment after each
// sentence, yours straight from your transcriber and the others' as their lines replicate. One line
// per speaker, the newest at the bottom, fading when they stop. With "Translate captions to" set
// (Settings → Notes & AI), the AI worker translates each line on this computer with QVAC, and the
// line said shows on hover. A line is someone else's words: text only, cut short, and only a few
// wait for a translation at once
import * as settings from '../../settings.js'
import * as ai from '../../ai.js'
import { avatar } from '../../ui/avatar.js'
import { t } from '../../i18n.js'
import { report, attempt, safely, each, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { aiNotice } from '../../ui/ai-notice.js'

const SPEAKERS = 3 // lines on screen at once, one per person
const SHOW_FOR = 8000 // ms a line stays after its sentence
const MAX_CHARS = 280 // of a line on screen: a longer one shows its end, the latest words
const MAX_SAID = 1000 // of a line sent to be translated, as the AI worker takes
const TRANSLATING = 4 // lines waiting for a translation at once; more show as said
const LANGS = new Set(ai.CAPTION_LANGUAGES.map((language) => language.id))

// who(key): { name, tag, look, me }
export function createCaptions({ who }) {
  const element = el('div', 'call-captions')
  element.setAttribute('aria-live', 'polite')
  element.setAttribute('aria-label', t('Captions'))
  const lines = new Map() // identity key -> { id, key, text, said, at, timer }
  let on = false
  let waiting = 0

  function setOn(next) {
    on = next === true
    element.hidden = !on
    if (!on) clear()
    draw()
  }

  // A finished sentence: { key, id, text, lang }; id tells one sentence of theirs from another
  function add(sentence) {
    // (a sentence that isn't one, or whose drawing fails, is reported and the captions go on)
    attempt(() => put(sentence))
  }

  function put({ key, id, text, lang = '' } = {}) {
    if (!on || typeof text !== 'string' || typeof key !== 'string' || !key) return
    const said = text.trim().slice(0, MAX_SAID)
    if (!said) return
    const before = lines.get(key)
    if (before?.id === id) return
    if (before) clearTimeout(before.timer)
    const line = { id, key, text: said, said, at: Date.now(), timer: null, translated: false }
    line.timer = setTimeout(
      safely(() => fade(key, id)),
      SHOW_FOR
    )
    lines.set(key, line)
    draw()
    translate(line, lang)
  }

  function translate(line, lang) {
    const to = settings.get('captionLanguage')
    if (!to || to === 'off' || waiting >= TRANSLATING) return
    if (ai.strained()) return // shown as said while the call struggles
    waiting++
    let sent = null
    try {
      sent = ai.translate(line.said, { from: LANGS.has(lang) ? lang : '', to })
    } catch (err) {
      waiting--
      report(err)
      return // shown as said
    }
    Promise.resolve(sent)
      .then(
        safely((result) => {
          if (lines.get(line.key) !== line || !result || result.via === null || !result.text) return
          line.text = textOf(result.text, MAX_SAID)
          line.translated = true
          draw()
        })
      )
      .catch(report) // shown as said
      .finally(() => {
        waiting--
      })
  }

  function fade(key, id) {
    const line = lines.get(key)
    if (line?.id !== id) return
    const row = element.querySelector(`[data-caption="${window.CSS.escape(key)}"]`)
    if (!row) {
      lines.delete(key)
      return
    }
    row.classList.add('is-leaving')
    line.timer = setTimeout(
      safely(() => {
        if (lines.get(key) !== line) return
        lines.delete(key)
        draw()
      }),
      400
    )
  }

  function clear() {
    for (const line of lines.values()) clearTimeout(line.timer)
    lines.clear()
  }

  function draw() {
    try {
      drawLines()
    } catch (err) {
      // Captions are a convenience: when they can't be drawn the stage just has none
      report(err)
      element.replaceChildren()
    }
  }

  function drawLines() {
    element.replaceChildren()
    if (!on) return
    const shown = [...lines.values()].sort((a, b) => a.at - b.at).slice(-SPEAKERS)
    if (shown.length === 0) {
      element.append(
        el('p', 'call-captions__hint', t('Captions follow each sentence, a moment after it’s said'))
      )
      return
    }
    element.append(
      ...each(
        shown,
        (line) => {
          const person = who(line.key) || {}
          const label =
            textOf(person.name, 80) || '#' + (textOf(person.tag, 16) || line.key.slice(0, 4))
          const name = person.me === true ? t('{name} (you)', { name: label }) : label
          const row = el('div', 'call-caption' + (line.translated ? ' is-translated' : ''))
          row.dataset.caption = line.key
          const words = el('div', 'call-caption__words')
          const text = el('p', 'call-caption__text')
          // the privacy screen hides the words and who said them
          text.append(
            el('b', 'call-caption__who', name),
            el('span', 'call-caption__speech', latest(line.text))
          )
          words.append(text)
          // Translated: what was said shows on hover
          if (line.translated) {
            row.title = t('Said: {text}', { text: line.said })
            words.append(el('p', 'call-caption__said', latest(line.said)))
          }
          const face = avatar({
            key: line.key,
            name: textOf(person.name, 80) || textOf(person.tag, 16),
            look:
              Number.isInteger(person.look) && person.look >= 0 && person.look < 10
                ? person.look
                : 0,
            size: 28
          })
          row.append(face, words)
          return row
        },
        () => brokenItem('div', 'call-caption')
      )
    )
    if (shown.some((line) => line.translated)) element.append(aiNotice('call-captions__notice'))
  }

  setOn(false)
  return {
    element,
    setOn,
    add,
    // A new call: no lines from the last one
    reset() {
      attempt(() => {
        clear()
        draw()
      })
    }
  }
}

// A long line's end, from a word: the latest of what they said
function latest(text) {
  if (text.length <= MAX_CHARS) return text
  const end = text.slice(-MAX_CHARS)
  return '…' + end.slice(end.indexOf(' ') + 1)
}

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}
