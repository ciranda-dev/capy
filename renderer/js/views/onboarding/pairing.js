// Restore, quest 2: the words are right, and this device has nothing of the account, so it looks for your other ones. One that's online lets it in by itself; then the rooms, messages and files come over. None of it is needed: the 24 words are the whole identity, so after a few seconds it goes on by itself as "Continue without my other devices" does, with whatever this device already has (nothing, if it's new here; its rooms, if another device removed it), and when one of your devices comes online later, its rooms join this one by themselves. A device without the words is linked from the one that keeps them (link.js).
import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { fitLabel } from '../../ui/fit.js'
import {
  h,
  card,
  stepper,
  actions,
  primaryButton,
  secondaryButton,
  hintLine,
  hintTone
} from './dom.js'

export const GO_ON_AFTER = 10000 // ms this device looks for your other ones before going on

export function pairing(ctx) {
  const feedback = hintLine({ 'aria-live': 'polite' })
  // The button keeps the width of its longest label, so the card's row doesn't move
  const goOnLabel = fitLabel([
    t('Continue without my other devices'),
    t('Opening your account here…')
  ])
  const goOn = primaryButton(goOnLabel.element, continueHere)

  const offError = bus.on('error', (message) => {
    if (message.request !== 'start-fresh') return
    ctx.state.fresh = false
    busy(false)
    hintTone(feedback, 'error')
    feedback.textContent = t(message.message || 'Something went wrong. Try again.')
  })

  function busy(on) {
    goOn.disabled = on
    goOnLabel.show(on ? t('Opening your account here…') : t('Continue without my other devices'))
  }

  // Nothing is lost: what this device has stays, and your other devices' rooms join later.
  // Pressed, or by itself once the search has had its few seconds
  const timer = setTimeout(continueHere, GO_ON_AFTER)
  function stopTimer() {
    clearTimeout(timer)
  }
  function continueHere() {
    stopTimer()
    if (goOn.disabled) return
    ctx.state.fresh = true
    busy(true)
    bus.send('start-fresh')
  }

  // The log out brings onboarding back, on the words (onboarding.js)
  function otherWords() {
    ctx.state.otherWords = true
    bus.send('logout')
  }

  return {
    say: t('Your words are right! I’m looking for your other devices, if you have any.'),
    cleanup() {
      stopTimer()
      offError()
    },
    element: card({
      head: stepper(t('Recovery · Your other devices'), { dots: ctx.dots() }),
      title: t('Looking for your other devices'),
      subtitle: t(
        'If Capy is open on another device with these words, it lets this one in by itself and your rooms, messages and files come over. You don’t need one: your 24 words are enough.'
      ),
      body: [
        h(
          'div',
          { class: 'ob-seek', 'aria-hidden': 'true' },
          h('span', { class: 'ob-seek__ring' }),
          h('span', { class: 'ob-seek__ring ob-seek__ring--late' }),
          h('span', { class: 'ob-seek__dot' })
        ),
        h('p', { class: 'ob-note' }, comeOver()),
        h('p', { class: 'ob-card__label' }, t('Only have this device?')),
        h(
          'p',
          { class: 'ob-note' },
          t(
            'In a few seconds Capy goes on here by itself, or continue now. Whatever this device already has stays.'
          )
        ),
        feedback
      ],
      actions: actions({
        back: secondaryButton(t('Use other words'), otherWords),
        primary: goOn
      })
    })
  }
}

// How your data comes over, now that sign-in asks for no code: here and once in the app
export function comeOver() {
  return t(
    'Your rooms and messages come over from your other devices. Open Capy on one of them, now or later: both need to be open at the same time.'
  )
}
