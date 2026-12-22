const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const PHOTO = 'data:image/webp;base64,UklGRg=='
const SIZE = 5125796238

async function booted(t) {
  const { boot } = require('./helpers/boot-app.js')
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
  return app
}

function toAi(app) {
  return app.ipc.sent
    .filter((entry) => entry.worker === '/workers/qvac.js')
    .map((entry) => JSON.parse(entry.data))
    .filter((message) => message.t.startsWith('photo') || message.t === 'cancel')
}

const answer = (app, message) => app.ipc.ai(new TextEncoder().encode(JSON.stringify(message)))

test(
  'should say whether this computer can edit a photo, and why not',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const { fitText } = await app.load('js/views/settings/photo-ai.js')
    t.is(fitText(null), 'Checking whether this computer can run it…')
    t.is(fitText({ verdict: 'checking' }), 'Checking whether this computer can run it…')
    t.is(
      fitText({ verdict: 'fits' }),
      'Turn your photo into a cartoon, a painting or what you say, on this computer.'
    )
    t.is(
      fitText({ verdict: 'too-large', need: 6 * 1024 ** 3, free: 3 * 1024 ** 3 }),
      'Not on this computer: it needs about 6.0 GB of memory, 3.0 GB free.'
    )
    t.is(
      fitText({ verdict: 'too-large', need: null, free: null }),
      'Not on this computer: it needs more memory than it has free.'
    )
    t.is(fitText({ verdict: 'unknown' }), 'Capy couldn’t check whether this computer can run it.')
  }
)

test(
  'should make a new photo on this computer and hand it back only when it is used',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const { editWithAi } = await app.load('js/views/settings/photo-ai.js')
    const picked = editWithAi({ photo: PHOTO, size: SIZE, cached: false })
    await app.settle(20)
    const dialog = document.querySelector('.photo-ai')
    t.ok(dialog, 'the dialog is open')
    const line = () => dialog.querySelector('.photo-ai__line').textContent
    t.is(line(), 'The first time, Capy downloads the model once: 4.8 GB.')
    dialog.dispatchEvent(new Event('submit'))
    await app.settle(20)
    t.is(
      dialog.querySelector('.photo-ai__error').textContent,
      'Pick a style or say how to change it.'
    )
    t.alike(toAi(app), [], 'nothing asked without words')

    const styles = [...dialog.querySelectorAll('.photo-ai__style')]
    t.alike(
      styles.map((chip) => chip.textContent),
      ['Cartoon', 'Anime', 'Watercolour', 'Pixel art']
    )
    styles[0].click()
    dialog.dispatchEvent(new Event('submit'))
    await app.settle(20)
    const [asked] = toAi(app)
    t.is(asked.t, 'photo-edit')
    t.is(asked.photo, 'UklGRg==', 'the photo as it is, without its data: prefix')
    t.is(
      asked.instruction,
      'make it a colourful 3D animated cartoon',
      'a style sends its English words'
    )

    answer(app, { t: 'progress', kind: 'image', percentage: 40, downloaded: 2e9, total: SIZE })
    await app.settle(10)
    t.is(line(), 'Downloading · 1.9 GB of 4.8 GB')
    t.absent(dialog.querySelector('.photo-ai__bar').hidden, 'the bar shows the download')
    answer(app, { t: 'photo-step', id: asked.id, step: 2, total: 4 })
    await app.settle(10)
    t.is(line(), 'Making it · step 2 of 4')
    t.ok(dialog.querySelector('.photo-ai__bar').hidden)
    const use = [...dialog.querySelectorAll('button')].find(
      (b) => b.textContent === 'Use this photo'
    )
    t.ok(use.hidden, 'nothing to use yet')

    answer(app, { t: 'photo-edited', id: asked.id, photo: 'UklGRgNEW' })
    await app.settle(20)
    t.is(
      dialog.querySelector('.photo-ai__photo--next img').getAttribute('src'),
      'data:image/webp;base64,UklGRgNEW'
    )
    t.absent(use.hidden)
    t.ok(
      [...dialog.querySelectorAll('button')].some((b) => b.textContent === 'Try again'),
      'or another go'
    )
    use.click()
    t.alike(await picked, { url: 'data:image/webp;base64,UklGRgNEW', base64: 'UklGRgNEW' })
    t.absent(document.querySelector('.photo-ai'), 'closed')
  }
)

