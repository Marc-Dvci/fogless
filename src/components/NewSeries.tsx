import { useState } from 'react'
import type { Pack } from '../core/pack'
import type { SeriesState } from '../core/series'

type Props = { pack: Pack; us: string; them: string; onStart: (series: SeriesState, us: string) => void }

/** Set up a blank series between any two teams the pack knows. */
export function NewSeries({ pack, us, them, onStart }: Props) {
  const teams = Object.entries(pack.scout).sort((a, b) => a[1].region.localeCompare(b[1].region) || a[1].name.localeCompare(b[1].name))
  const [ours, setOurs] = useState(us)
  const [theirs, setTheirs] = useState(them)
  const [bestOf, setBestOf] = useState<3 | 5>(5)
  const [blue, setBlue] = useState<'us' | 'them'>('them')
  const [first, setFirst] = useState<'us' | 'them'>('us')
  const pick = (who: 'us' | 'them') => (who === 'us' ? ours : theirs)
  const options = teams.map(([id, s]) => <option key={id} value={id}>{s.name} · {s.region}</option>)
  return (
    <details className="new-series">
      <summary>New series</summary>
      <form onSubmit={e => {
        e.preventDefault()
        if (ours === theirs) return
        onStart({ bestOf, teams: [ours, theirs], games: [{ blue: pick(blue), first: pick(first), actions: [], winner: null }] }, ours)
        ;(e.currentTarget.parentElement as HTMLDetailsElement).open = false
      }}>
        <label>Your team<select value={ours} onChange={e => setOurs(e.target.value)}>{options}</select></label>
        <label>Opponent<select value={theirs} onChange={e => setTheirs(e.target.value)}>{options}</select></label>
        <label>Format<select value={bestOf} onChange={e => setBestOf(Number(e.target.value) as 3 | 5)}><option value={3}>Best of 3</option><option value={5}>Best of 5</option></select></label>
        <label>Blue side<select value={blue} onChange={e => setBlue(e.target.value as 'us' | 'them')}><option value="us">Your team</option><option value="them">Opponent</option></select></label>
        <label>Drafts first<select value={first} onChange={e => setFirst(e.target.value as 'us' | 'them')}><option value="us">Your team</option><option value="them">Opponent</option></select></label>
        <button type="submit" className="primary" disabled={ours === theirs}>Start Game 1</button>
      </form>
    </details>
  )
}
