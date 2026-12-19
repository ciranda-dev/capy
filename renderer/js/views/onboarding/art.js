// Static art for onboarding and the tour, from the design mockup: Capy the capybara (the
// flat face with cheeks) and the quest log's check. Capy's art is a function: its name
// for screen readers is in the language of the moment it is drawn (16n)
import { t } from '../../i18n.js'

export const capyArt =
  () => `<svg class="ob-capy__art" viewBox="0 0 32 32" role="img" aria-label="${t('Capy the capybara')}">
  <circle cx="9" cy="8" r="3.2" style="fill: var(--accent-deep)" />
  <circle cx="23" cy="8" r="3.2" style="fill: var(--accent-deep)" />
  <rect x="4" y="7" width="24" height="21" rx="10" style="fill: var(--accent)" />
  <ellipse cx="16" cy="21.5" rx="7.5" ry="5" style="fill: var(--accent-light)" />
  <path class="ob-capy__eyes" d="M10 15.5q1.5-1.3 3 0M19 15.5q1.5-1.3 3 0" style="stroke: var(--accent-ink)" stroke-width="1.6" fill="none" stroke-linecap="round" />
  <circle cx="14" cy="20.5" r="1" style="fill: var(--accent-ink)" />
  <circle cx="18" cy="20.5" r="1" style="fill: var(--accent-ink)" />
  <ellipse cx="8" cy="19" rx="1.6" ry="1" style="fill: var(--look-4)" opacity="0.7" />
  <ellipse cx="24" cy="19" rx="1.6" ry="1" style="fill: var(--look-4)" opacity="0.7" />
</svg>`

const STROKE =
  'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"'

export const CHECK = `<svg class="icon" ${STROKE}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>`
