// Capy's PDF worker (11.18, 1.0.21) lives in the capy-worker package beside the room worker, the
// same file the phone runs as a worklet of its own: it reads a PDF someone presents, in a process
// that holds no key and nothing of the rooms, and the window kills it when an answer is late. The
// window starts this file as '/workers/pdf.js' through pear:startWorker (the same six args, which it
// doesn't read) and stops it through pear:stopWorker.
require('capy-worker/pdf')
