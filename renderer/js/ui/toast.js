export function toast(text, { action = null, duration = 2600 } = {}) {
  const host = document.getElementById('toasts')
  host.replaceChildren()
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
