import { useEffect, useReducer, useRef, useState } from 'react'
import { demoScenario } from './core/plan'
import { initialTimeline, restore, save, storageKey, timelineReducer } from './core/scenario'
import type { Branch, SearchResult } from './core/repair'
import type { Request, Response } from './core/search.worker'

export function useWorkspace() {
  const [timeline, dispatch] = useReducer(timelineReducer, null, () => initialTimeline(demoScenario()))
  const [hydrated, setHydrated] = useState(false)
  const [storageStatus, setStorageStatus] = useState<'idle' | 'newer' | 'conflict' | 'error'>('idle')
  const persisted = useRef<number | undefined>(undefined)
  const blocked = useRef(false)
  const queue = useRef(Promise.resolve())
  const channel = useRef<BroadcastChannel | null>(null)
  useEffect(() => {
    let active = true
    const updates = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(`flight-plan/${storageKey()}`)
    channel.current = updates
    if (updates) updates.onmessage = ({ data }) => {
      if (!blocked.current && typeof data === 'number' && data > (persisted.current ?? 0)) setStorageStatus('newer')
    }
    restore().then(saved => {
      if (!active || !saved) return
      persisted.current = saved.revision
      dispatch({ type: 'hydrate', saved })
    }).catch(() => {
      if (!active) return
      blocked.current = true
      setStorageStatus('error')
    }).finally(() => {
      if (active) setHydrated(true)
    })
    return () => {
      active = false
      updates?.close()
      channel.current = null
    }
  }, [])
  useEffect(() => {
    if (!hydrated || timeline.revision === 1) return
    queue.current = queue.current.then(async () => {
      if (blocked.current || timeline.revision === persisted.current) return
      if (await save(timeline, persisted.current)) {
        persisted.current = timeline.revision
        channel.current?.postMessage(timeline.revision)
      } else {
        blocked.current = true
        setStorageStatus('conflict')
      }
    }).catch(() => {
      blocked.current = true
      setStorageStatus('error')
    })
  }, [timeline, hydrated])
  return { timeline, dispatch, storageStatus, hydrated }
}

type Results = { revision: number; lines: Partial<Record<Branch, SearchResult>>; pending: boolean; error: boolean }
const initialResults: Results = { revision: 0, lines: {}, pending: true, error: false }

export function useRepairs(scenario: Request['scenario'], revision: number) {
  const [results, setResults] = useState<Results>(initialResults)
  const search = useRef<{ worker: Worker; busy: boolean } | null>(null)
  useEffect(() => () => search.current?.worker.terminate(), [])
  useEffect(() => {
    if (search.current?.busy) {
      search.current.worker.terminate()
      search.current = null
    }
    function fail() {
      search.current?.worker.terminate()
      search.current = null
      setResults(previous => ({
        revision, lines: previous.revision === revision ? previous.lines : {}, pending: false, error: true,
      }))
    }
    try {
      search.current ??= { worker: new Worker(new URL('./core/search.worker.ts', import.meta.url), { type: 'module' }), busy: false }
    } catch {
      fail()
      return
    }
    const job = search.current
    const { worker } = job
    worker.onmessage = ({ data }: MessageEvent<Response>) => {
      if (search.current !== job || data.revision !== revision) return
      const final = data.branch === 'spend' && data.final
      if (final) job.busy = false
      setResults(previous => ({
        revision, lines: { ...(previous.revision === revision ? previous.lines : {}), [data.branch]: data.result },
        pending: !final, error: false,
      }))
    }
    worker.onerror = () => { if (search.current === job) fail() }
    job.busy = true
    try {
      worker.postMessage({ scenario, revision } satisfies Request)
    } catch {
      fail()
    }
  }, [scenario, revision])
  return results.revision === revision ? results : { ...initialResults, revision }
}
