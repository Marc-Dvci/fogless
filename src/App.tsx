import { useEffect, useRef, useState } from 'react'
import { ArrowDownToLine, BookOpen, ClipboardList, Download, FileUp, History, Info, Redo2, Route, Swords, Undo2 } from 'lucide-react'
import { Brief } from './components/Brief'
import { DraftBoard } from './components/DraftBoard'
import { Prepare, SelectionEditor } from './components/Prepare'
import { ChampionPicker, RepairComparison } from './components/Rehearse'
import { Scouting } from './components/Scouting'
import { demoScenario, newScenario } from './core/plan'
import { patchCatalog, patchProfile } from './core/patch'
import { exportHandoff, matchesHandoffBuild } from './core/handoff'
import type { Scenario } from './core/plan'
import type { Branch } from './core/repair'
import { activeGame, isTerminal, lockouts, other, score, transition, turn } from './core/rules'
import type { Champion, Decision, Series, Team } from './core/rules'
import { importHandoff, parseScenario } from './core/scenario'
import { scoutingCutoff } from './core/scouting'
import { useRepairs, useWorkspace } from './useWorkspace'

type View = 'Prepare' | 'Rehearse' | 'Brief'
const screens = [{ name: 'Prepare', icon: ClipboardList }, { name: 'Rehearse', icon: Swords }, { name: 'Brief', icon: BookOpen }] as const

