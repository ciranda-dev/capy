// `Capy --mcp` joins stdin and stdout to the bridge that mcp.json names; this plays the bridge
const { spawn } = require('child_process')
const crypto = require('crypto')
const fs = require('fs')
const net = require('net')
const os = require('os')
const path = require('path')

const [command, ...args] = process.argv.slice(2)
const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-mcp-'))
const token = crypto.randomBytes(16).toString('hex')
const address =
  process.platform === 'win32'
    ? '\\\\.\\pipe\\capy-mcp-smoke-' + token
    : path.join(storage, 'mcp.sock')
const request = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }) + '\n'
const answer = JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }) + '\n'

const bridge = net.createServer({ allowHalfOpen: true }, (socket) => {
  let heard = ''
  socket.on('data', (data) => (heard += data))
  socket.on('end', () => {
    if (heard === token + '\n' + request) socket.end(answer)
    else finish(false, 'the bridge heard ' + JSON.stringify(heard))
  })
})

bridge.listen(address, () => {
  fs.writeFileSync(path.join(storage, 'mcp.json'), JSON.stringify({ path: address, token }))
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const relay = spawn(command, [...args, '--mcp', '--storage', storage], { env })
  let said = ''
  relay.stdout.on('data', (data) => (said += data))
  relay.stderr.on('data', (data) => process.stdout.write('[relay stderr] ' + data))
  relay.on('error', (err) => finish(false, err.message))
  relay.on('close', (code) => {
    if (code !== 0) return finish(false, 'the relay exited with ' + code)
    // Electron on Windows writes a blank line before the app runs; a client reading JSON lines reads past it
    const lines = said.split(/\r?\n/).filter(Boolean)
    finish(
      lines.length === 1 && lines[0] + '\n' === answer,
      'the relay said ' + JSON.stringify(said)
    )
  })
  relay.stdin.end(request)
})

const timer = setTimeout(() => finish(false, 'timeout after 60s'), 60000)

function finish(ok, reason) {
  clearTimeout(timer)
  console.log(ok ? 'OK' : 'FAIL', '-', reason)
  process.exit(ok ? 0 : 1)
}
