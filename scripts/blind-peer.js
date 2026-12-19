// A blind peer to try 5.1 with, on this machine: `node scripts/blind-peer.js [storage dir]`.
// It's the docs' blind-peer server library with its defaults, as blind-peer-cli runs it, and
// it prints its key, for `npm start -- --blind-peer-key <key>`. It keeps encrypted copies of
// the rooms that register with it until it's stopped (Ctrl+C), and the same storage dir gives
// the same key again. The app's own blind peers (package.json#capy.blindPeers) run
// blind-peer-cli or `pear blind-peer start` on a machine that stays on.
// It logs counts only: never the keys of what it keeps.
const os = require('os')
const path = require('path')
const goodbye = require('graceful-goodbye')
const IdEnc = require('hypercore-id-encoding')
const BlindPeer = require('blind-peer')

const storage = process.argv[2] || path.join(os.tmpdir(), 'capy-blind-peer')
const peer = new BlindPeer(storage)

peer.on('add-cores-done', (stream, request) => {
  const { cores, bytesAllocated } = peer.digest
  log(`asked to keep ${request.cores.length} cores; keeps ${cores} (${mb(bytesAllocated)})`)
})

goodbye(() => peer.close())

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

async function main() {
  await peer.listen()
  log('Storage: ' + storage)
  log('Listening at ' + IdEnc.normalize(peer.publicKey))
}

function log(text) {
  console.log(new Date().toISOString().slice(11, 19), text)
}

function mb(bytes) {
  return (bytes / 1e6).toFixed(1) + ' MB'
}
