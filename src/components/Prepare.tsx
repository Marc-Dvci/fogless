import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { BookOpen, Check, Plus, Trash2, Upload } from 'lucide-react'
import { catalog, comfortLabels, entry, playableIn, presets, roles, tags, tagVersion } from '../core/plan'
import type { Comfort, Plan, PoolEntry, Role, Scenario, Tag } from '../core/plan'
import { parsePools } from '../core/scenario'
import { activeGame, other, resolveSelection } from '../core/rules'
import type { Selection, Side, Team } from '../core/rules'

export function SelectionEditor({ selection, names, expectedHolder, onApply, label }: {
  selection: Selection; names: Scenario['names']; expectedHolder?: Team; onApply: (selection: Selection) => void; label: string
}) {
  const [holder, setHolder] = useState<Team>(selection.holder ?? expectedHolder ?? 'home')
  const [dimension, setDimension] = useState<'side' | 'order'>(selection.dimension ?? 'order')
  const [side, setSide] = useState<Side>(selection.blue === (dimension === 'side' ? holder : other(holder)) ? 'blue' : 'red')
  const [order, setOrder] = useState<'first' | 'second'>(selection.first === (dimension === 'order' ? holder : other(holder)) ? 'first' : 'second')
  const choosing = expectedHolder ?? holder
  const result = dimension === 'order' ? resolveSelection(choosing, { dimension: 'order', value: order }, { dimension: 'side', value: side })
    : resolveSelection(choosing, { dimension: 'side', value: side }, { dimension: 'order', value: order })
  return <form className="selection-editor" onSubmit={event => { event.preventDefault(); onApply(result) }}>
    <div className="form-grid">
      <label>First Selection holder<select value={choosing} disabled={!!expectedHolder} onChange={event => setHolder(event.target.value as Team)}>
        <option value="home">{names.home}</option><option value="away">{names.away}</option>
      </select></label>
      <label>First Selection dimension<select value={dimension} onChange={event => setDimension(event.target.value as 'side' | 'order')}>
        <option value="order">Pick order</option><option value="side">Map side</option>
      </select></label>
      <label>{names[dimension === 'side' ? choosing : other(choosing)]} map choice
        <select value={side} onChange={event => setSide(event.target.value as Side)}>
          <option value="blue">Blue</option><option value="red">Red</option>
        </select>
      </label>
      <label>{names[dimension === 'order' ? choosing : other(choosing)]} draft choice
        <select value={order} onChange={event => setOrder(event.target.value as 'first' | 'second')}>
          <option value="first">First pick</option><option value="second">Second pick</option>
        </select>
      </label>
    </div>
    <p className="muted text-sm">{names[result.first]} drafts first from {result.blue === result.first ? 'blue' : 'red'}.</p>
    <button className="button secondary" type="submit">{label}</button>
  </form>
}