export function App() {
  const { timeline, dispatch, storageStatus, hydrated } = useWorkspace()
  const scenario = timeline.current
  const [view, setView] = useState<View>('Rehearse')
  const [preview, setPreview] = useState<Branch | null>(null)
  const [gameView, setGameView] = useState<number | null>(null)
  const [historical, setHistorical] = useState<Series | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [reserveFocus, setReserveFocus] = useState<Champion | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const about = useRef<HTMLDialogElement>(null)
  const main = useRef<HTMLElement>(null)
  const { series, names, plan } = scenario
  const ready = useRepairs(scenario, timeline.revision)
  const choice = preview ?? scenario.pinned ?? 'keep'
  const line = ready.lines[choice]?.repair ?? ready.lines.keep?.repair ?? ready.lines.spend?.repair
  const alternate = line ? ready.lines[line.branch === 'keep' ? 'spend' : 'keep']?.repair : null
  const current = series.games.length - 1
  const boardSeries = historical ?? series
  const selected = Math.min(gameView ?? current, boardSeries.games.length - 1)
  const boardGame = boardSeries.games[selected]
  const active = selected === current && !historical
  const game = activeGame(series)
  const next = turn(game.selection.first, game.actions.length)
  const wins = score({ ...boardSeries, games: boardSeries.games.slice(0, selected + 1) })
  const currentTurn = turn(boardGame.selection.first, boardGame.actions.length)
  const canReveal = scenario.source === 'lcs-2026-spring' && names.home === 'Cloud9' && names.away === 'FlyQuest'

  function navigate(nextView: View) {
    setView(nextView)
    if (nextView !== view) requestAnimationFrame(() => main.current?.focus())
  }

  function change(nextScenario: Scenario) {
    try {
      dispatch({ type: 'update', next: parseScenario(nextScenario) })
      setError('')
      return true
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'This change could not be recorded.')
      return false
    }
  }

  function decide(decision: Decision) {
    try {
      const nextSeries = transition(series, decision, patchCatalog(scenario.patch))
      change({ ...scenario, series: nextSeries, pinned: null })
      setStatus(decision.type === 'rewind' ? 'Continuation forked. Undo restores the previous branch.' : '')
      setGameView(null)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'This action could not be recorded.')
    }
  }

  function historyDirection(type: 'undo' | 'redo') {
    dispatch({ type })
    setHistorical(null)
    setGameView(null)
    setPreview(null)
    setError('')
    setStatus('')
  }

  function focusSearch() {
    requestAnimationFrame(() => main.current?.querySelector<HTMLInputElement>('[aria-label="Search champions"]')?.focus())
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((!event.ctrlKey && !event.metaKey) || (event.target instanceof HTMLElement &&
        (['INPUT', 'SELECT', 'TEXTAREA'].includes(event.target.tagName) || event.target.isContentEditable))) return
      if (event.key.toLowerCase() === 'z') {
        event.preventDefault()
        dispatch({ type: event.shiftKey ? 'redo' : 'undo' })
        setGameView(null); setHistorical(null); setPreview(null); setError('')
        setStatus('')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dispatch])

  function exportFile(branch: Scenario['pinned']) {
    const shared = exportHandoff(scenario, timeline.revision, branch,
      !ready.pending && !ready.error ? ready.lines[branch ?? line?.branch ?? choice] : undefined)
    const url = URL.createObjectURL(new Blob([JSON.stringify(shared, null, 2)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `flight-plan-g${series.games.length}-r${timeline.revision}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    setStatus('Scenario exported.')
  }

  function load(nextScenario: Scenario, nextView: View) {
    change(nextScenario)
    setHistorical(null); setGameView(null); setPreview(null); setReserveFocus(null); setStatus('')
    navigate(nextView)
  }

  async function reveal() {
    if (historical) {
      setHistorical(null)
      setGameView(null)
      return
    }
    try {
      const history = (await import('./data/history.json')).default
      setHistorical({ ...demoScenario().series, games: history.games as Series['games'] })
      setGameView(Math.min(Math.max(current, 3), 4))
      setError('')
    } catch {
      setError('The historical draft could not be loaded.')
    }
  }

  if (!hydrated) return <main className="workspace"><p role="status">Restoring the local workspace…</p></main>

  const tag = scenario.source === 'lcs-2026-spring' ? 'LCS Spring Playoffs' : 'Manual scenario'
  return <>
    <a className="skip" href="#workspace">Skip to workspace</a>
    <header className="topbar">
      <button className="wordmark" onClick={() => navigate('Rehearse')} aria-label="Flight Plan rehearsal">
        <span className="mark"><Route size={23} strokeWidth={2.2} /></span><span>Flight<span className="wordmark-light"> Plan</span></span>
      </button>
      <nav aria-label="Workspace">{screens.map(({ name, icon: Icon }) => <button key={name}
        aria-current={view === name ? 'page' : undefined} onClick={() => navigate(name)}><Icon size={16} />{name}</button>)}</nav>
      <div className="top-tools">
        <button className="icon-button" disabled={!timeline.past.length} aria-label="Undo" title="Undo"
          onClick={() => historyDirection('undo')}><Undo2 size={18} /></button>
        <button className="icon-button" disabled={!timeline.future.length} aria-label="Redo" title="Redo"
          onClick={() => historyDirection('redo')}><Redo2 size={18} /></button>
        <span className="tool-rule" />
        <button className="icon-button" aria-label="Import scenario" title="Import scenario" onClick={() => fileInput.current?.click()}><FileUp size={18} /></button>
        <button className="icon-button" aria-label="Download scenario" title="Download scenario" onClick={() => exportFile(scenario.pinned)}><Download size={18} /></button>
        <input ref={fileInput} className="file-input" aria-label="Scenario JSON file" type="file" accept=".json,application/json" onChange={async event => {
          const input = event.currentTarget
          const file = input.files?.[0]
          if (!file) return
          try {
            if (file.size > 3_000_000) throw new Error('Scenario file exceeds 3 MB.')
            load(importHandoff(JSON.parse(await file.text())), 'Rehearse')
            setStatus('Scenario imported.')
          } catch (issue) {
            setError(issue instanceof Error ? `Import rejected. ${issue.message}` : 'Import rejected.')
          } finally { input.value = '' }
        }} />
      </div>
    </header>
    <main ref={main} id="workspace" tabIndex={-1} className={`workspace ${view.toLowerCase()}-view`}
      data-revision={timeline.revision} data-search-state={ready.pending ? 'working' : 'settled'}>
      {storageStatus === 'error' && <p className="app-alert" role="status">Local storage is unavailable. Download your scenario to keep a copy.</p>}
      {(storageStatus === 'newer' || storageStatus === 'conflict') && <div className="app-alert">
        <p role="status">{storageStatus === 'conflict'
          ? 'Another tab saved first. Your edits are still open here. Download a copy before loading the saved draft.'
          : 'Another tab saved a newer draft.'}</p>
        <div className="button-row">
          <button className="button secondary" onClick={() => exportFile(scenario.pinned)}>Download this draft</button>
          <button className="button secondary" onClick={() => location.reload()}>Load saved draft</button>
        </div>
      </div>}
      {error && <p className="app-alert" role="alert">{error}</p>}
      {status && <p className="app-status" role="status">{status}</p>}
      {scenario.importedHandoff && !matchesHandoffBuild(scenario.importedHandoff) &&
        <p className="app-alert" role="status">Saved handoff revision {scenario.importedHandoff.revision} used a different build. Search results are recalculated with this build.</p>}
      {view === 'Prepare' && <Prepare key={`${scenario.source}/${series.format}`} scenario={scenario} onChange={change}
        onSelection={selection => decide({ type: 'selection', selection })}
        onNew={format => load(newScenario(format), 'Prepare')} onDemo={() => load(demoScenario(), 'Rehearse')} />}
      {view === 'Brief' && <Brief scenario={scenario} revision={timeline.revision} line={line} alternate={alternate}
        onExport={() => exportFile(line?.branch ?? scenario.pinned)} />}
      {view === 'Rehearse' && <>
        <header className="series-header">
          <div className="series-top"><div className="series-title">
            <p className="overline">{tag} <span>·</span> Patch {scenario.patch}{!patchProfile(scenario.patch) && ' (eligibility unchecked)'} <span>·</span> Best of {series.format}</p>
            <h1><span>{names.home}</span><b className="scoreline">{wins.home}<span>–</span>{wins.away}</b><span>{names.away}</span></h1>
          </div>
          {canReveal && <button className="button secondary history-button" onClick={() => void reveal()}>
            <History size={16} />{historical ? 'Back to rehearsal' : 'Reveal historical line'}
          </button>}</div>
          <div className="series-bottom">
            <div className="game-tabs" role="group" aria-label="Series games">
              {Array.from({ length: series.format }, (_, index) => {
                const exists = boardSeries.games[index]
                const isReserve = [...plan.reserves, ...(line?.reserves ?? [])].some(item =>
                  item.champion === reserveFocus && item.game === index + 1)
                return <button key={index} aria-pressed={selected === index} disabled={!exists}
                  className={isReserve ? 'reserve-game' : ''} onClick={() => setGameView(index)}>
                  Game {index + 1}{exists?.winner && index < selected && <span className="result-dot" title={`${names[exists.winner]} won`} />}
                  {isReserve && <span className="sr-only"> depends on filed reserve</span>}
                </button>
              })}
            </div>
            <div className="series-meta"><strong>{names[boardGame.selection.first]} · {boardGame.selection.first === boardGame.selection.blue ? 'Blue' : 'Red'} · First pick</strong>
              <span>{lockouts(boardSeries, selected).size} locked</span></div>
          </div>
        </header>
        <div className="rehearsal-grid">
          <div className="decision-column">
            {historical ? <section className="picker-section"><p className="overline">Recorded draft</p><h2>Historical Game {selected + 1}</h2>
              <p>{boardGame.winner ? `${names[boardGame.winner]} won.` : 'Select a game to review its recorded slots.'}</p>
              <p className="muted text-sm">The historical line is shown separately from your active branch.</p>
              <button className="button secondary" onClick={() => void reveal()}>Return to draft</button>
            </section> : !active ? <section className="picker-section"><p className="overline">Earlier game</p><h2>Game {selected + 1} replay</h2>
              <p>{boardGame.winner ? `${names[boardGame.winner]} won.` : currentTurn ? `${names[currentTurn.team]} to ${currentTurn.kind}.` : 'Draft complete.'}</p>
              <p className="muted">Select a recorded slot to fork, or return to Game {current + 1}.</p>
              <button className="button secondary" onClick={() => setGameView(null)}>Return to active game</button>
            </section> : next ? <ChampionPicker scenario={scenario} revision={timeline.revision} suggested={[
              ...(line?.move ? [line.move] : []), ...(line?.coverage?.replies.flatMap(reply => reply.champions) ?? []),
            ]} onAction={champion => decide({ type: 'action', champion })} /> :
              <section className="picker-section">
                <p className="overline">Game {current + 1} · Draft complete</p>
                <h2>{game.winner ? `${names[game.winner]} won Game ${current + 1}` : 'Record the result'}</h2>
                {isTerminal(series) ? <p>Series complete · {score(series).home}–{score(series).away}.</p> :
                  game.winner ? <SelectionEditor names={names} key={current} selection={game.selection}
                    expectedHolder={series.entitlement === 'previous-loser' ? other(game.winner) : undefined}
                    label={`Open Game ${current + 2}`} onApply={selection => decide({ type: 'start', selection })} /> :
                    <div className="button-row">{(['home', 'away'] as Team[]).map(team =>
                      <button key={team} className="button secondary" onClick={() => decide({ type: 'result', winner: team })}>{names[team]} won</button>)}</div>}
              </section>}
            {active && <RepairComparison scenario={scenario} lines={ready.lines} pending={ready.pending} failure={ready.error} selected={choice}
              reserveFocus={reserveFocus} onReserve={champion => setReserveFocus(previous => previous === champion ? null : champion)}
              onPreview={setPreview}
              onPin={branch => change({ ...scenario, pinned: scenario.pinned === branch ? null : branch })}
              onPlay={champion => {
                decide({ type: 'action', champion })
                focusSearch()
              }}
              onBrief={() => navigate('Brief')} />}
          </div>
          <Scouting key={names[other(plan.team)]} team={names[other(plan.team)]} asOf={scoutingCutoff(scenario.patch, scenario.scoutingAsOf)} />
          <DraftBoard key={`${selected}/${historical ? 'history' : 'scenario'}`} series={boardSeries} selected={selected}
            names={names} active={active} onFork={historical ? undefined : slot => {
              decide({ type: 'rewind', game: selected, slots: slot })
              focusSearch()
            }} />
        </div>
      </>}
    </main>
    <footer className="app-footer">
      <span>Flight Plan · Hard Fearless 2026</span>
      <button className="quiet-button" onClick={() => about.current?.showModal()}><Info size={15} /> About and attribution</button>
      <span className="local-revision">{storageStatus === 'error' || storageStatus === 'conflict' ? 'Local export' : 'Local workspace'} · r{timeline.revision}</span>
    </footer>
    <dialog ref={about} className="about-dialog">
      <h2>About Flight Plan</h2>
      <p>Fearless draft rehearsal for competitive coaches. Application code is available under the MIT license.</p>
      <p>Draft records are adapted from DeusExMachina1993 / LoL-Draft and Leaguepedia under CC BY-SA 4.0. Records are filtered to LCS, replayed and normalized to the patch catalog.</p>
      <p>Flight Plan isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.</p>
      <form method="dialog"><button className="button secondary"><ArrowDownToLine size={15} /> Close</button></form>
    </dialog>
  </>
}
