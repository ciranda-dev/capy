// Page code of the clips scenario: it runs in the window, so each function is self-contained.

// The clip's length once it is whole (not pending), or null
function wholeClip(clip) {
  const element = document.querySelector(clip)
  const text = element?.querySelector('.clip__badge').textContent
  return element && !element.classList.contains('is-pending') && /^\d:\d\d$/.test(text)
    ? text
    : null
}

// A held camera button records: the timer runs, the panel says letting go stops it
// to check, and the button is red
function recordingNowHeld(sel, button) {
  const panel = document.querySelector(sel)
  return (
    panel.dataset.state === 'recording' &&
    /^\d:\d\d/.test(panel.querySelector('.recorder__status').textContent) &&
    /Let go to stop and check it/.test(panel.querySelector('.recorder__holding').textContent) &&
    document.querySelector(button).classList.contains('is-live')
  )
}

// In the page: window.sawLive turns true if a video message ever shows LIVE (a clip that
// arrives whole never should)
function watchLive() {
  window.sawLive = false
  const look = () => {
    for (const clip of document.querySelectorAll('#pane-chat .clip')) {
      if (clip.classList.contains('is-live') || /LIVE|AO VIVO/.test(clip.textContent)) {
        window.sawLive = true
      }
    }
  }
  new window.MutationObserver(look).observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['class']
  })
  look()
  return true
}

// In the page: the mean and brightest brightness (0–255) of a video's frame or an image
function lumaOf(el) {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 36
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.drawImage(el, 0, 0, canvas.width, canvas.height)
  const data = context.getImageData(0, 0, canvas.width, canvas.height).data
  let sum = 0
  let max = 0
  for (let i = 0; i < data.length; i += 4) {
    const luma = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
    sum += luma
    if (luma > max) max = luma
  }
  return { mean: sum / (data.length / 4), max }
}

module.exports = { wholeClip, recordingNowHeld, watchLive, lumaOf }
