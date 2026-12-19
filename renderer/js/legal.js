const bridge = window.bridge
const site = bridge.pkg?.()?.capy?.site

export const hasLegal =
  typeof site === 'string' && site.startsWith('https:') && typeof bridge.openLegal === 'function'

export function openLegal(doc) {
  if (hasLegal) bridge.openLegal(doc)
}
