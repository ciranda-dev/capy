import { createDeepFilterNetAudioWorklet } from '../../vendor/deepfilternet/dist/deepfilternet.js'
import * as settings from '../settings.js'

export function denoising() {
  return settings.get('noiseSuppression') !== false
}

// DeepFilterNet3 on this computer; the microphone goes through as it is when it is off, fails or can't keep up
export async function connectDenoised(context, source, sink, { onSlow } = {}) {
  if (!denoising()) return source.connect(sink)
  let worklet = null
  const bypass = () => {
    if (!worklet) return
    source.disconnect(worklet.node)
    worklet.dispose()
    worklet = null
    source.connect(sink)
  }
  try {
    worklet = await createDeepFilterNetAudioWorklet(context, {
      // one frame of the gate's lookahead, not three: 51 ms added instead of 71
      pauseGateLookaheadFrames: 1,
      onOverload: () => {
        if (!worklet) return
        bypass()
        onSlow?.()
      }
    })
  } catch (err) {
    console.error('noise suppression:', err)
    return source.connect(sink)
  }
  worklet.ready.catch((err) => {
    if (context.state === 'closed') return
    console.error('noise suppression:', err)
    bypass()
  })
  worklet.node.port.addEventListener('message', ({ data }) => {
    if (data.type !== 'error') return
    console.error('noise suppression:', data.message)
    bypass()
  })
  worklet.node.addEventListener('processorerror', bypass)
  source.connect(worklet.node).connect(sink)
}
