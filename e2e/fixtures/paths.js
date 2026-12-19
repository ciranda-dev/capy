// Where e2e/fixtures/make.js puts the generated fixtures (e2e/.cache/, not committed)
const path = require('path')

const dir = path.join(__dirname, '..', '.cache')

// Every fixture make.js builds, by name
const files = {
  ana: 'ana.wav', // ana's microphone: several sentences with pauses
  bruno: 'bruno.wav', // bruno's microphone
  png: 'photo.png',
  jpeg: 'photo.jpg',
  pdf: 'notes.pdf',
  deck: 'deck.pdf', // 11.18: eight pages, each a colour of its own with its number
  webm: 'clip.webm',
  mp4: 'clip.mp4', // only when Electron's MediaRecorder writes MP4 (see make.js)
  gif: 'capy.gif', // animated
  gif2: 'dots.gif' // animated, a second one
}

module.exports = {
  dir,
  files,
  // The absolute path of a fixture by its name above
  file: (name) => path.join(dir, files[name] || name),
  speech: (name) => path.join(dir, files[name] || name + '.wav')
}
