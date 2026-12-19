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