test(
  'should say what to use it for, which models it uses, and offer a report about a picture',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const { editWithAi } = await app.load('js/views/settings/photo-ai.js')
    const picked = editWithAi({ photo: PHOTO, size: SIZE, cached: true })
    await app.settle(20)
    const dialog = document.querySelector('.photo-ai')
    t.is(
      dialog.querySelector('.modal__sub').textContent,
      'It runs on this computer. Only the photo you choose with Use this photo goes to your rooms.'
    )
    t.is(
      dialog.querySelector('.photo-ai__rules').textContent,
      'Use only photos of yourself, or of people who agreed. Don’t make sexual images or images that deceive or harass anyone.'
    )
    t.is(
      dialog.querySelector('.photo-ai__models').textContent,
      'Uses FLUX.2 [klein] 4B by Black Forest Labs and Qwen3 4B, under the Apache License 2.0.'
    )
    const report = dialog.querySelector('.photo-ai__report')
    t.is(report.textContent, 'Report a problem with this picture')
    t.ok(report.hidden, 'no picture to report yet')
    dialog.querySelector('.photo-ai__style').click()
    dialog.dispatchEvent(new Event('submit'))
    await app.settle(20)
    const [asked] = toAi(app)
    answer(app, { t: 'photo-edited', id: asked.id, photo: 'UklGRgNEW' })
    await app.settle(20)
    t.absent(report.hidden, 'a report once there is a picture')
    report.click()
    t.is(await picked, null, 'the picture is not used')
    await app.settle(20)
    const form = document.querySelector('dialog.report')
    t.ok(form, 'the Help & feedback report opens')
    t.is(form.querySelector('textarea').value, 'AI picture: ', 'about an AI picture')
  }
)

test('should change nothing and stop the work when it is closed', { skip: isBare }, async (t) => {
  const app = await booted(t)
  const { editWithAi } = await app.load('js/views/settings/photo-ai.js')
  const picked = editWithAi({ photo: PHOTO, size: SIZE, cached: true })
  await app.settle(20)
  const dialog = document.querySelector('.photo-ai')
  t.is(dialog.querySelector('.photo-ai__line').textContent, '', 'no download to warn of')
  const input = dialog.querySelector('.input__control')
  input.value = '  deixa em estilo animado '
  input.dispatchEvent(new Event('input'))
  dialog.dispatchEvent(new Event('submit'))
  await app.settle(20)
  const [asked] = toAi(app)
  t.is(asked.instruction, 'deixa em estilo animado', 'typed words go as said')
  const cancel = [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')
  cancel.click()
  t.is(await picked, null)
  await app.settle(10)
  t.alike(toAi(app).at(-1), { t: 'cancel', id: asked.id })
})

test(
  'should show Edit with AI on the profile only when this computer can run it',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const profile = await app.load('js/views/settings/profile.js')
    const root = document.createElement('div')
    document.body.append(root)
    profile.render(root, { open() {} })
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: 'a'.repeat(64), tag: 'aaaa', name: 'Ana', look: 1, photo: PHOTO }
    })
    await app.settle(40)
    const row = [...root.querySelectorAll('.set-item')].find((item) =>
      item.textContent.includes('Edit with AI')
    )
    t.ok(row, 'a row under the photo')
    const button = row.querySelector('button')
    t.ok(button.hidden, 'no button before the answer')
    t.is(
      row.querySelector('.set-item__sub').textContent,
      'Checking whether this computer can run it…'
    )
    const [asked] = toAi(app)
    t.is(asked.t, 'photo-fit')
    answer(app, {
      t: 'photo-fit',
      id: asked.id,
      verdict: 'too-large',
      need: 6 * 1024 ** 3,
      free: 2 * 1024 ** 3
    })
    await app.settle(30)
    t.ok(button.hidden, 'still none: it would not fit')
    t.is(
      row.querySelector('.set-item__sub').textContent,
      'Not on this computer: it needs about 6.0 GB of memory, 2.0 GB free.'
    )
  }
)

