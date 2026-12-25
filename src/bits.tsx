import { useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { RIBBONS, type CharmName, type Reader, type RibbonColour } from '../shared/types.ts'

const ICONS = {
  search: ['............', '...####.....', '..#....#....', '.#......#...', '.#......#...', '.#......#...', '.#......#...', '..#....#....', '...######...', '........##..', '.........##.', '............'],
  scan: ['............', '.###....###.', '.#........#.', '.#.#.##.#.#.', '...#.##.#...', '...#.##.#...', '...#.##.#...', '...#.##.#...', '.#.#.##.#.#.', '.#........#.', '.###....###.', '............'],
  plus: ['............', '............', '.....##.....', '.....##.....', '.....##.....', '..########..', '..########..', '.....##.....', '.....##.....', '.....##.....', '............', '............'],
  basket: ['............', '....####....', '...#....#...', '..#......#..', '.##########.', '.#..#..#..#.', '.##########.', '..#..#..#...', '..########..', '...#..#.#...', '...######...', '............'],
  gear: ['............', '.....##.....', '..#.####.#..', '...######...', '..##....##..', '.###....###.', '.###....###.', '..##....##..', '...######...', '..#.####.#..', '.....##.....', '............'],
  close: ['............', '............', '..##....##..', '...##..##...', '....####....', '.....##.....', '....####....', '...##..##...', '..##....##..', '............', '............', '............'],
  map: ['............', '.##..##..##.', '.#.##..##.#.', '.#..#..#..#.', '.#..#..#..#.', '.#..#..#..#.', '.#..#..#..#.', '.#..#..#..#.', '.#..#..#..#.', '.#.##..##.#.', '.##..##..##.', '............'],
  glass: ['............', '..########..', '...#....#...', '...#....#...', '...##..##...', '....####....', '.....##.....', '....#..#....', '...#.##.#...', '...######...', '..########..', '............'],
  dice: ['............', '.##########.', '.#........#.', '.#.##..##.#.', '.#.##..##.#.', '.#........#.', '.#........#.', '.#.##..##.#.', '.#.##..##.#.', '.#........#.', '.##########.', '............'],
  stamp: ['....####....', '..##....##..', '.#........#.', '.#......#.#.', '#......##..#', '#.#...##...#', '#.##.##....#', '#..###.....#', '.#..#.....#.', '.#........#.', '..##....##..', '....####....'],
} as const
export type IconName = keyof typeof ICONS

/** What was chosen last time on this device. */
export const remember = <T,>(key: string, start: T) => {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? start
  } catch {
    return start
  }
}
/** Like useState, but the choice is still there next time. */
export function useKept<T>(key: string, start: T) {
  const [value, setValue] = useState<T>(() => remember(key, start))
  useEffect(() => localStorage.setItem(key, JSON.stringify(value)), [key, value])
  return [value, setValue] as const
}

export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  const d = ICONS[name].flatMap((row, y) => [...row.matchAll(/#+/g)].map((m) => `M${m.index} ${y}h${m[0].length}v1h-${m[0].length}z`)).join('')
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" shapeRendering="crispEdges" aria-hidden="true" fill="currentColor">
      <path d={d} />
    </svg>
  )
}

/** The site can live in a folder, such as /our-bookshelf/, so pictures are found from there. */
export const art = (name: string) => `${import.meta.env.BASE_URL}art/${name}.png`

export const Charm = ({ name, size = 24 }: { name: CharmName; size?: number }) => (
  <img className="charm" src={art(`charm-${name}`)} width={size} height={size} alt="" />
)

export const ribbonStyle = (r: RibbonColour) => ({ '--ribbon': RIBBONS[r] }) as CSSProperties

/** The same little strip that hangs under a book, used wherever a reader is named. */
export const RibbonMark = ({ reader }: { reader: Reader }) => (
  <span className={`ribbon-mark cut-${reader.id}`} style={ribbonStyle(reader.ribbon)} aria-hidden="true" />
)

export function Button({
  children, icon, kind = 'plain', ...rest
}: { children: ReactNode; icon?: IconName; kind?: 'plain' | 'main' | 'quiet' | 'danger' } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={`btn btn-${kind}`} {...rest}>
      {icon && <Icon name={icon} size={18} />}
      {children}
    </button>
  )
}

