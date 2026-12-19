// Your words didn't open on this computer. The worker keeps the 24 words sealed by this
// computer's keychain (capy-worker's words.js, answered by main with Electron's safeStorage,
// electron/seal.js), and at this start the keychain didn't open them (its item gone or reset, a
// keyring left locked, a Mac's keychain prompt left unanswered), so nobody is signed in: the
// identity says wordsLocked. This card takes the first screen's place and says so plainly, with
// Try again (the keychain may answer now: open-words), Recovery with the 24 words, which seals
// them here again, and a new identity. No Link to my account: the words sealed here would still
// be this computer's at its next start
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
import { choiceRow } from './link.js'
import { languagePicker } from './language.js'

export function lockedStep(ctx) {
  const line = hintLine({ 'aria-live': 'polite' })
  const label = fitLabel([t('Try again'), t('Trying…')])
  const again = primaryButton(label.element, () => tryAgain())
  const recovery = choiceRow({
    name: 'key',
    title: t('Recovery'),
    detail: t('Type your 24 words, or open their saved file. Capy seals them here again.'),
    usual: true,
    onclick: () => ctx.startLockedRecovery()
  })
  let trying = false

  async function tryAgain() {
    if (trying) return
    trying = true
    again.disabled = true
    label.show(t('Trying…'))
    hintTone(line, '')
    line.textContent = ''
    const result = await ctx.openWords()
    trying = false
    if (!again.isConnected) return // signed in: on to the rooms
    again.disabled = false
    label.show(t('Try again'))
    if (result.still) {
      hintTone(line, 'error')
      line.textContent = t('The keychain still didn’t open them. Use Recovery with your 24 words.')
      ctx.panel.react('oops')
    }
  }

  return {
    say: t('I couldn’t open your words on this computer. Type them and you’re back in.'),
    focus: again,
    element: h(
      'div',
      { class: 'ob-first' },
      card({
        head: stepper(t('Sign in · Your words')),
        title: t('Your words didn’t open on this computer'),
        subtitle: t(
          'Capy keeps your 24 words sealed by this computer’s keychain, and this time it didn’t open them. Type your 24 words to sign in again: your rooms come back with them.'
        ),
        body: [h('div', { class: 'ob-choices' }, recovery), line],
        actions: actions({
          extras: [secondaryButton(t('Create a new identity'), () => ctx.startCreate())],
          primary: again
        })
      }),
      languagePicker()
    )
  }
}
