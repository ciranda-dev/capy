// Emoji: the picker offers Unicode's whole list, the shelf of the others comes last after Recent, a
// skin tone picked here is remembered and applied, and Portuguese finds what English does: ana
// searches "beijo", sends 💋, then searches "polegar" with a medium tone and sends 👍🏽. Bruno sees
// both as they were sent. Then the composer's panels, one open at a time: the picker and then the
// camera button leave only the camera panel open, and the emoji button, Attach and the mic each
// close the camera panel and stop its camera; a video message being recorded keeps its panel, so
// the picker doesn't open over it and the camera button doesn't throw it away.
const pair = require('../lib/pair')

const ROOM = (h) => `Emoji ${h.tag}`
const PICKER = '#pane-chat .picker'
const SEARCH = '#pane-chat .picker .picker__search-input'
const INPUT = '#pane-chat form.composer textarea.composer__input'
const COMPOSER = '#pane-chat form.composer'
const EMOJI = '#pane-chat form.composer .composer__emoji'
const CAMERA = '#pane-chat form.composer .composer__video'
const ATTACH = '#pane-chat form.composer .composer__field > .composer__icon[aria-haspopup="menu"]'
const MIC = '#pane-chat form.composer button.composer__action'
const PANEL = '#pane-chat .recorder'
const HELD = 'Send or discard the video message first.'

module.exports = {
  order: 25,
  plan: [['a', 'b']],
  timeout: 240000,
  speech: false,
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h))
      await h.focus()

      // The picker: every emoji, Unicode's groups first and the others last, and the six tone buttons
      await h.clickSelector('#pane-chat form.composer .composer__emoji')
      const shelves = await h.until(
        (picker) => {
          const el = document.querySelector(picker)
          if (!el || el.hidden) return null
          const headings = [...el.querySelectorAll('.picker__heading')].map((h) => ({
            text: h.textContent.trim()
          }))
          return headings.length > 1
            ? { headings, emoji: el.querySelectorAll('.emoji').length }
            : null
        },
        'the emoji shelves in the picker',
        { args: [PICKER] }
      )
      const groups = shelves.headings.filter((one) => one.text !== 'RECENT')
      h.check(
        groups[0]?.text === 'SMILEYS',
        `Unicode's groups come first (${groups.map((one) => one.text).join(', ')})`
      )
      h.check(
        groups.at(-1)?.text === 'OTHERS',
        'and the ones that are none of the others come last'
      )
      h.check(
        shelves.emoji >= 1900,
        `the picker lists Unicode's emoji, without their five tone variants (${shelves.emoji} buttons)`
      )
      const tones = await h.js(
        (picker) => [...document.querySelectorAll(picker + ' .picker__tone')].map((el) => el.title),
        PICKER
      )
      h.check(
        tones.join('|') ===
          'Default skin tone|Light skin tone|Medium-light skin tone|Medium skin tone|Medium-dark skin tone|Dark skin tone',
        `the six tones are there (${tones.join(', ')})`
      )

      // A medium tone, then "beijo" finds 💋 in Portuguese
      await h.click('Medium skin tone', { within: PICKER })
      await h.expect(
        (picker) =>
          document
            .querySelector(picker + ' .picker__tone[aria-label="Medium skin tone"]')
            ?.getAttribute('aria-pressed') === 'true',
        'the medium tone is the one this device keeps',
        { args: [PICKER] }
      )
      await h.type(SEARCH, 'beijo')
      await h.until(
        (picker) => {
          const button = [...document.querySelectorAll(picker + ' .emoji')].find(
            (el) => el.textContent === '💋'
          )
          button?.click()
          return !!button
        },
        'the 💋 in the "beijo" results',
        { args: [PICKER] }
      )
      await h.expect(
        (input) => document.querySelector(input).value === '💋',
        'the kiss goes into the composer',
        { args: [INPUT] }
      )
      await h.js((composer) => document.querySelector(composer).requestSubmit(), COMPOSER)
      await h.expectMessage('💋', 60000)

      // The tone applies to the next pick: "polegar" finds 👍, sent as 👍🏽
      await h.clickSelector('#pane-chat form.composer .composer__emoji')
      await h.type(SEARCH, 'polegar')
      await h.until(
        (picker) => {
          const button = [...document.querySelectorAll(picker + ' .emoji')].find(
            (el) => el.textContent === '👍🏽'
          )
          button?.click()
          return !!button
        },
        'the 👍🏽 in the "polegar" results',
        { args: [PICKER] }
      )
      await h.expect(
        (input) => document.querySelector(input).value === '👍🏽',
        'the thumb goes in with the medium tone',
        { args: [INPUT] }
      )
      await h.js((composer) => document.querySelector(composer).requestSubmit(), COMPOSER)
      await h.expectMessage('👍🏽', 60000)
      h.signal('emoji')
      await oneAtATime(h)
      await h.untilFile('b-done', 120000)
    },

    async b(h) {
      await pair.guest(h, ROOM(h))
      await h.untilFile('emoji', 120000)
      await h.expectMessage('💋', 60000)
      await h.expectMessage('👍🏽', 60000)
      h.signal('b-done')
    }
  }
}

