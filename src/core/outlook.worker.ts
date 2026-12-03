/// <reference lib="webworker" />
import type { Pack } from './pack'
import type { SeriesState } from './series'
import { simulate } from './simulate'

type Request = { key: string; url: string; series: SeriesState; rollouts: number; seed: number }

let pack: Promise<Pack> | null = null

self.onmessage = async (event: MessageEvent<Request>) => {
  const { key, url, series, rollouts, seed } = event.data
  pack ??= fetch(url).then(response => response.json() as Promise<Pack>)
  const outlook = simulate(await pack, series, rollouts, seed)
  self.postMessage({ key, outlook })
}
