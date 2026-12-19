// the 24 words are all it ever takes. Ana signs up on her only device, makes a room and sends a
// message, logs out from Settings → Log out and types the same words again: she is straight back
// in, with no "Looking for your other devices" screen and no link code, and the room and the
// message are there (a log out keeps this device's copy of the account). Then her words on a new
// device (zed, a storage of its own) with no other device of hers online: it looks for a few
// seconds and goes on by itself, no button pressed, and once in, a quiet note says once how the
// rooms come over
const flows = require('../lib/flows')

const ROOM = (h) => `Relogin ${h.tag}`
const TEXT = 'Still here after logging out'
const REFUSED = 'Those words don’t open an identity. Check the order and the spelling.'

// Privacy first: the restore grid knows nothing of the word list. Two letters of a word stay two
// letters (no suggestion, nothing completed when the box is left), a made-up word turns no box red
// and nothing counts words "not in the word list": the line counts boxes with something in them. 24
// boxes, one of them made up, let Restore be pressed, and the one answer is the same sentence
// whatever was wrong, naming no box. Then Back, for the real words
async function restoreSaysNothingOfTheList(h, words) {
  await flows.toRecovery(h) // I already use Capy → Recovery → its warning
  const typed = await h.until(
    (list) => {
      const view = document.querySelector('#view-onboarding')
      const inputs = [...view.querySelectorAll('.ob-restore__cell input')]
      if (inputs.length !== 24) return null
      const type = (input, word) => {
        input.value = word
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }
      const look = () => ({
        marked: view.querySelectorAll(
          '.ob-restore__cell.is-ok, .ob-restore__cell.is-bad, .ob-restore__cell .is-invalid, .ob-restore__cell [aria-invalid="true"]'
        ).length,
        ghosts: view.querySelectorAll('.ob-ghost, .ob-ghost__typed').length,
        lone: [...view.querySelectorAll('.ob-restore__cell .input')].every(
          (f) => f.children.length === 1
        ),
        feedback: view.querySelector('.ob-card__body > .input-hint')?.textContent.trim(),
        restore: [...view.querySelectorAll('button')].find(
          (b) => b.textContent.trim() === 'Restore identity'
        )?.disabled
      })
      const quiet = inputs.every(
        (box) =>
          box.getAttribute('autocomplete') === 'off' &&
          box.getAttribute('autocorrect') === 'off' &&
          box.getAttribute('autocapitalize') === 'off' &&
          box.getAttribute('spellcheck') === 'false'
      )
      type(inputs[0], list[0].slice(0, 2))
      const prefix = { ...look(), value: inputs[0].value }
      inputs[0].dispatchEvent(new window.FocusEvent('blur'))
      const left = { ...look(), value: inputs[0].value }
      type(inputs[1], 'qzxv')
      const madeUp = look()
      list.forEach((word, i) => type(inputs[i], i === 4 ? 'qzxv' : word))
      const full = look()
      return { quiet, prefix, left, madeUp, full, text: view.textContent }
    },
    'the restore grid, typed into',
    { args: [words] }
  )
  h.log('restore grid: ' + JSON.stringify({ ...typed, text: undefined }))
  h.check(typed.quiet, 'the 24 boxes: autocomplete, autocorrect, autocapitalize and spellcheck off')
  h.check(
    typed.prefix.ghosts === 0 && typed.prefix.lone && typed.prefix.value === words[0].slice(0, 2),
    'two letters of a word show no suggestion'
  )
  h.check(typed.left.value === words[0].slice(0, 2), 'and leaving the box completes nothing')
  h.check(
    typed.prefix.marked === 0 && typed.madeUp.marked === 0 && typed.full.marked === 0,
    'no box turns green or red, a made-up word’s neither'
  )
  h.check(
    typed.prefix.feedback === '1 of 24' && typed.madeUp.feedback === '2 of 24',
    `the line counts boxes with something in them ("${typed.madeUp.feedback}")`
  )
  h.check(!/word list/i.test(typed.text), 'nothing speaks of a word list while typing')
  h.check(typed.full.restore === false, '24 boxes with something in them let Restore be pressed')
  await h.click('Restore identity', { within: '#view-onboarding' })
  const answer = await h.until(() => {
    const view = document.querySelector('#view-onboarding')
    const feedback = view.querySelector('.ob-card__body > .input-hint')
    if (!feedback?.classList.contains('is-invalid') || !feedback.textContent.trim()) return null
    return {
      feedback: feedback.textContent.trim(),
      title: view.querySelector('.ob-card__title')?.textContent.trim(),
      say: document.querySelector('.ob__say')?.textContent.trim(),
      marked: view.querySelectorAll(
        '.ob-restore__cell.is-ok, .ob-restore__cell.is-bad, .ob-restore__cell .is-invalid, .ob-restore__cell [aria-invalid="true"]'
      ).length,
      text: view.textContent
    }
  }, 'the answer to words that open nothing')
  h.log('restore answer: ' + JSON.stringify({ ...answer, text: undefined }))
  h.check(answer.title === 'Type your 24 words', 'still on the grid')
  h.check(answer.feedback === REFUSED, `one sentence: "${answer.feedback}"`)
  h.check(
    answer.marked === 0 && !/#|\d|word list|recovery word/i.test(answer.feedback + answer.say),
    'naming no box and saying nothing of a word list'
  )
  h.check(!/word list|Not a recovery word/i.test(answer.text), 'nowhere on the screen either')
  await h.shot('restore-refused')
  // Back to the warning, back to the two ways, back to the first screen
  await h.click('Back', { within: '#view-onboarding' })
  await h.click('Back', { within: '#view-onboarding' })
  await h.click('Back', { within: '#view-onboarding' })
}

