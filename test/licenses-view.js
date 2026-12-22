const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const ROOM = 'e'.repeat(64)

const NOTICES = {
  app: {
    name: 'Capy',
    version: '1.0.12',
    tarball: 'capy-1.0.12-lgpl-sources.tar.gz',
    sourceAt: 'https://releases.example/releases/tag/v1.0.12'
  },
  sections: [
    {
      id: 'lgpl',
      title: 'LGPL components and their source',
      items: [
        {
          id: 'lib:ffmpeg',
          name: 'FFmpeg',
          version: 'n9.0.1',
          license: 'LGPL-2.1-or-later',
          in: ['bare-ffmpeg 1.6.1, statically linked'],
          source: 'capy-1.0.12-lgpl-sources.tar.gz',
          texts: ['t1']
        }
      ]
    },
    {
      id: 'npm',
      title: 'npm packages',
      items: [{ id: 'npm:b4a@1.9.0', name: 'b4a', version: '1.9.0', license: 'Apache-2.0' }]
    },
    {
      id: 'models',
      title: 'AI models',
      items: [
        {
          id: 'model:LLAMA_3_2_1B_INST_Q4_0',
          models: ['LLAMA_3_2_1B_INST_Q4_0'],
          name: 'Llama 3.2 1B Instruct',
          license: 'Llama 3.2 Community License',
          builtWith: 'Built with Llama',
          texts: ['t2']
        },
        {
          id: 'model:TTS_MULTILINGUAL_SUPERTONIC3_Q8_0',
          models: ['TTS_MULTILINGUAL_SUPERTONIC3_Q8_0'],
          name: 'Supertonic 3',
          license: 'BigScience Open RAIL-M License',
          texts: ['t2']
        }
      ]
    }
  ],
  texts: {
    t1: {
      name: 'GNU Lesser General Public License 2.1',
      text: 'GNU LESSER GENERAL PUBLIC LICENSE\n'
    },
    t2: { name: 'Llama 3.2 Community License', text: 'LLAMA 3.2 COMMUNITY LICENSE AGREEMENT\n' }
  }
}

async function start(t) {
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
  const opened = []
  window.bridge.licenses = () => Promise.resolve(NOTICES)
  window.bridge.openLink = (url) => {
    opened.push(url)
    return Promise.resolve(true)
  }
  window.bridge.openNotice = (which) =>
    Promise.resolve(
      which === 'notices' ? { ok: false, path: '/Capy/THIRD-PARTY-NOTICES.txt' } : { ok: true }
    )
  return { app, opened }
}

function close(dialog) {
  dialog.close()
  dialog.dispatchEvent(new Event('close'))
}

test(
  'the licenses: grouped, searchable, a model found by its name',
  { skip: isBare },
  async (t) => {
    const { app, opened } = await start(t)
    const { openLicenses } = await app.load('js/views/settings/licenses.js')
    openLicenses({ focus: 'LLAMA_3_2_1B_INST_Q4_0' })
    await app.settle(10)
    const dialog = document.querySelector('dialog.lic-modal')
    t.ok(dialog?.open, 'the dialog is open')
    t.is(dialog.querySelector('.set-modal__title').textContent, 'Open-source licenses')
    const items = dialog.querySelectorAll('.lic-item')
    t.is(items.length, 4, 'one entry per component')
    const llama = items.find((item) => item.dataset.id === 'model:LLAMA_3_2_1B_INST_Q4_0')
    t.ok(llama.open, 'the model asked for is open')
    t.is(llama.querySelector('.lic-item__built').textContent, 'Built with Llama')
    t.ok(
      dialog
        .querySelector('.lic-lgpl__line')
        .textContent.includes('capy-1.0.12-lgpl-sources.tar.gz'),
      'where the LGPL source is'
    )
    t.is(dialog.querySelector('.lic-status').textContent, '4 components')

    const fold = llama.querySelector('.lic-text')
    t.absent(fold.querySelector('pre'), 'not drawn before it opens')
    fold.open = true
    fold.dispatchEvent(new Event('toggle'))
    t.is(fold.querySelector('pre').textContent, 'LLAMA 3.2 COMMUNITY LICENSE AGREEMENT\n')

    const input = dialog.querySelector('.lic-search input')
    input.value = 'ffm'
    input.dispatchEvent(new Event('input'))
    t.alike(
      items.filter((item) => !item.hidden).map((item) => item.dataset.id),
      ['lib:ffmpeg'],
      'only FFmpeg'
    )
    t.is(dialog.querySelector('.lic-status').textContent, '1 component')
    input.value = 'zzz'
    input.dispatchEvent(new Event('input'))
    t.is(dialog.querySelector('.lic-status').textContent, 'Nothing here matches “zzz”')

    const buttons = dialog.querySelectorAll('.lic-actions button')
    buttons.find((b) => b.textContent.startsWith('Open the release page')).click()
    t.alike(opened, ['https://releases.example/releases/tag/v1.0.12'], 'only on a click')
    buttons.find((b) => b.textContent.startsWith('Open as a text file')).click()
    await app.settle(5)
    t.is(
      dialog.querySelector('.lic-status').textContent,
      'Your computer couldn’t open it. The file is at /Capy/THIRD-PARTY-NOTICES.txt'
    )

    close(dialog)
    t.absent(document.querySelector('dialog.lic-modal'), 'gone when closed')
    t.alike(app.uncaught, [], 'nothing threw')
  }
)

