// A short line at the bottom centre of the window, like Telegram's "Link copied to clipboard".
// Used rarely: a control that can show its own result (Copy invite turns into "Copied") does
// that instead. toast('Room created', { action: { label: 'Undo', run } })
export function toast(text, { action = null, duration = 2600 } = {}) {
  const host = document.getElementById('toasts')
  host.replaceChildren() // one at a time, the newest wins
  const element = document.createElement('div')
  element.className = 'toast'
  element.textContent = text

  if (action) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'btn btn--sm btn--quiet toast__action'
    button.textContent = action.label
    button.addEventListener('click', () => {
      action.run()
      dismiss()
    })
    element.append(button)
  }

  host.append(element)
  let timer = setTimeout(dismiss, duration)
  element.addEventListener('mouseenter', () => clearTimeout(timer))
  element.addEventListener('mouseleave', () => {
    timer = setTimeout(dismiss, 1200)
  })

  function dismiss() {
    clearTimeout(timer)
    element.classList.add('toast--leaving')
    setTimeout(() => element.remove(), 200)
  }
  return dismiss
}
