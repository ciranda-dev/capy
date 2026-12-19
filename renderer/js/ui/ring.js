import { icon } from './icons.js'

export function ring({ state, pct = 0, face = null, label = '' }) {
  const kind = {
    waiting: 'fring--waiting',
    downloading: 'fring--progress fring--downloading',
    paused: 'fring--progress fring--paused',
    uploading: 'fring--progress fring--uploading',
    downloaded: 'fring--done',
    failed: 'fring--failed'
  }[state]
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'fring' + (kind ? ' ' + kind : '')
  button.dataset.state = state
  if (label) {
    button.setAttribute('aria-label', label)
    button.title = label
  }
  if (kind?.includes('fring--progress')) button.style.setProperty('--pct', Math.round(pct) + '%')
  if (state === 'downloading') {
    const down = icon('arrowDown')
    down.classList.add('fring__down')
    const pause = icon('pause')
    pause.classList.add('fring__pause')
    button.append(down, pause)
  } else if (state === 'paused') {
    const play = icon('play')
    play.classList.add('icon--dir')
    button.append(play)
  } else if (state === 'uploading') button.append(icon('upload'))
  else if (state === 'downloaded') button.append(icon('check'))
  else if (state === 'failed') {
    const bang = document.createElement('span')
    bang.className = 'fring__bang'
    bang.textContent = '!'
    button.append(bang)
  } else button.append(icon('download'))
  if (face && state === 'waiting') {
    face.classList.add('fring__face')
    button.append(face)
  }
  return button
}