// The picker and the camera panel are never open together (panels.js)
async function oneAtATime(h) {
  // The maintainer's report: the picker open, then the camera button
  await h.clickSelector(EMOJI)
  await h.expect((sel) => !document.querySelector(sel).hidden, 'the picker opens again', {
    args: [PICKER]
  })
  await h.clickSelector(CAMERA)
  await cameraReady(h, 'the camera button closes the picker: only the camera panel is open')

  // The camera panel open, then the emoji button: the panel closes as its Cancel does
  await keepStream(h)
  await h.clickSelector(EMOJI)
  const shown = await h.expect(
    (picker, panel, emoji, camera) =>
      !document.querySelector(picker).hidden &&
      document.querySelector(panel).hidden && {
        emoji: document.querySelector(emoji).getAttribute('aria-expanded'),
        camera: document.querySelector(camera).getAttribute('aria-expanded'),
        search: document.activeElement?.classList.contains('picker__search-input')
      },
    'the emoji button closes the camera panel: only the picker is open',
    { args: [PICKER, PANEL, EMOJI, CAMERA] }
  )
  h.check(
    shown.emoji === 'true' && shown.camera === 'false' && shown.search,
    `the emoji button is the lit one and the picker has the focus (${JSON.stringify(shown)})`
  )
  await streamStopped(h, 'the camera panel closed by the picker let its camera go')

  // Attach's menu closes the camera panel too
  await h.clickSelector(CAMERA)
  await cameraReady(h, 'the camera button closes the picker again')
  await keepStream(h)
  await h.clickSelector(ATTACH)
  await h.expect(
    (panel) => document.querySelector(panel).hidden && !!document.querySelector('.menu'),
    "Attach's menu opens and the camera panel closes",
    { args: [PANEL] }
  )
  await streamStopped(h, "the camera panel closed by Attach's menu let its camera go")
  await h.key('.menu', 'Escape')
  await h.expect(() => !document.querySelector('.menu'), 'Escape closes the menu')

  // And the mic: a voice message starts, the camera panel closed
  await h.clickSelector(CAMERA)
  await cameraReady(h, 'the camera panel opens again')
  await keepStream(h)
  await h.clickSelector(MIC)
  await h.expect(
    (panel, composer) =>
      document.querySelector(panel).hidden &&
      document.querySelector(composer).classList.contains('composer--voice'),
    'the mic records a voice message and the camera panel closes',
    { ms: 15000, args: [PANEL, COMPOSER] }
  )
  await streamStopped(h, 'the camera panel closed by the mic let its camera go')
  await h.clickSelector(COMPOSER + ' .voice-rec__cancel')
  await h.expect(
    (composer) => !document.querySelector(composer).classList.contains('composer--voice'),
    'the voice message is deleted, unsent',
    { args: [COMPOSER] }
  )

  // A video message being recorded keeps its panel: the picker doesn't open over it, and the
  // camera button doesn't close it; each says why
  await h.clickSelector(CAMERA)
  await cameraReady(h, 'the camera panel opens to record')
  await h.clickSelector(PANEL + ' .recorder__record')
  await h.expect(
    (panel) => document.querySelector(panel).dataset.state === 'recording',
    'it records',
    { ms: 15000, args: [PANEL] }
  )
  for (const [button, what] of [
    [EMOJI, 'the emoji button'],
    [CAMERA, 'the camera button'],
    [ATTACH, 'Attach']
  ]) {
    await h.js(() => document.querySelector('.tip')?.remove()) // the one before says nothing here
    await h.clickSelector(button)
    const tip = await h.expect(
      (text) => document.querySelector('.tip')?.textContent === text && text,
      `${what} says the video message comes first`,
      { ms: 5000, args: [HELD] }
    )
    h.log(`tip: ${tip}`)
    const after = await h.js(
      (picker, panel) => ({
        picker: !document.querySelector(picker).hidden,
        panel: !document.querySelector(panel).hidden,
        state: document.querySelector(panel).dataset.state,
        menu: !!document.querySelector('.menu')
      }),
      PICKER,
      PANEL
    )
    h.check(
      !after.picker && !after.menu && after.panel && after.state === 'recording',
      `${what} opens nothing and the recording goes on (${JSON.stringify(after)})`
    )
  }
  await h.clickSelector(PANEL + ' .recorder__cancel')
  await h.expect((panel) => document.querySelector(panel).hidden, 'Cancel throws it away', {
    ms: 10000,
    args: [PANEL]
  })
  h.check(!h.worker.counts['clip-started'], 'no video message went to the worker')
}

function cameraReady(h, what) {
  return h.expect(
    (picker, panel) => {
      const recorder = document.querySelector(panel)
      return (
        document.querySelector(picker).hidden &&
        !recorder.hidden &&
        recorder.dataset.state === 'ready'
      )
    },
    what,
    { ms: 30000, args: [PICKER, PANEL] }
  )
}

// The camera panel's stream, kept to see it stopped once the panel closes
function keepStream(h) {
  return h.until(
    (panel) => {
      const stream = document.querySelector(panel + ' .recorder__preview').srcObject
      window.e2eCameraStream = stream
      return !!stream && stream.getVideoTracks().some((track) => track.readyState === 'live')
    },
    'the camera panel has its camera',
    { args: [PANEL] }
  )
}

function streamStopped(h, what) {
  return h.expect(
    (panel) => {
      const stream = window.e2eCameraStream
      return (
        !!stream &&
        stream.getTracks().length > 0 &&
        stream.getTracks().every((track) => track.readyState === 'ended') &&
        !document.querySelector(panel + ' .recorder__preview').srcObject
      )
    },
    what,
    { ms: 5000, args: [PANEL] }
  )
}
