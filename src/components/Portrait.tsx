import { useState } from 'react'
import { portrait } from '../data'

type Props = {
  champion: string
  size?: number
  state?: 'burned' | 'banned' | 'picked' | null
  tag?: string
  className?: string
  eager?: boolean
  /** The champion's name is printed next to the image, so the image needs no name of its own. */
  decorative?: boolean
  /** What a screen reader hears; defaults to the champion and its state. */
  label?: string
}

/** A champion square from Data Dragon, with initials when the image cannot load. */
export function Portrait({ champion, size = 36, state = null, tag, className = '', eager = false, decorative = false, label }: Props) {
  const [failed, setFailed] = useState(false)
  const src = portrait(champion)
  return (
    <span className={`portrait ${state ? `is-${state}` : ''} ${className}`} style={{ width: size, height: size }} title={champion}>
      {src && !failed
        ? <img src={src} alt="" width={size} height={size} loading={eager ? 'eager' : 'lazy'} onError={() => setFailed(true)} />
        : <span className="portrait-initials" aria-hidden>{champion.slice(0, 2)}</span>}
      {tag && <span className="portrait-tag" aria-hidden>{tag}</span>}
      {!decorative && <span className="sr-only">{` ${label ?? (state ? `${champion}, ${state}` : champion)}; `}</span>}
    </span>
  )
}
