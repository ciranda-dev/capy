const path = require('path')
const { spawn } = require('child_process')
const { openSettings } = require('../lib/flows')

const SHARED = (h) => `Plans ${h.tag}`
const PRIVATE = (h) => `Private ${h.tag}`
const META = 'io.modelcontextprotocol/'

module.exports = {
  order: 201,
  plan: [['a']],
  timeout: 300000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(PRIVATE(h))
      await h.sendMessage('The Linux secret')
      await h.createRoom(SHARED(h))
      await h.sendMessage('We ship on Linux first')

      const closed = mcp(h)
      const [code, said] = await closed.exited
      h.check(code === 1, 'with no room shared, Capy --mcp stops')
      h.check(said.includes('no room is shared with AI tools'), 'and says why')

      await openRoomMenu(h, SHARED(h))
      await h.click('AI tools…')
      await h.expect(
        () =>
          document
            .querySelector('.modal-dialog[aria-label="AI tools"] button[role="switch"]')
            ?.getAttribute('aria-checked') === 'false',
        'the AI tools dialog, its switch off'
      )
      await h.clickSelector('.modal-dialog button[role="switch"]')
      const shared = await h.waitMessage(
        'ai-tools',
        (m) => m.rooms.length === 1,
        30000,
        'the worker shares the room'
      )
      const roomId = shared.rooms[0]
      await h.expect(
        () =>
          document
            .querySelector('.modal-dialog button[role="switch"]')
            ?.getAttribute('aria-checked') === 'true',
        'the switch says it is on'
      )
      await h.click('Done')

      const client = mcp(h)
      const started = await client.request('initialize', {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'e2e client', version: '1' }
      })
      h.check(started.result.serverInfo.name === 'capy', 'an MCP client starts Capy --mcp')
      const meta = { [META + 'protocolVersion']: '2026-07-28', [META + 'clientCapabilities']: {} }
      const discovered = await client.request('server/discover', { _meta: meta })
      h.check(discovered.result.supportedVersions[0] === '2026-07-28', 'and the modern era too')
      const listed = await client.request('tools/list')
      h.check(listed.result.tools.length === 6, 'six tools')
      const rooms = await client.call('list_rooms')
      h.check(
        rooms.rooms.length === 1 && rooms.rooms[0].name === SHARED(h),
        'it lists the shared room only'
      )
      const found = await client.call('search', { query: 'linux' })
      h.check(
        found.results.length > 0 && found.results.every((hit) => hit.roomId === roomId),
        'a search finds the shared room, never the other one'
      )
      const all = await client.request('tools/call', {
        name: 'search',
        arguments: { query: 'secret' }
      })
      h.check(
        all.result.structuredContent.results.length === 0,
        'the other room’s words are not there'
      )

      await openSettings(h, 'Privacy & security')
      await h.expect(
        (want) => {
          const card = document.getElementById('ai-tools')
          return (
            !!card &&
            card.textContent.includes(want) &&
            card.textContent.includes('e2e client') &&
            card.querySelector('code')?.textContent.includes('--mcp')
          )
        },
        'Settings shows the shared room, who reads and the command',
        { ms: 30000, args: [SHARED(h)] }
      )
      const from = h.worker.messages.length
      await h.click('Stop sharing every room')
      await h.poll(
        () =>
          h.worker.messages.slice(from).find((m) => m.type === 'ai-tools' && m.rooms.length === 0),
        'every room off'
      )
      const [ended, why] = await client.exited
      h.check(
        ended === 1 && why.includes('Capy stopped sharing'),
        'and the AI tool is cut off, told why'
      )
    }
  }
}

function mcp(h) {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const appDir = path.join(__dirname, '..', '..')
  const child = spawn(process.execPath, [appDir, '--mcp', '--storage', h.storage], { env })
  const waiting = new Map()
  let rest = ''
  let said = ''
  child.stderr.on('data', (data) => (said += data))
  child.stdout.on('data', (data) => {
    rest += data
    let end = rest.indexOf('\n')
    while (end !== -1) {
      const message = JSON.parse(rest.slice(0, end))
      rest = rest.slice(end + 1)
      waiting.get(message.id)?.(message)
      end = rest.indexOf('\n')
    }
  })
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve([code, said])))
  let id = 0
  const request = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no answer to ' + method)), 30000)
      waiting.set(++id, (message) => {
        clearTimeout(timer)
        resolve(message)
      })
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  const call = async (name, args = {}) => {
    const { result } = await request('tools/call', { name, arguments: args })
    h.check(result.isError === false, name + ' answers')
    return result.structuredContent
  }
  return { request, call, exited }
}

async function openRoomMenu(h, name) {
  await h.until(
    (want) => {
      const row = [...document.querySelectorAll('#sidebar button.room-row')].find(
        (el) => el.querySelector('.room-row__name')?.textContent.trim() === want
      )
      if (!row) return false
      const box = row.getBoundingClientRect()
      row.dispatchEvent(
        new window.MouseEvent('contextmenu', {
          bubbles: true,
          clientX: box.left + 20,
          clientY: box.top + 10
        })
      )
      return !!document.querySelector('.menu')
    },
    `the menu of ${name}`,
    { args: [name] }
  )
}