test('should show the worker’s error and let the person try again', { skip: isBare }, async (t) => {
  const app = await booted(t)
  const { editWithAi } = await app.load('js/views/settings/photo-ai.js')
  editWithAi({ photo: PHOTO, size: SIZE, cached: true })
  await app.settle(20)
  const dialog = document.querySelector('.photo-ai')
  dialog.querySelector('.photo-ai__style').click()
  dialog.dispatchEvent(new Event('submit'))
  await app.settle(20)
  const [first] = toAi(app)
  answer(app, { t: 'error', id: first.id, message: 'Something went wrong. Try again.' })
  await app.settle(20)
  t.is(dialog.querySelector('.photo-ai__error').textContent, 'Something went wrong. Try again.')
  const make = [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Make it')
  t.absent(make.disabled, 'free to try again')
  dialog.dispatchEvent(new Event('submit'))
  await app.settle(20)
  const edits = toAi(app).filter((message) => message.t === 'photo-edit')
  t.is(edits.length, 2)
  t.not(edits[1].id, first.id, 'a new job')
})

test(
  'should remove the model when asked, and say it downloads again',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const { editWithAi } = await app.load('js/views/settings/photo-ai.js')
    editWithAi({ photo: PHOTO, size: SIZE, cached: true })
    await app.settle(20)
    const dialog = document.querySelector('.photo-ai')
    const forget = dialog.querySelector('.photo-ai__forget')
    t.is(forget.textContent, 'Remove the model (4.8 GB)')
    forget.click()
    await app.settle(20)
    const [asked] = toAi(app)
    t.is(asked.t, 'photo-delete')
    answer(app, { t: 'photo-deleted', id: asked.id })
    await app.settle(20)
    t.ok(forget.hidden)
    t.is(
      dialog.querySelector('.photo-ai__line').textContent,
      'The first time, Capy downloads the model once: 4.8 GB.'
    )
  }
)

test(
  'should put the new photo in the profile, saved only with Save',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const profile = await app.load('js/views/settings/profile.js')
    const root = document.createElement('div')
    document.body.append(root)
    profile.render(root, { open() {} })
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: 'a'.repeat(64), tag: 'aaaa', name: 'Ana', look: 1, photo: PHOTO }
    })
    await app.settle(40)
    const [fit] = toAi(app)
    answer(app, { t: 'photo-fit', id: fit.id, verdict: 'fits', size: SIZE, cached: true })
    await app.settle(30)
    const row = [...root.querySelectorAll('.set-item')].find((item) =>
      item.textContent.includes('Edit with AI')
    )
    const button = row.querySelector('button')
    t.absent(button.hidden, 'the button shows when it fits')
    button.click()
    await app.settle(30)
    const dialog = document.querySelector('.photo-ai')
    dialog.querySelector('.photo-ai__style').click()
    dialog.dispatchEvent(new Event('submit'))
    await app.settle(20)
    const edit = toAi(app).find((message) => message.t === 'photo-edit')
    answer(app, { t: 'photo-edited', id: edit.id, photo: 'UklGRgNEW' })
    await app.settle(20)
    const main = () =>
      app.ipc.sent
        .filter(
          (entry) => entry.worker === '/workers/main.js' && String(entry.data).startsWith('{')
        )
        .map((entry) => JSON.parse(entry.data))
    t.absent(
      main().some((m) => m.type === 'set-profile'),
      'nothing saved yet'
    )
    ;[...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Use this photo').click()
    await app.settle(40)
    root.querySelector('.profile-bar .btn--primary').click()
    await app.settle(40)
    const saved = main().find((m) => m.type === 'set-profile')
    t.is(saved?.photo, 'UklGRgNEW', 'the new photo goes with Save')
  }
)

test('should hide Edit with AI in a build without it', { skip: isBare }, async (t) => {
  const app = await booted(t)
  const profile = await app.load('js/views/settings/profile.js')
  const root = document.createElement('div')
  document.body.append(root)
  profile.render(root, { open() {} })
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: 'a'.repeat(64), tag: 'aaaa', name: 'Ana', look: 1, photo: PHOTO }
  })
  await app.settle(40)
  const [fit] = toAi(app)
  answer(app, { t: 'photo-fit', id: fit.id, verdict: 'unavailable' })
  await app.settle(30)
  const row = [...root.querySelectorAll('.set-item')].find((item) =>
    item.textContent.includes('Edit with AI')
  )
  t.ok(row.hidden)
})
