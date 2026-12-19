const path = require('path')

const dir = path.join(__dirname, '..', '.cache')

const files = {
  ana: 'ana.wav',
  bruno: 'bruno.wav',
  png: 'photo.png',
  jpeg: 'photo.jpg',
  pdf: 'notes.pdf',
  deck: 'deck.pdf',
  webm: 'clip.webm',
  mp4: 'clip.mp4',
  gif: 'capy.gif',
  gif2: 'dots.gif'
}

module.exports = {
  dir,
  files,
  file: (name) => path.join(dir, files[name] || name),
  speech: (name) => path.join(dir, files[name] || name + '.wav')
}
