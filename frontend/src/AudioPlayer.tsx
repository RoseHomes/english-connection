import { useEffect, useRef, useState } from 'react'
import { Headphones, Play, RotateCcw } from 'lucide-react'
import { useLearning, type PlaybackSpeed } from './learner'
import { Picker, PlaybackSpeedControl } from './ui'

export type SentenceCue = { text: string; start: number; end: number }
let playing: HTMLAudioElement | undefined

export function pauseAudio() {
  playing?.pause()
}

export function AudioState({ state, url, onReady, onDuration, label = 'เสียงอ้างอิง', cues = [], preload = 'metadata' }: {
  state?: string | null; url?: string; onReady?: (ready: boolean) => void; onDuration?: (seconds: number) => void;
  label?: string; cues?: SentenceCue[]; preload?: 'none' | 'metadata';
}) {
  if (url) return <AudioPlayer key={url} url={url} onReady={onReady} onDuration={onDuration}
    label={label} cues={cues} preload={preload} />
  if (!state) return null
  return <span className="media-state"><Headphones size={15} aria-hidden="true" />
    {state === 'pending' ? 'เสียงอยู่ระหว่างจัดเตรียม' : 'ยังเล่นเสียงไม่ได้'}
  </span>
}

function AudioPlayer({ url, label, cues, preload, onReady, onDuration }: {
  url: string; label: string; cues: SentenceCue[]; preload: 'none' | 'metadata';
  onReady?: (ready: boolean) => void; onDuration?: (seconds: number) => void;
}) {
  const audio = useRef<HTMLAudioElement>(null)
  const range = useRef<SentenceCue | null>(null)
  const frame = useRef(0)
  const { prefs } = useLearning()
  const [customRate, setRate] = useState<PlaybackSpeed>()
  const rate = customRate ?? prefs.audioSpeed
  const [error, setError] = useState('')
  const [selected, setSelected] = useState('0')
  const cue = cues[Number(selected)]

  useEffect(() => {
    if (audio.current) audio.current.playbackRate = Number(rate)
  }, [rate])
  useEffect(() => {
    const element = audio.current
    return () => {
      window.cancelAnimationFrame(frame.current)
      if (playing === element) playing = undefined
      element?.pause()
    }
  }, [])

  function checkBoundary(element: HTMLAudioElement) {
    if (range.current && !element.seeking && element.currentTime >= range.current.end) {
      range.current = null
      element.pause()
    }
  }

  function monitorSentence() {
    const element = audio.current
    if (!element || element.paused || !range.current) return
    checkBoundary(element)
    if (range.current) frame.current = requestAnimationFrame(monitorSentence)
  }

  function play(section?: SentenceCue) {
    const element = audio.current
    if (!element) return
    range.current = section ?? null
    element.currentTime = section?.start ?? 0
    setError('')
    void element.play().then(() => {
      window.cancelAnimationFrame(frame.current)
      monitorSentence()
    }).catch(failure => {
      if (failure instanceof DOMException && failure.name === 'AbortError') return
      range.current = null
      setError('เล่นเสียงไม่ได้ โปรดลองอีกครั้ง')
    })
  }

  return <div className="audio-player">
    <audio ref={audio} controls controlsList="noplaybackrate" preload={preload} src={url} aria-label={label}
      onPlay={event => {
        if (playing !== event.currentTarget) pauseAudio()
        playing = event.currentTarget
        setError('')
      }}
      onPlaying={() => {
        window.cancelAnimationFrame(frame.current)
        monitorSentence()
      }}
      onPause={() => window.cancelAnimationFrame(frame.current)}
      onTimeUpdate={event => checkBoundary(event.currentTarget)}
      onEnded={() => { range.current = null }}
      onLoadedMetadata={event => {
        event.currentTarget.playbackRate = Number(rate)
        const duration = event.currentTarget.duration
        if (Number.isFinite(duration)) onDuration?.(duration)
        onReady?.(true)
      }}
      onError={() => { setError('โหลดเสียงไม่ได้ ตรวจสอบการเชื่อมต่อแล้วลองใหม่'); onReady?.(false) }} />
    <div className="audio-actions">
      <button type="button" className="ghost" onClick={() => play()}><RotateCcw size={16} />เล่นซ้ำ</button>
      <PlaybackSpeedControl value={rate} onChange={setRate} />
    </div>
    {cue && <div className="sentence-controls">
      <Picker label="เลือกประโยค" value={selected} onChange={setSelected}
        options={cues.map((sentence, index) => ({ value: String(index), label: (index + 1) + '. ' + sentence.text }))} />
      <button type="button" onClick={() => play(cue)}><Play size={16} />เล่นประโยคนี้</button>
    </div>}
    {error && <div className="inline-actions audio-error"><p role="alert" className="error-text">{error}</p>
      <button type="button" onClick={() => { setError(''); audio.current?.load() }}>โหลดเสียงใหม่</button>
    </div>}
  </div>
}
