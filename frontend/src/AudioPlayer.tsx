import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { Headphones, Play, RotateCcw } from 'lucide-react'
import { useLearning, type PlaybackSpeed } from './learner'
import { Picker, PlaybackSpeedControl } from './ui'

export type SentenceCue = { text: string; start: number; end: number }
let playing: { element: HTMLAudioElement; onInterrupt?: () => void } | undefined

export function pauseAudio() {
  playing?.element.pause()
  playing?.onInterrupt?.()
}

export type AudioControls = { play: () => void; pause: () => void; reset: () => void }
type AudioSequence = {
  controls: Ref<AudioControls>
  onPlay: () => void
  onPause: () => void
  onEnded: (element: HTMLAudioElement) => void
  speed: PlaybackSpeed
  onSpeedChange: (speed: PlaybackSpeed) => void
}

export function AudioState({ state, url, onReady, onDuration, label = 'เสียงอ้างอิง', cues = [], preload = 'metadata', sequence }: {
  state?: string | null; url?: string; onReady?: (ready: boolean) => void; onDuration?: (seconds: number) => void;
  label?: string; cues?: SentenceCue[]; preload?: 'none' | 'metadata'; sequence?: AudioSequence;
}) {
  if (url) return <AudioPlayer key={sequence ? 'sequence' : url} url={url} onReady={onReady} onDuration={onDuration}
    label={label} cues={cues} preload={preload} sequence={sequence} />
  if (!state) return null
  return <span className="media-state"><Headphones size={15} aria-hidden="true" />
    {state === 'pending' ? 'เสียงอยู่ระหว่างจัดเตรียม' : 'ยังเล่นเสียงไม่ได้'}
  </span>
}

function AudioPlayer({ url, label, cues, preload, onReady, onDuration, sequence }: {
  url: string; label: string; cues: SentenceCue[]; preload: 'none' | 'metadata';
  onReady?: (ready: boolean) => void; onDuration?: (seconds: number) => void; sequence?: AudioSequence;
}) {
  const audio = useRef<HTMLAudioElement>(null)
  const range = useRef<SentenceCue | null>(null)
  const frame = useRef(0)
  const { prefs } = useLearning()
  const [customRate, setRate] = useState<PlaybackSpeed>()
  const rate = sequence?.speed ?? customRate ?? prefs.audioSpeed
  const [failure, setFailure] = useState<{ url: string; message: string }>()
  const error = failure?.url === url ? failure.message : ''
  const [selected, setSelected] = useState('0')
  const cue = cues[Number(selected)]

  useLayoutEffect(() => {
    if (audio.current) audio.current.playbackRate = Number(rate)
  }, [rate, url])
  useLayoutEffect(() => {
    const element = audio.current
    return () => {
      window.cancelAnimationFrame(frame.current)
      if (playing?.element === element) playing = undefined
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

  function play(section?: SentenceCue, restart = true) {
    const element = audio.current
    if (!element) return
    range.current = section ?? null
    if (restart) element.currentTime = section?.start ?? 0
    setFailure(undefined)
    void element.play().then(() => {
      window.cancelAnimationFrame(frame.current)
      monitorSentence()
    }).catch(failure => {
      if (failure instanceof DOMException && failure.name === 'AbortError') return
      if (!element.isConnected || element.getAttribute('src') !== url) return
      range.current = null
      sequence?.onPause()
      setFailure({ url, message: 'เล่นเสียงไม่ได้ โปรดลองอีกครั้ง' })
    })
  }

  useImperativeHandle(sequence?.controls, () => ({
    play: () => play(undefined, false),
    pause: () => audio.current?.pause(),
    reset: () => {
      const element = audio.current
      if (!element) return
      element.pause()
      element.currentTime = 0
    },
  }))

  return <div className="audio-player">
    <audio ref={audio} controls controlsList="noplaybackrate" preload={preload} src={url} aria-label={label}
      onPlay={event => {
        const element = event.currentTarget
        if (element.paused) return
        if (playing?.element !== element) pauseAudio()
        playing = { element, onInterrupt: sequence?.onPause }
        setFailure(undefined)
        sequence?.onPlay()
      }}
      onPlaying={() => {
        window.cancelAnimationFrame(frame.current)
        monitorSentence()
      }}
      onPause={event => {
        window.cancelAnimationFrame(frame.current)
        if (event.currentTarget.paused && !event.currentTarget.ended) sequence?.onPause()
      }}
      onTimeUpdate={event => checkBoundary(event.currentTarget)}
      onEnded={event => {
        range.current = null
        if (event.currentTarget.ended) sequence?.onEnded(event.currentTarget)
      }}
      onLoadedMetadata={event => {
        event.currentTarget.playbackRate = Number(rate)
        const duration = event.currentTarget.duration
        if (Number.isFinite(duration)) onDuration?.(duration)
        onReady?.(true)
      }}
      onError={() => {
        setFailure({ url, message: 'โหลดเสียงไม่ได้ ตรวจสอบการเชื่อมต่อแล้วลองใหม่' })
        sequence?.onPause()
        onReady?.(false)
      }} />
    <div className="audio-actions">
      <button type="button" className="ghost" onClick={() => play()}><RotateCcw size={16} />เล่นซ้ำ</button>
      <PlaybackSpeedControl value={rate} onChange={sequence?.onSpeedChange ?? setRate} />
    </div>
    {cue && <div className="sentence-controls">
      <Picker label="เลือกประโยค" value={selected} onChange={setSelected}
        options={cues.map((sentence, index) => ({ value: String(index), label: (index + 1) + '. ' + sentence.text }))} />
      <button type="button" onClick={() => play(cue)}><Play size={16} />เล่นประโยคนี้</button>
    </div>}
    {error && <div className="inline-actions audio-error"><p role="alert" className="error-text">{error}</p>
      <button type="button" onClick={() => { sequence?.onPause(); setFailure(undefined); audio.current?.load() }}>โหลดเสียงใหม่</button>
    </div>}
  </div>
}
