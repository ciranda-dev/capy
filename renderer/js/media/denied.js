import { t } from '../i18n.js'

function platform() {
  try {
    return window.bridge?.platform || ''
  } catch {
    return ''
  }
}

export function micDenied() {
  const os = platform()
  if (os === 'darwin') {
    return t(
      "Capy can't use the microphone. Allow it in System Settings → Privacy & Security → Microphone."
    )
  }
  if (os === 'win32') {
    return t(
      "Capy can't use the microphone. Allow it in Windows Settings → Privacy & security → Microphone."
    )
  }
  return t(
    "Capy can't use the microphone. Check that your system lets apps use it, then try again."
  )
}

export function cameraDenied() {
  const os = platform()
  if (os === 'darwin') {
    return t(
      "Capy can't use the camera. Allow it in System Settings → Privacy & Security → Camera."
    )
  }
  if (os === 'win32') {
    return t(
      "Capy can't use the camera. Allow it in Windows Settings → Privacy & security → Camera."
    )
  }
  return t("Capy can't use the camera. Check that your system lets apps use it, then try again.")
}

export function micManaged() {
  return t(
    "Capy can't use the microphone. It's turned off on this Mac by its administrator or by Screen Time."
  )
}

export function cameraManaged() {
  return t(
    "Capy can't use the camera. It's turned off on this Mac by its administrator or by Screen Time."
  )
}

export function micRefused(err) {
  if (err?.name === 'SecurityError') return micManaged()
  return err?.name === 'NotAllowedError' ? micDenied() : null
}

export function cameraRefused(err) {
  if (err?.name === 'SecurityError') return cameraManaged()
  return err?.name === 'NotAllowedError' ? cameraDenied() : null
}

export function cameraBusy() {
  return t('The camera couldn’t start. Another app may be using it.')
}