test('Llama and EmbeddingGemma are accepted before they come', { skip: isBare }, async (t) => {
  const { app } = await start(t)
  const terms = await app.load('js/model-terms.js')
  const settings = await app.load('js/settings.js')
  t.absent(terms.accepted('llama'), 'not before anyone said yes')

  const no = terms.askTerms('llama')
  await app.settle(5)
  let dialog = document.querySelector('dialog.terms-modal')
  t.is(dialog.querySelector('.set-modal__title').textContent, 'Download Llama 3.2 1B?')
  t.ok(
    dialog
      .querySelectorAll('.set-modal__sub')[0]
      .textContent.startsWith('Llama 3.2 is licensed under the Llama 3.2 Community License'),
    'the line its license asks for'
  )
  dialog
    .querySelectorAll('button')
    .find((b) => b.textContent === 'Cancel')
    .click()
  dialog.dispatchEvent(new Event('close'))
  t.is(await no, false, 'a no')
  t.absent(terms.accepted('llama'))

  const yes = terms.askTerms('llama')
  await app.settle(5)
  dialog = document.querySelector('dialog.terms-modal')
  dialog
    .querySelectorAll('button')
    .find((b) => b.textContent === 'Read them')
    .click()
  await app.settle(10)
  const list = document.querySelector('dialog.lic-modal')
  t.ok(list?.open, 'the licenses open over it')
  t.ok(
    list
      .querySelectorAll('.lic-item')
      .find((item) => item.dataset.id === 'model:LLAMA_3_2_1B_INST_Q4_0').open,
    "at Llama's"
  )
  close(list)
  dialog
    .querySelectorAll('button')
    .find((b) => b.textContent === 'Accept and download')
    .click()
  dialog.dispatchEvent(new Event('close'))
  t.is(await yes, true, 'a yes')
  t.ok(terms.accepted('llama'), 'kept on this device')
  t.alike(settings.get('modelTerms'), { llama: true })
  t.is(await terms.askTerms('llama'), true, 'and not asked again')
  t.is(document.querySelector('dialog.terms-modal'), null)
  t.absent(terms.accepted('gemma'), "Gemma's are its own")
})