let panels: HTMLDialogElement[] = []
const watching = new Set<() => void>()
const setPanels = (next: HTMLDialogElement[]) => {
  panels = next
  watching.forEach((w) => w())
}
/** The dialog on top, if there is one. Nothing outside it can be pressed while it is open. */
export const useTopPanel = (): HTMLDialogElement | null =>
  useSyncExternalStore(
    (w) => {
      watching.add(w)
      return () => watching.delete(w)
    },
    () => panels.at(-1) ?? null,
  )

/** A dialog in the browser's own top layer, so focus, Escape and screen readers all behave. */
export function Panel({
  title, onClose, className = '', children, hideTitle,
}: { title: string; onClose: () => void; className?: string; children: ReactNode; hideTitle?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current!
    const before = document.activeElement as HTMLElement | null
    if (!d.open) d.showModal()
    setPanels([...panels, d])
    // Start in the field you'd want, or else at the top, not on the Close button.
    ;(d.querySelector<HTMLElement>('[data-first]') ?? inner.current)?.focus({ preventScroll: true })
    return () => {
      setPanels(panels.filter((p) => p !== d))
      d.close()
      // Back to the book or button that opened this.
      before?.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className={`panel ${className}`}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onMouseDown={(e) => e.target === ref.current && onClose()}
    >
      <div className="panel-in" ref={inner} tabIndex={-1}>
        <div className={hideTitle ? 'panel-head bare' : 'panel-head'}>
          <h2 id={id} className={hideTitle ? 'sr' : ''}>{title}</h2>
          <button type="button" className="close" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

const HEART = 'M1 1h2v1h1v1h1v-1h1v-1h2v1h1v3h-1v1h-1v1h-1v1h-1v1h-1v-1h-1v-1h-1v-1h-1v-1h-1v-3h1z'

export function Hearts({ value, size = 18 }: { value: number | null; size?: number }) {
  const id = useId()
  return (
    <span className="hearts" role="img" aria-label={value ? `${value / 2} out of 5 hearts` : 'No hearts yet'}>
      {[0, 1, 2, 3, 4].map((i) => {
        const fill = Math.max(0, Math.min(2, (value ?? 0) - i * 2))
        return (
          <svg key={i} width={size} height={size} viewBox="0 0 9 9" shapeRendering="crispEdges" aria-hidden="true">
            <clipPath id={`${id}${i}`}>
              <rect width={fill === 1 ? 4.5 : fill ? 9 : 0} height="9" />
            </clipPath>
            <path className="heart-empty" d={HEART} />
            <g clipPath={`url(#${id}${i})`}>
              <path className="heart-full" d={HEART} />
              <path className="heart-shine" d="M2 2h1v1h-1z" />
            </g>
          </svg>
        )
      })}
    </span>
  )
}

/** Hearts you can set with a tap, a drag or the arrow keys, half a heart at a time. */
export function HeartsInput({ value, onChange, label }: { value: number | null; onChange: (v: number | null) => void; label: string }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  const say = (n: number) => (n ? `${n / 2} out of 5 hearts` : 'No hearts yet')
  const commit = (n: number | null) => n !== value && onChange(n)
  return (
    <span className="hearts-input">
      <Hearts value={draft} size={27} />
      <input
        type="range" min={0} max={10} step={1} value={draft ?? 0} aria-label={label} aria-valuetext={say(draft ?? 0)}
        onChange={(e) => setDraft(Number(e.target.value) || null)}
        onPointerDown={(e) => {
          // Land on the half heart under the finger, not where the browser thinks the handle is.
          const box = e.currentTarget.getBoundingClientRect()
          setDraft(Math.max(1, Math.ceil(((e.clientX - box.left) / box.width) * 10)) || null)
        }}
        onPointerUp={() => commit(draft)}
        onKeyUp={() => commit(draft)}
        onBlur={() => commit(draft)}
      />
      {value !== null && (
        <button type="button" className="link small" onClick={() => onChange(null)}>
          Clear
        </button>
      )}
    </span>
  )
}

export function Choice<T extends string>({
  label, options, value, onChange, hideLabel,
}: { label: string; options: Record<T, string>; value: T; onChange: (v: T) => void; hideLabel?: boolean }) {
  return (
    <label className="choice">
      <span className={hideLabel ? 'sr' : ''}>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {(Object.keys(options) as T[]).map((k) => (
          <option key={k} value={k}>{options[k]}</option>
        ))}
      </select>
    </label>
  )
}

export function Tick({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="tick">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  )
}
