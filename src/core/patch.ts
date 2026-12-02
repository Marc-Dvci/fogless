import { catalog, catalogSet } from './plan'
import patchData from '../data/patches.json'
import type { Champion } from './rules'

const profiles = new Map(Object.entries(patchData).map(([patch, { version, unreleased }]) => {
  const excluded = new Set<string>(unreleased)
  return [patch, { version, eligible: new Set(catalog.filter(champion => !excluded.has(champion))) }] as const
}))

export function patchProfile(patch: string) {
  const match = /^(25|26)\.0?(\d{1,2})$/.exec(patch)
  return match ? profiles.get(`${match[1]}.${Number(match[2])}`) : undefined
}

export function patchCatalog(patch: string): ReadonlySet<Champion> {
  return patchProfile(patch)?.eligible ?? catalogSet
}