test(
  'Supertonic 3 is accepted, with its use restrictions, before it comes',
  { skip: isBare },
  async (t) => {
    const { app } = await start(t)
    const terms = await app.load('js/model-terms.js')
    const yes = terms.askTerms('supertonic')
    await app.settle(5)
    const dialog = document.querySelector('dialog.terms-modal')
    t.is(dialog.querySelector('.set-modal__title').textContent, 'Download Supertonic 3?')
    t.is(
      dialog.querySelector('.set-modal__sub').textContent,
      'Supertonic 3 is under the BigScience Open RAIL-M License. Downloading it means you accept that license and its use restrictions, among them: don’t use its voice to impersonate anyone, and say it is machine-made when you share what it reads.'
    )
    dialog
      .querySelectorAll('button')
      .find((b) => b.textContent === 'Read them')
      .click()
    await app.settle(10)
    const list = document.querySelector('dialog.lic-modal')
    t.ok(
      list
        .querySelectorAll('.lic-item')
        .find((item) => item.dataset.id === 'model:TTS_MULTILINGUAL_SUPERTONIC3_Q8_0').open,
      'its license text, at Supertonic’s'
    )
    close(list)
    dialog
      .querySelectorAll('button')
      .find((b) => b.textContent === 'Accept and download')
      .click()
    dialog.dispatchEvent(new Event('close'))
    t.is(await yes, true)
    t.ok(terms.accepted('supertonic'))
    t.absent(terms.accepted('llama'), 'its own')
  }
)

test(
  'Read aloud downloads Supertonic 3 only once its terms are accepted',
  { skip: isBare },
  async (t) => {
    const { app } = await start(t)
    const { readAloudPanel } = await app.load('js/views/settings/read-aloud.js')
    const panel = readAloudPanel()
    document.body.append(panel.element)
    panel.show()
    app.ipc.ai(
      new TextEncoder().encode(JSON.stringify({ t: 'speech-status', cached: false, size: 3e8 }))
    )
    await app.settle(10)
    const loads = () =>
      app.ipc.sent
        .filter((entry) => entry.worker === '/workers/qvac.js')
        .filter((entry) => JSON.parse(entry.data).t === 'speech-load').length
    const download = () =>
      [...panel.element.querySelectorAll('button')].find((b) => b.textContent === 'Download')
    download().click()
    await app.settle(5)
    const dialog = document.querySelector('dialog.terms-modal')
    t.is(dialog.querySelector('.set-modal__title').textContent, 'Download Supertonic 3?')
    dialog
      .querySelectorAll('button')
      .find((b) => b.textContent === 'Cancel')
      .click()
    dialog.dispatchEvent(new Event('close'))
    await app.settle(5)
    t.is(loads(), 0, 'nothing downloads after a no')
    download().click()
    await app.settle(5)
    const again = document.querySelector('dialog.terms-modal')
    again
      .querySelectorAll('button')
      .find((b) => b.textContent === 'Accept and download')
      .click()
    again.dispatchEvent(new Event('close'))
    await app.settle(5)
    t.is(loads(), 1, 'and it downloads after a yes')
    panel.hide()
  }
)

test(
  'Search & ask reads nothing until the search model’s terms are accepted',
  { skip: isBare },
  async (t) => {
    const { app } = await start(t)
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
    })
    await app.settle(1300)
    const index = await app.load('js/ask-index.js')
    const settings = await app.load('js/settings.js')
    index.mountIndex()
    const toAi = (kind) =>
      app.ipc.sent
        .filter(({ worker }) => worker === '/workers/qvac.js')
        .map(({ data }) => {
          try {
            return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
          } catch {
            return null
          }
        })
        .filter((m) => m?.t === kind)
    const docs = [
      { id: 'd1', text: 'We decided to ship', meta: { callId: 'c1' } },
      { id: 'v1', text: 'Ship it', meta: { callId: '', messageId: 'm1', kind: 'voice' } }
    ]
    app.frame({ type: 'index-docs', roomId: ROOM, docs })
    await app.settle(10)
    t.is(index.indexOf(ROOM).state, 'terms', 'the room waits for the terms')
    t.is(toAi('index').length, 0, 'nothing goes to the AI worker, so nothing downloads')
    await t.exception(index.whenIndexed(ROOM), /Accept the terms/, 'an answer says why')

    settings.set('modelTerms', { gemma: true })
    app.frame({ type: 'index-docs', roomId: ROOM, docs })
    await app.settle(10)
    t.is(index.indexOf(ROOM).state, 'indexing', 'accepted, it reads the room')
    t.is(index.indexOf(ROOM).calls, 1, 'a voice message is no call')
    t.is(toAi('index').length, 1, 'with the model on this computer')
  }
)