module.exports = {
  order: 132,
  plan: [['a'], ['zed']],
  timeout: 360000,
  speech: false,
  roles: {
    async a(h) {
      const words = await h.signUp(`Ana ${h.tag}`)
      h.signal('a-words', words.join(' '))
      await h.createRoom(ROOM(h))
      await h.sendMessage(TEXT)

      // Settings → the Log out row (on its own at the bottom of the menu, it opens no page) → the
      // confirm with its check
      await flows.openSettings(h, 'Profile')
      await h.clickSelector('.set-side__out .set-nav')
      await h.until(() => {
        const box = document.querySelector('dialog.set-modal .set-modal__check input')
        if (box && !box.checked) box.click()
        return !!box?.checked
      }, 'the confirm’s "I have my 24 words written down"')
      await h.click('Log out', { within: 'dialog.set-modal' })
      await h.poll(
        () => h.worker.messages.findLast((m) => m.type === 'identity')?.state === 'none',
        'the log out',
        30000
      )
      await restoreSaysNothingOfTheList(h, words)
      const from = h.worker.messages.length

      // The same words, from the saved file: the worker reads the file main's open dialog picked,
      // so the words never pass through the window; straight in
      const file = require('path').join(h.work, `words-${h.tag}.txt`)
      const lines = ['Capy recovery words', 'Keep it safe.', '']
      words.forEach((word, i) => lines.push(String(i + 1).padStart(2, '0') + '. ' + word))
      require('fs').writeFileSync(file, lines.join('\n') + '\n', { mode: 0o600 })
      h.fakeOpenDialog(file)
      await flows.toRecovery(h)
      await h.click('Open a saved file…', { within: '#view-onboarding' })
      h.check(
        await h.js(() =>
          [...document.querySelectorAll('#view-onboarding .ob-restore__cell input')].every(
            (input) => input.value === ''
          )
        ),
        'the grid stays empty: the words never pass through the window'
      )
      await h.click('Open Capy', { within: '#view-onboarding', timeout: 60000 })
      await h.tour()
      await h.until(() => document.getElementById('app').dataset.view === 'main', 'the rooms')
      h.check(true, 'the same words, from the file, open the account at once, into the rooms')
      h.check(
        !h.worker.messages.slice(from).some((m) => m.type === 'identity' && m.state === 'pairing'),
        'it never waited for another device (no pairing state)'
      )
      h.check(
        !(await h.js(() => !!document.querySelector('#ob-link'))),
        'and no link nor code was asked for'
      )
      await h.openRoom(ROOM(h))
      await h.expectMessage(TEXT, 30000)
      h.check(
        !(await h.js(() => !!document.querySelector('.come-over'))),
        'no note about other devices on the device that had everything'
      )
      await h.shot('back-in')
    },

    // Her words on a device that never had them, with none of hers online
    async zed(h) {
      await h.booted()
      const words = (await h.untilFile('a-words')).split(' ')
      const where = await flows.restore(h, words)
      h.check(where === 'pairing', 'a device with nothing of the account looks for the others')
      h.check(
        await h.js(() => !document.querySelector('#view-onboarding details')),
        'no link code to type (1.0.12: a device is added from the one that keeps the words)'
      )
      h.check(
        await h.js(() =>
          [...document.querySelectorAll('#view-onboarding .ob-note')].some((el) =>
            el.textContent.startsWith('Your rooms and messages come over from your other devices')
          )
        ),
        'the search says how the rooms come over'
      )
      await h.shot('looking')
      const started = Date.now()
      await h.until(
        () => !!document.querySelector('#view-onboarding #ob-nick'),
        'the search to go on by itself',
        15000
      )
      const took = Date.now() - started
      h.check(
        took < 15000,
        `it went on by itself, no button pressed (${Math.round(took / 1000)} s)`
      )
      h.check(
        h.worker.messages.findLast((m) => m.type === 'identity')?.state === 'ready',
        'the account is open on this device'
      )

      // Asked for a name (nothing of the account here yet), then in, with the note once
      await h.type('#view-onboarding #ob-nick', `Ana ${h.tag}`)
      await h.click('Continue', { within: '#view-onboarding' })
      await flows.enterRestored(h)
      await h.expect(
        () =>
          document
            .querySelector('.come-over .come-over__text')
            ?.textContent.startsWith('Your rooms and messages come over'),
        'the note about other devices, once in',
        10000
      )
      await h.shot('note')
      await h.clickSelector('.come-over .report-strip__close')
      await h.until(() => !document.querySelector('.come-over'), 'Dismiss to close the note')
      h.check(true, 'the note dismisses')
    }
  }
}
