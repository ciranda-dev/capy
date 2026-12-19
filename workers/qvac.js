// Capy's AI worker (QVAC, phase 4) lives in the capy-worker package beside the room worker, the
// same file the phone runs as its second worklet. The window starts this file as
// '/workers/qvac.js' through pear:startWorker, which gives it the same six args.
require('capy-worker/qvac')
