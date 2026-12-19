// What to say when the system keeps the microphone or the camera from Capy (getUserMedia's
// NotAllowedError), and when a camera won't start (NotReadableError: another app may hold it, or
// the system or its driver failed; nothing tells which). The place to allow it is named only on
// the systems that have that place: macOS's System Settings, Windows' Settings; on Linux (a snap
// says more, media/snap.js) the line names none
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

export function cameraBusy() {
  return t('The camera couldn’t start. Another app may be using it.')
}
