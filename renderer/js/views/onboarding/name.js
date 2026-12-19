// Quest 4: a nickname and a look (the avatar colour). Names don't have to be unique, as in
// Keet: the #tag after the name comes from the identity key and tells two "ana"s apart.
// The worker checks only the length ({ type: 'check-name' }), with the same table as this field
// (limits.js, said before it's reached by ui/limit.js).
import * as bus from '../../bus.js'
import {
  h,
  card,
  actions,
  primaryButton,
  secondaryButton,
  quietButton,
  hintLine,
  hintTone
} from './dom.js'
import { LOOKS, initialOf } from '../../ui/avatar.js'
import { fitLabel } from '../../ui/fit.js'
import { t, phrase, liveWords } from '../../i18n.js'
import { TEXT, lengthOf, measure } from '../../limits.js'
import { limitField } from '../../ui/limit.js'

const MIN = TEXT.nickname.min
const MAX = TEXT.nickname.max

function localProblem(name) {
  const length = lengthOf(name.trim(), TEXT.nickname.count)
  if (length === 0) return 'empty'
  if (length < MIN) return 'short'
  if (measure(name.trim(), TEXT.nickname).over > 0) return 'long'
  return null
}

const PROBLEMS = liveWords(() => ({
  short: t('At least {count} characters.', { count: MIN }),
  long: t('{count} characters at most.', { count: MAX })
}))

// head: the card's stepper. tag: the identity's 4 characters, or null before the key exists
// (shown as #····). onSubmit({ name, look }) resolves with { error } when the worker refuses;
// onSkip, when given, adds a Skip that keeps the default name. submitLabel and busyLabel are
// functions that say their words (said again in the language now, after a switch)
export function nameStep(
  ctx,
  { head, tag, subtitle, submitLabel, busyLabel, onBack, onSubmit, onSkip }
) {
  const { state } = ctx
  const input = h('input', {
    id: 'ob-nick',
    class: 'input__control',
    type: 'text',
    autocomplete: 'off',
    spellcheck: 'false',
    value: state.name
  })
  const suffix = h(
    'span',
    {
      class: 'input__suffix ob-nick__tag' + (tag ? '' : ' is-pending'),
      title: tag ? t('From your key') : t('Comes from your key, made when you finish')
    },
    '#' + (tag || '····')
  )
  // The standard's large field, the #tag at its end
  const field = h('div', { class: 'input input--lg' }, input, suffix)
  const hint = hintLine({ id: 'ob-nick-hint', 'aria-live': 'polite' })
  const error = hintLine({ class: 'is-invalid', role: 'alert' })
  input.setAttribute('aria-describedby', 'ob-nick-hint')
  // What is left near the limit and how much is over past it, on a line of its own that is
  // there before it says anything; the field takes a little past the limit, so nothing is cut
  const line = h('span')
  const held = limitField(input, TEXT.nickname, line)

  const looks = LOOKS.map((look, i) =>
    h('button', {
      class: 'ob-look',
      type: 'button',
      'aria-label': t(look),
      style: `--look: var(--look-${i})`,
      onclick: () => {
        state.look = i
        paint()
      }
    })
  )
  // The button keeps the width of its longest label, so the row beside it doesn't move
  const submitText = fitLabel([submitLabel(), busyLabel()])
  const submit = primaryButton(submitText.element, () => send())

  let verdict = null // the worker's answer for the name in the field
  let busy = false
  let timer = null

  function problem() {
    const local = localProblem(state.name)
    if (local) return local
    if (verdict && verdict.name === state.name.trim() && PROBLEMS[verdict.reason]) {
      return verdict.reason
    }
    return null
  }

  function paint() {
    const initial = state.name.trim() ? initialOf(state.name) : ''
    looks.forEach((look, i) => {
      look.textContent = initial
      look.classList.toggle('is-on', state.look === i)
      look.setAttribute('aria-pressed', String(state.look === i))
    })
    const issue = problem()
    // (too long is said by the limit's line, under the field)
    const shown = issue && issue !== 'empty' && issue !== 'long' ? PROBLEMS[issue] : null
    const shownName = state.name.trim() || 'capy'
    field.classList.toggle('is-invalid', Boolean(shown) || !held.ok())
    hintTone(hint, shown ? 'error' : '')
    // (two sentences in one line: phrase() says them again after a switch)
    hint.textContent =
      shown ||
      phrase(
        () =>
          (tag ? t('Others see {name}#{tag}.', { name: shownName, tag }) + ' ' : '') +
          t('The 4 characters after # come from your key, so two people can both be {name}.', {
            name: shownName
          })
      )
    submit.disabled = busy || Boolean(issue) || !held.ok()
    submitText.show(busy ? busyLabel() : submitLabel())
  }

  input.addEventListener('input', () => {
    state.name = input.value
    error.textContent = ''
    paint()
    clearTimeout(timer)
    if (!localProblem(state.name)) {
      timer = setTimeout(() => bus.send('check-name', { name: state.name.trim() }), 250)
    }
  })
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !submit.disabled) send()
  })
  const offCheck = bus.on('name-check', (message) => {
    verdict = message
    paint()
  })

  async function send(skipped = false) {
    if (busy || (!skipped && (problem() || !held.ok()))) return
    busy = true
    error.textContent = ''
    paint()
    const name = skipped ? 'capy' : state.name.trim()
    const result = await (skipped ? onSkip : onSubmit)({ name, look: state.look })
    busy = false
    if (result && result.error) {
      error.textContent = result.error
      paint()
    }
  }

  paint()
  if (!localProblem(state.name)) bus.send('check-name', { name: state.name.trim() })
  return {
    focus: input,
    cleanup: () => {
      offCheck()
      clearTimeout(timer)
    },
    element: card({
      head,
      title: t('Pick a name and a look'),
      subtitle,
      body: [
        h('p', { class: 'ob-card__label' }, t('Look')),
        h('div', { class: 'ob-looks', role: 'group', 'aria-label': t('Look') }, looks),
        h(
          'div',
          { class: 'ob-field' },
          h('label', { class: 'ob-card__label', for: 'ob-nick' }, t('Nickname')),
          field,
          line,
          hint
        ),
        error
      ],
      actions: actions({
        aside: onSkip ? [quietButton(t('Skip'), () => send(true))] : [],
        back: onBack ? secondaryButton(t('Back'), onBack) : null,
        primary: submit
      })
    })
  }
}
