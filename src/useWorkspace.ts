import { useEffect, useReducer, useState } from 'react'
import { demoScenario } from './core/plan'
import { initialTimeline, restore, save, timelineReducer } from './core/scenario'
import type { Branch, SearchResult } from './core/repair'
import type { Request, Response } from './core/search.worker'

export function useWorkspace() {
  const [timeline, dispatch] = useReducer(timelineReducer, null, () => initialTimeline(demoScenario()))
  const [hydrated, setHydrated] = useState(false)
  const [storageError, setStorageError] = useState(false)
  useEffect(() => {
    let active = true
    restore().then(saved => {
      if (active && saved) dispatch({ type: 'hydrate', saved })
    }).catch(() => {
      if (active) setStorageError(true)
    }).finally(() => {
      if (active) setHydrated(true)
    })
    return () => { active = false }
  }, [])
  useEffect(() => {
    if (hydrated) void save(timeline).catch(() => setStorageError(true))
  }, [timeline, hydrated])
  return { timeline, dispatch, storageError, hydrated }
}

type Results = { revision: number; lines: Partial<Record<Branch, SearchResult>>; pending: boolean; error: boolean }
const initialResults: Results = { revision: 0, lines: {}, pending: true, error: false }

export function useRepairs(scenario: Request['scenario'], revision: number) {
  const [results, setResults] = useState<Results>(initialResults)
  useEffect(() => {
    const worker = new Worker(new URL('./core/search.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<Response>) => {
      if (data.revision !== revision) return
      setResults(previous => ({
        revision, lines: { ...(previous.revision === revision ? previous.lines : {}), [data.branch]: data.result },
        pending: !(data.branch === 'spend' && data.final), error: false,
      }))
    }
    worker.onerror = () => setResults(previous => ({
      revision, lines: previous.revision === revision ? previous.lines : {}, pending: false, error: true,
    }))
    worker.postMessage({ scenario, revision } satisfies Request)
    return () => worker.terminate()
  }, [scenario, revision])
  return results.revision === revision ? results : { ...initialResults, revision }
}
