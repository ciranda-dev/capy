const { PANEL } = require('./consts')
const { lumaOf } = require('./page')

// How many clips this app's worker opened (each answers a clip-start): none until Send
function started(h) {
  return h.worker.counts['clip-started'] || 0
}

function count(h, selector) {
  return h.js((sel) => document.querySelectorAll(sel).length, selector)
}

function ready(h, what) {
  return h.expect(
    (sel) => {
      const panel = document.querySelector(sel)
      return panel && !panel.hidden && panel.dataset.state === 'ready'
    },
    what,
    { ms: 30000, args: [PANEL] }
  )
}

function recordingNow(h, what) {
  return h.expect(
    (sel) => {
      const panel = document.querySelector(sel)
      return (
        panel.dataset.state === 'recording' &&
        /nothing is sent yet/.test(panel.querySelector('.recorder__status').textContent) &&
        !panel.querySelector('.recorder__cancel').hidden
      )
    },
    what,
    { ms: 30000, args: [PANEL] }
  )
}

// The recording shown to check: it plays from pieces in a MediaSource that then knows its
// length, with Discard, Record again and Send and no record button
function reviewing(h, what, by = h) {
  return by.expect(
    (sel) => {
      const panel = document.querySelector(sel)
      const take = panel.querySelector('.recorder__take')
      const text = (s) => panel.querySelector(s).textContent.trim()
      return panel.dataset.state === 'review' &&
        !take.hidden &&
        panel.querySelector('.recorder__record').hidden &&
        !panel.querySelector('.recorder__send').hidden &&
        !panel.querySelector('.recorder__retake').hidden &&
        Number.isFinite(take.duration) &&
        take.duration > 0.5
        ? {
            status: text('.recorder__status'),
            discard: text('.recorder__cancel'),
            again: text('.recorder__retake'),
            send: text('.recorder__send')
          }
        : null
    },
    what,
    { ms: 20000, args: [PANEL] }
  )
}

// The panel is closed
function closed(h, what, ms) {
  return h.expect((sel) => document.querySelector(sel).hidden, what, { ms, args: [PANEL] })
}

function fmt(light) {
  return `mean ${light.mean.toFixed(1)}, max ${Math.round(light.max)}`
}

// Puts lumaOf in the page, as window.lumaOf
function install(h) {
  return h.js(`window.lumaOf = ${lumaOf}; true`)
}

module.exports = { started, count, ready, recordingNow, reviewing, closed, fmt, install }
