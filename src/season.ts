export type Season = 'spring' | 'summer' | 'autumn' | 'winter'
export type Light = 'day' | 'evening'

const SEASONS: Season[] = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter']
const SOUTH = /^(Australia|Antarctica)\/|Auckland|Sao_Paulo|Buenos_Aires|Argentina|Santiago|Montevideo|Johannesburg|Harare|Maputo/

export function seasonOf(d: Date, zone = Intl.DateTimeFormat().resolvedOptions().timeZone): Season {
  return SEASONS[(d.getMonth() + (SOUTH.test(zone) ? 6 : 0)) % 12]
}

/** The first day of the season we are in, as 2026-12-01. */
export function seasonStart(d: Date): string {
  const now = seasonOf(d)
  let start = new Date(d.getFullYear(), d.getMonth(), 1)
  while (seasonOf(new Date(start.getFullYear(), start.getMonth() - 1, 1)) === now) {
    start = new Date(start.getFullYear(), start.getMonth() - 1, 1)
  }
  return `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-01`
}

export type LightChoice = 'auto' | Light
export const lightChoice = (): LightChoice => (localStorage.getItem('light') as LightChoice) || 'auto'

export function lightNow(choice = lightChoice(), d = new Date()): Light {
  if (choice !== 'auto') return choice
  const h = d.getHours()
  return h >= 7 && h < 18 ? 'day' : 'evening'
}

export function applyMood() {
  const root = document.documentElement
  root.dataset.season = seasonOf(new Date())
  root.dataset.light = lightNow()
  const wall = getComputedStyle(root).getPropertyValue('--wall').trim()
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', wall)
}

export function setLight(choice: LightChoice) {
  localStorage.setItem('light', choice)
  applyMood()
}