export function Prepare({ scenario, onChange, onSelection, onNew, onDemo }: {
  scenario: Scenario; onChange: (scenario: Scenario) => void; onSelection: (selection: Selection) => void;
  onNew: (format: 3 | 5) => void; onDemo: () => void
}) {
  const rosterFile = useId()
  const [role, setRole] = useState<Role>('Support')
  const [add, setAdd] = useState('')
  const [reserveRole, setReserveRole] = useState<Role>('Support')
  const [reserveGame, setReserveGame] = useState('')
  const [reserveChampion, setReserveChampion] = useState('')
  const [disabled, setDisabled] = useState('')
  const [status, setStatus] = useState('')
  const { plan, series } = scenario
  const update = (patch: Partial<Plan>) => onChange({ ...scenario, plan: { ...plan, ...patch }, pinned: null })
  const setPool = (pool: PoolEntry[]) => update({ pools: { ...plan.pools, [role]: pool } })
  const game = activeGame(series)
  const previous = series.games.at(-2)?.winner

  function settings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const names = { home: String(form.get('home')).trim(), away: String(form.get('away')).trim() }
    const patch = String(form.get('patch')).trim()
    if (!names.home || !names.away || !patch || names.home === names.away) {
      setStatus('Enter two distinct team names and a patch.')
      return
    }
    onChange({ ...scenario, names, patch })
    setStatus('Series details saved.')
  }

  return <div className="prepare">
    <header className="view-title"><div><h1>Prepare the series</h1><p>File five player pools, a composition and any later-game commitments.</p></div>
      <div className="button-row"><button className="button secondary" onClick={() => onNew(3)}>Blank Bo3</button>
        <button className="button secondary" onClick={() => onNew(5)}>Blank Bo5</button>
        <button className="button secondary" onClick={onDemo}><BookOpen size={16} /> Load Game 4 example</button></div>
    </header>
    <div className="prepare-grid">
      <section className="sheet-block">
        <h2>Series settings</h2>
        <form className="form-grid" onSubmit={settings} key={`${scenario.names.home}/${scenario.names.away}/${scenario.patch}`}>
          <label>Home team<input name="home" defaultValue={scenario.names.home} maxLength={40} required /></label>
          <label>Away team<input name="away" defaultValue={scenario.names.away} maxLength={40} required /></label>
          <label>Patch<input name="patch" defaultValue={scenario.patch} maxLength={24} required /></label>
          <button type="submit" className="button secondary"><Check size={16} /> Save series details</button>
        </form>
        {!game.actions.length && <SelectionEditor names={scenario.names} selection={game.selection} onApply={onSelection}
          expectedHolder={previous && series.entitlement === 'previous-loser' ? other(previous) : undefined} label="Apply First Selection" />}
        <h3>Tournament-disabled champions</h3>
        {series.games.some(item => item.actions.length) ? <p className="muted text-sm">Configure tournament exclusions before the first slot.</p> :
          <div className="inline-form">
            <label>Champion<select value={disabled} onChange={event => setDisabled(event.target.value)}>
              <option value="">Select a champion</option>{catalog.filter(name => !series.disabled.includes(name)).map(name => <option key={name}>{name}</option>)}
            </select></label>
            <button type="button" className="button secondary" disabled={!disabled} onClick={() => {
              onChange({ ...scenario, series: { ...series, disabled: [...series.disabled, disabled] }, pinned: null })
              setDisabled('')
            }}>Disable</button>
          </div>}
        <div className="chips">{series.disabled.map(champion => <button key={champion} className="chip" type="button"
          disabled={series.games.some(item => item.actions.length)} onClick={() =>
            onChange({ ...scenario, series: { ...series, disabled: series.disabled.filter(item => item !== champion) }, pinned: null })}>
          {champion}{!series.games.some(item => item.actions.length) && <span aria-label="Remove">×</span>}
        </button>)}</div>
      </section>
      <section className="sheet-block">
        <h2>Filed lineup</h2>
        <div className="form-grid">
          <label>Coaching team<select value={plan.team} onChange={event => update({ team: event.target.value as Team })}>
            <option value="home">{scenario.names.home}</option><option value="away">{scenario.names.away}</option>
          </select></label>
          <label>Plan game<select value={plan.targetGame} onChange={event => {
            const targetGame = Number(event.target.value)
            update({ targetGame, reserves: plan.reserves.filter(item => item.game > targetGame) })
          }}>{Array.from({ length: series.format }, (_, index) => <option key={index} value={index + 1}>Game {index + 1}</option>)}</select></label>
          {roles.map(item => <label key={item}>{item}<select value={plan.filed[item] ?? ''} onChange={event => {
            const champion = event.target.value || null
            const previous = plan.filed[item]
            const filed = { ...plan.filed, [item]: champion }
            update({ filed, opener: plan.opener === previous && previous !== null ? champion : plan.opener })
          }}><option value="">Open assignment</option>{plan.pools[item].map(option => <option key={option.champion}>{option.champion}</option>)}</select></label>)}
          <label>Intended opener<select value={plan.opener ?? ''} onChange={event => update({ opener: event.target.value || null })}>
            <option value="">Any filed role</option>{[...new Set(Object.values(plan.filed).filter(Boolean))].map(name => <option key={name}>{name}</option>)}
          </select></label>
        </div>
        <h3>Composition capabilities</h3>
        <div className="chips">{Object.entries(presets).map(([name, values]) => <button type="button" key={name} className="chip"
          onClick={() => update({ needs: [...values] })}>{name}</button>)}</div>
        <div className="checks">{tags.map(tag => <label className="check" key={tag}><input type="checkbox" checked={plan.needs.includes(tag)}
          onChange={event => update({ needs: event.target.checked ? [...plan.needs, tag] : plan.needs.filter(item => item !== tag) })} />{tag}</label>)}</div>
      </section>
      <section className="sheet-block wide">
        <div className="section-heading"><div><h2>Player pools</h2><p className="muted text-sm">Coach declarations · {tagVersion} · editable per champion and role</p></div>
          <label className="button secondary file-label" htmlFor={rosterFile}><Upload size={16} /> Import five pools</label>
          <input id={rosterFile} aria-label="Import five pools" className="file-input" type="file" accept=".json,application/json" onChange={async event => {
            const input = event.currentTarget
            const file = input.files?.[0]
            if (!file) return
            try {
              if (file.size > 200_000) throw new Error('Pool file exceeds 200 KB.')
              const pools = parsePools(JSON.parse(await file.text()))
              update({ pools })
              setStatus('Five player pools imported.')
            } catch (error) {
              setStatus(error instanceof Error ? `Pool import rejected. ${error.message}` : 'Pool import rejected.')
            } finally { input.value = '' }
          }} />
        </div>
        <div className="segments role-tabs" role="group" aria-label="Player role">
          {roles.map(item => <button type="button" key={item} aria-pressed={role === item} onClick={() => { setRole(item); setAdd('') }}>{item}</button>)}
        </div>
        <div className="pool-list">
          {plan.pools[role].map(item => {
            const change = (patch: Partial<PoolEntry>) => setPool(plan.pools[role].map(row => row.champion === item.champion ? { ...row, ...patch } : row))
            return <div key={item.champion} className="pool-row">
              <strong>{item.champion}</strong>
              <label className="inline-label">Comfort<select aria-label={`${item.champion} comfort`} value={item.comfort}
                onChange={event => change({ comfort: Number(event.target.value) as Comfort })}>
                {comfortLabels.map((label, index) => <option value={index} key={label}>{label}</option>)}
              </select></label>
              <label className="check"><input type="checkbox" checked={item.excluded} aria-label={`Exclude ${item.champion}`}
                onChange={event => change({ excluded: event.target.checked })} />Exclude</label>
              <details><summary>Capabilities &amp; games</summary><div className="checks">{tags.map((tag: Tag) =>
                <label key={tag} className="check"><input type="checkbox" checked={item.tags.includes(tag)} onChange={event =>
                  change({ tags: event.target.checked ? [...item.tags, tag] : item.tags.filter(value => value !== tag) })} />{tag}</label>)}</div>
                <div className="checks">{Array.from({ length: series.format }, (_, index) => index + 1).map(game =>
                  <label key={game} className="check"><input type="checkbox" checked={!item.games || item.games.includes(game)} onChange={event => {
                    const all = Array.from({ length: series.format }, (_, index) => index + 1)
                    const previous = item.games ?? all
                    const games = event.target.checked ? [...previous, game] : previous.filter(value => value !== game)
                    change({ games })
                  }} />Game {game}</label>)}</div>
              </details>
              <button type="button" className="icon-button" aria-label={`Remove ${item.champion} from ${role}`}
                onClick={() => setPool(plan.pools[role].filter(row => row.champion !== item.champion))}><Trash2 size={16} /></button>
            </div>
          })}
          {!plan.pools[role].length && <p className="muted">Add champions to the {role.toLowerCase()} pool.</p>}
        </div>
        <div className="inline-form">
          <label>Add champion<select value={add} onChange={event => setAdd(event.target.value)}><option value="">Select a champion</option>
            {catalog.filter(champion => !plan.pools[role].some(item => item.champion === champion)).map(champion => <option key={champion}>{champion}</option>)}
          </select></label>
          <button type="button" className="button secondary" disabled={!add} onClick={() => { setPool([...plan.pools[role], entry(add)]); setAdd('') }}><Plus size={16} /> Add to {role}</button>
        </div>
      </section>
      <section className="sheet-block wide">
        <h2>Later-game reserves</h2>
        {plan.reserves.map(reserve => <div key={`${reserve.game}/${reserve.role}`} className="reserve-edit">
          <strong>Game {reserve.game} · {reserve.role} · {reserve.champion}</strong>
          <label className="check"><input type="checkbox" checked={reserve.protected} onChange={event =>
            update({ reserves: plan.reserves.map(item => item === reserve ? { ...item, protected: event.target.checked } : item) })} />Protect this slot</label>
          <button type="button" className="icon-button" aria-label={`Remove ${reserve.champion} reserve`}
            onClick={() => update({ reserves: plan.reserves.filter(item => item !== reserve) })}><Trash2 size={16} /></button>
        </div>)}
        {plan.targetGame < series.format && <div className="inline-form">
          <label>Reserve game<select value={reserveGame} onChange={event => {
            setReserveGame(event.target.value)
            setReserveChampion('')
          }}>
            <option value="">Select game</option>{Array.from({ length: series.format - plan.targetGame }, (_, index) => plan.targetGame + index + 1)
              .map(number => <option key={number} value={number}>Game {number}</option>)}
          </select></label>
          <label>Reserve role<select value={reserveRole} onChange={event => { setReserveRole(event.target.value as Role); setReserveChampion('') }}>
            {roles.map(item => <option key={item}>{item}</option>)}
          </select></label>
          <label>Reserve champion<select value={reserveChampion} onChange={event => setReserveChampion(event.target.value)}>
            <option value="">Select champion</option>{plan.pools[reserveRole].filter(item => playableIn(item, Number(reserveGame))).map(item =>
              <option key={item.champion}>{item.champion}</option>)}
          </select></label>
          <button type="button" className="button secondary" disabled={!reserveChampion || Number(reserveGame) <= plan.targetGame}
            onClick={() => {
              const game = Number(reserveGame)
              update({ reserves: [...plan.reserves.filter(item => item.game !== game || item.role !== reserveRole),
                { game, role: reserveRole, champion: reserveChampion, protected: true }] })
              setReserveChampion('')
            }}><Plus size={16} /> File reserve</button>
        </div>}
      </section>
    </div>
    <p role="status" className="prepare-status">{status}</p>
  </div>
}
