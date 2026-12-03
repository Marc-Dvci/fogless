import type { Counts } from '../core/pack'

type Props = {
  cells?: Counts
  grid: number
  tone?: 'us' | 'them'
  label: string
  startTop?: number
  startBot?: number
  side?: 'blue' | 'red'
}

const SIZE = 300
const to = (x: number, y: number) => [x / 15_000 * SIZE, SIZE - y / 15_000 * SIZE] as const

const CAMPS: [number, number][] = [
  [3821, 8101], [2288, 8448], [3783, 6495], [6990, 5461], [7772, 4028], [8394, 2641],
  [7101, 10900], [6476, 12142], [7852, 9479], [11008, 8387], [11032, 6990], [12703, 6444],
]

/** A schematic Summoner's Rift with a density layer in a 12 by 12 grid. */
export function RiftMap({ cells = {}, grid, tone = 'them', label, startTop, startBot, side }: Props) {
  const max = Math.max(1, ...Object.values(cells))
  const step = SIZE / grid
  const lane = (points: [number, number][]) => points.map(([x, y]) => to(x, y).join(',')).join(' ')
  const startTotal = (startTop ?? 0) + (startBot ?? 0)
  return (
    <figure className="rift">
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={label}>
        <rect x="0" y="0" width={SIZE} height={SIZE} rx="14" className="rift-ground" />
        <line x1="0" y1="0" x2={SIZE} y2={SIZE} className="rift-river" />
        <polyline points={lane([[1100, 3000], [1100, 13900], [12000, 13900]])} className="rift-lane" />
        <polyline points={lane([[3000, 1100], [13900, 1100], [13900, 12000]])} className="rift-lane" />
        <line {...{ x1: to(2600, 2600)[0], y1: to(2600, 2600)[1], x2: to(12400, 12400)[0], y2: to(12400, 12400)[1] }} className="rift-lane" />
        <circle cx={to(1200, 1200)[0]} cy={to(1200, 1200)[1]} r="26" className="rift-base is-blue" />
        <circle cx={to(13800, 13800)[0]} cy={to(13800, 13800)[1]} r="26" className="rift-base is-red" />
        {CAMPS.map(([x, y], i) => <circle key={i} cx={to(x, y)[0]} cy={to(x, y)[1]} r="3.2" className="rift-camp" />)}
        {Object.entries(cells).map(([key, value]) => {
          const index = Number(key)
          const col = index % grid
          const row = Math.floor(index / grid)
          return (
            <rect key={key} x={col * step + 1} y={SIZE - (row + 1) * step + 1} width={step - 2} height={step - 2} rx="4"
              className={`rift-cell is-${tone}`} style={{ opacity: 0.18 + 0.72 * (value / max) }}>
              <title>{value}</title>
            </rect>
          )
        })}
        {side && startTotal > 0 && (
          <g className="rift-start">
            <text x={to(...(side === 'blue' ? [3300, 9900] : [6200, 12300]) as [number, number])[0]}
              y={to(...(side === 'blue' ? [3300, 9900] : [6200, 12300]) as [number, number])[1]} textAnchor="middle">
              start {startTop}/{startTotal}
            </text>
            <text x={to(...(side === 'blue' ? [9200, 3100] : [12100, 6100]) as [number, number])[0]}
              y={to(...(side === 'blue' ? [9200, 3100] : [12100, 6100]) as [number, number])[1]} textAnchor="middle">
              start {startBot}/{startTotal}
            </text>
          </g>
        )}
        <text x="10" y={SIZE - 10} className="rift-corner">Blue</text>
        <text x={SIZE - 10} y="20" textAnchor="end" className="rift-corner">Red</text>
      </svg>
      <figcaption>{label}</figcaption>
    </figure>
  )
}
