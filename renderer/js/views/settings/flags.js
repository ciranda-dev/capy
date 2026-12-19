// The flags on Settings → Appearance's language cards: Capy's own SVG art, one per language, drawn on a 48 × 48
// board and clipped to a circle by the card (css/settings-appearance.css). Never a flag font and never an image from the web: they
// are shapes in this file. Arabic has no country's own flag (Modern Standard belongs to none): it is the Arab League's.
const SVG = 'http://www.w3.org/2000/svg'

const FLAGS = {
  // The United States: stripes 5.4 high, a blue canton with stars
  en: `
    <rect width="48" height="48" fill="#ffffff"/>
    <g fill="#b22234">
      <rect y="0" width="48" height="5.4"/><rect y="10.8" width="48" height="5.4"/>
      <rect y="21.6" width="48" height="5.4"/><rect y="32.4" width="48" height="5.4"/>
      <rect y="43.2" width="48" height="5.4"/>
    </g>
    <rect width="24" height="26.8" fill="#3c3b6e"/>
    <g fill="#ffffff">
      <circle cx="12" cy="5" r="1.45"/><circle cx="19.1" cy="5" r="1.45"/>
      <circle cx="8.6" cy="10" r="1.45"/><circle cx="15.5" cy="10" r="1.45"/>
      <circle cx="5" cy="14.8" r="1.45"/><circle cx="12" cy="14.8" r="1.45"/>
      <circle cx="19.1" cy="14.8" r="1.45"/>
      <circle cx="8.6" cy="19.8" r="1.45"/><circle cx="15.5" cy="19.8" r="1.45"/>
    </g>`,
  // Brazil: a yellow diamond and a blue disc with its band, on green
  'pt-BR': `
    <rect width="48" height="48" fill="#439e49"/>
    <path d="M4.3 24 24 7.3 43.7 24 24 40.7Z" fill="#fcdd48" stroke="#fcdd48" stroke-width="1" stroke-linejoin="round"/>
    <circle cx="24" cy="24.2" r="9.5" fill="#12307a"/>
    <path d="M14.8 21.6Q24.5 17.4 33.6 24.6" fill="none" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round"/>`,
  // Spain: red, yellow, red in a 1 : 2 : 1 ratio, with a small shield mark
  es: `
    <rect width="48" height="48" fill="#a32a25"/>
    <rect y="12" width="48" height="24" fill="#e8bc3c"/>
    <rect x="11" y="18.4" width="6.8" height="11.8" rx="2" fill="#b5432a"/>`,
  // Arabic: the Arab League's flag, which is what language pickers use for Arabic (Duolingo's
  // course, the flag-icons set's `arab`): Modern Standard Arabic belongs to no one country. Drawn
  // plainly: the green field and the white seal (22 links, two olive branches, a crescent and a
  // line of script; the name itself isn't drawn)
  ar: `
    <rect width="48" height="48" fill="#1f7a4d"/>
    <circle cx="24" cy="24" r="14.6" fill="none" stroke="#ffffff" stroke-width="2" stroke-dasharray="2.5 1.6"/>
    <g fill="none" stroke="#ffffff" stroke-width="1.1" stroke-linecap="round">
      <path d="M23.2 34.8A10.8 10.8 0 0 1 14.6 20.8"/><path d="M24.8 34.8A10.8 10.8 0 0 0 33.4 20.8"/>
    </g>
    <g fill="#ffffff"><ellipse cx="19.6" cy="34.9" rx="2" ry="0.9" transform="rotate(-123 19.6 34.9)"/><ellipse cx="15.2" cy="31.9" rx="2" ry="0.9" transform="rotate(-97 15.2 31.9)"/><ellipse cx="12.7" cy="27.3" rx="2" ry="0.9" transform="rotate(-71 12.7 27.3)"/><ellipse cx="12.4" cy="22.0" rx="2" ry="0.9" transform="rotate(-45 12.4 22.0)"/><ellipse cx="14.5" cy="17.1" rx="2" ry="0.9" transform="rotate(-19 14.5 17.1)"/><ellipse cx="28.4" cy="34.9" rx="2" ry="0.9" transform="rotate(-57 28.4 34.9)"/><ellipse cx="32.8" cy="31.9" rx="2" ry="0.9" transform="rotate(-83 32.8 31.9)"/><ellipse cx="35.3" cy="27.3" rx="2" ry="0.9" transform="rotate(-109 35.3 27.3)"/><ellipse cx="35.6" cy="22.0" rx="2" ry="0.9" transform="rotate(-135 35.6 22.0)"/><ellipse cx="33.5" cy="17.1" rx="2" ry="0.9" transform="rotate(-161 33.5 17.1)"/></g>
    <path d="M16 22.4A8.6 8.6 0 0 0 32 22.4A10.6 10.6 0 0 1 16 22.4Z" fill="#ffffff"/>
    <path d="M18.6 22.2Q21.4 18.8 23.8 21.6T29.4 19.4M26.2 14.8V20M20.6 17.6V20.4" fill="none" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round"/>`
}

const LABELS = { ar: 'Arabic (Modern Standard)' }

// The flag of a language code as an <svg> (decorative: the card's name says what it is, and the
// Arabic one is a league's, not a country's, so it says what it stands for)
export function flag(code) {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '0 0 48 48')
  svg.setAttribute('focusable', 'false')
  if (LABELS[code]) {
    // The Arab League's flag is not a country's a reader knows: it says what it stands for, in
    // English like the card's Latin name (never translated, so the way back is readable in any language)
    svg.setAttribute('role', 'img')
    svg.setAttribute('aria-label', LABELS[code])
    svg.setAttribute('lang', 'en')
  } else {
    svg.setAttribute('aria-hidden', 'true')
  }
  svg.classList.add('lang-flag__art')
  svg.innerHTML = FLAGS[code] || FLAGS.en // static art, no peer data
  return svg
}
