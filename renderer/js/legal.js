// The Terms of Use and the Privacy Policy are pages of Capy's website: main opens them in the
// person's browser (electron/shell.js), so the app itself loads nothing from the web. With no
// site in package.json#capy.site there's nothing to link to, and the links don't show
const bridge = window.bridge
const site = bridge.pkg?.()?.capy?.site

export const hasLegal =
  typeof site === 'string' && site.startsWith('https:') && typeof bridge.openLegal === 'function'

// 'terms' or 'privacy'
export function openLegal(doc) {
  if (hasLegal) bridge.openLegal(doc)
}
