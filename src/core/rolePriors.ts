import sheet from '../data/role-priors.json'
import { roles } from './plan'
import type { Champion } from './rules'

const roleBits = new Map(roles.map((role, index) => [role as string, 1 << index]))
const allRoles = (1 << roles.length) - 1
const championMasks = new Map(Object.entries(sheet.roles).map(([champion, roles]) =>
  [champion, roles.reduce((mask, role) => mask | roleBits.get(role)!, 0)]))

export function plausibleFit(picks: Champion[]) {
  let occupied = new Set([0])
  for (const champion of picks) {
    const options = championMasks.get(champion) ?? allRoles
    const next = new Set<number>()
    for (const mask of occupied) {
      for (const bit of roleBits.values()) if ((options & bit) && !(mask & bit)) next.add(mask | bit)
    }
    occupied = next
  }
  return (champion: Champion) => {
    const options = championMasks.get(champion)
    if (!options || !occupied.size) return 0
    const fits = [...occupied].filter(mask => Boolean(options & ~mask)).length
    return Math.log(0.1 + 0.9 * fits / occupied.size)
  }
}
