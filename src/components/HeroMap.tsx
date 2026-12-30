import { useState } from 'react'
import { Pause, Play } from 'lucide-react'

export function HeroMap() {
  const [paused, setPaused] = useState(matchMedia('(prefers-reduced-motion: reduce)').matches)
  return (
    <div className="heroMap">
      <div className="atlasBackdrop" style={{ animationPlayState: paused ? 'paused' : 'running' }} />
      <div className="shade" />
      <button
        className="pause"
        onClick={() => setPaused(!paused)}
        aria-label={paused ? 'Play animation' : 'Pause animation'}
      >
        {paused ? <Play size={15} fill="currentColor" /> : <Pause size={15} fill="currentColor" />}
      </button>
    </div>
  )
}
