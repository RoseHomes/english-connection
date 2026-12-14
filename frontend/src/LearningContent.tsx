import { useEffect, useId, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, Headphones, Mic, RotateCcw, Square } from 'lucide-react'
import * as Dialog from '@radix-ui/react-dialog'
import type { Dialogue, Library, Reading, TextPair, Vocabulary } from './api'
import { libraryLink } from './routes'
import { useLearning } from './learner'
import { useRequest } from './shared'
import { Picker, SearchField, Translation } from './ui'

export function Pair({ en, th, allowed = true }: TextPair & { allowed?: boolean }) {
  return <><p className="english" lang="en">{en}</p><Translation text={th} allowed={allowed} /></>
}

export function AudioState({ state, url, onReady }: { state?: string | null; url?: string; onReady?: (ready: boolean) => void }) {
  const audio = useRef<HTMLAudioElement>(null)
  const { prefs } = useLearning()
  const [rate, setRate] = useState(prefs.audioSpeed)
  const [error, setError] = useState(false)
  if (url) return <div className="audio-player">
    <audio ref={audio} controls preload="metadata" src={url} aria-label="เสียงอ้างอิง"
      onLoadedMetadata={event => { event.currentTarget.playbackRate = Number(rate); onReady?.(true) }}
      onError={() => { setError(true); onReady?.(false) }} />
    <div className="inline-actions">
      <button className="ghost" disabled={error} onClick={() => {
        if (!audio.current) return
        audio.current.currentTime = 0
        void audio.current.play().catch(() => setError(true))
      }}><RotateCcw size={16} />เล่นซ้ำ</button>
      <Picker label="ความเร็ว" value={rate} options={['0.75', '1', '1.25'].map(value => ({ value, label: value + '×' }))}
        onChange={value => { setRate(value); if (audio.current) audio.current.playbackRate = Number(value) }} />
    </div>
    {error && <p role="alert" className="error-text">เล่นเสียงอ้างอิงไม่ได้</p>}
  </div>
  if (!state) return null
  return <span className="media-state"><Headphones size={15} aria-hidden="true" />
    {state === 'pending' ? 'เสียงอยู่ระหว่างจัดเตรียม' : 'ยังเล่นเสียงไม่ได้'}
  </span>
}

export function Recorder() {
  const recording = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const generation = useRef(0)
  const [phase, setPhase] = useState<'idle' | 'request' | 'recording' | 'saving'>('idle')
  const [clip, setClip] = useState<Blob>()
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const supported = typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
  useEffect(() => () => {
    generation.current++
    streamRef.current?.getTracks().forEach(track => track.stop())
  }, [])
  useEffect(() => {
    if (!clip) return
    const src = URL.createObjectURL(clip)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [clip])
  useEffect(() => {
    if (phase !== 'recording') return
    const limit = window.setTimeout(() => {
      if (recording.current?.state === 'recording') {
        setPhase('saving')
        recording.current.stop()
      }
    }, 120000)
    return () => window.clearTimeout(limit)
  }, [phase])

  async function start() {
    const attempt = ++generation.current
    setPhase('request')
    setError('')
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (generation.current !== attempt) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      const recorder = new MediaRecorder(stream)
      const chunks: Blob[] = []
      streamRef.current = stream
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      recorder.onstop = () => {
        stream?.getTracks().forEach(track => track.stop())
        if (generation.current !== attempt) return
        if (chunks.length) setClip(new Blob(chunks, { type: recorder.mimeType }))
        else setError('ไม่พบเสียงในคลิป โปรดลองอีกครั้ง')
        setPhase('idle')
      }
      recorder.onerror = () => {
        stream?.getTracks().forEach(track => track.stop())
        if (generation.current === attempt) setError('บันทึกเสียงไม่สำเร็จ')
      }
      recorder.start(1000)
      recording.current = recorder
      setPhase('recording')
    } catch {
      stream?.getTracks().forEach(track => track.stop())
      if (generation.current === attempt) {
        setError('เปิดไมโครโฟนไม่ได้ ตรวจสอบอุปกรณ์และสิทธิ์ของเว็บไซต์')
        setPhase('idle')
      }
    }
  }
  return <section className="recorder">
    <h3>บันทึกเสียงของคุณ</h3>
    <p className="muted">คลิปอยู่ในหน้านี้ชั่วคราว ไม่ส่งไปที่เซิร์ฟเวอร์ จำกัดคลิปละ 2 นาที</p>
    {supported ? <div className="inline-actions">
      {phase === 'recording' ? <button className="primary" onClick={() => { setPhase('saving'); recording.current?.stop() }}><Square size={16} />หยุดบันทึก</button>
        : <button disabled={phase !== 'idle'} onClick={start}><Mic size={17} />{phase === 'request' ? 'กำลังขอสิทธิ์…' : phase === 'saving' ? 'กำลังเตรียมเสียง…' : 'เริ่มบันทึก'}</button>}
      {phase === 'recording' && <span role="status">กำลังบันทึกเสียง</span>}
    </div> : <p role="status">เบราว์เซอร์นี้ไม่รองรับการอัดเสียง ลองอ่านออกเสียงด้วยตนเอง</p>}
    {url && <div className="inline-actions playback"><audio src={url} controls aria-label="ฟังเสียงที่บันทึก" /><button className="ghost" onClick={() => { setUrl(''); setClip(undefined) }}>ลบคลิป</button></div>}
    {error && <p role="alert" className="error-text">{error}</p>}
  </section>
}

export function Reader({ reading, chapter, allowed = true, questions = true, glossary = true }: {
  reading: Omit<Reading, 'id'>; chapter: string; allowed?: boolean; questions?: boolean; glossary?: boolean
}) {
  const { value } = useRequest<Library<Vocabulary>>(glossary ? '/chapters/' + chapter + '/library/vocabulary' : '')
  const [query, setQuery] = useState('')
  const opener = useRef<HTMLButtonElement | null>(null)
  const map = new Map<string, Vocabulary[]>()
  for (const sense of value?.items ?? []) {
    const term = sense.en.toLocaleLowerCase().trim()
    map.set(term, [...(map.get(term) ?? []), sense])
  }
  const terms = [...map.keys()].filter(term => !term.includes(' ')).sort((a, b) => b.length - a.length)
  const parts = reading.en.split(/([A-Za-z]+(?:['’][A-Za-z]+)*)/g)
  const normalized = query.trim().toLocaleLowerCase()
  const senses = map.get(normalized) ?? []
  return <div className="reader">
    {reading.title_th && <h3>{reading.title_th}</h3>}
    <Dialog.Root>
      <p className="passage" lang="en">{parts.map((part, index) => allowed && terms.includes(part.toLowerCase())
        ? <Dialog.Trigger asChild key={index}><button className="glossary-word" onClick={event => { opener.current = event.currentTarget; setQuery(part) }}>{part}</button></Dialog.Trigger> : part)}</p>
      {allowed && glossary && <Dialog.Trigger asChild><button className="ghost" onClick={event => { opener.current = event.currentTarget; setQuery('') }}><BookOpen size={17} />อภิธานศัพท์ของบท</button></Dialog.Trigger>}
      <Dialog.Portal><Dialog.Overlay className="overlay" /><Dialog.Content className="dialog-content" onCloseAutoFocus={event => {
        if (opener.current?.isConnected) { event.preventDefault(); opener.current.focus() }
      }}>
        <Dialog.Title>อภิธานศัพท์ของบท</Dialog.Title>
        <Dialog.Description>ผลการค้นหาจากคำศัพท์ที่อยู่ในบทนี้</Dialog.Description>
        <SearchField label="ค้นหาคำศัพท์ในบท" value={query} onChange={setQuery} />
        {senses.length > 0 ? <ul className="dialog-senses">{senses.map(sense => <li key={sense.id}>
          <strong lang="en">{sense.en}</strong> <span className="muted">{sense.pos}</span>
          <Translation text={sense.th} />
          <p lang="en">{sense.example_en}</p>
          <Dialog.Close asChild><a href={libraryLink('vocabulary', chapter, sense.id)}>เปิดคำศัพท์นี้ →</a></Dialog.Close>
        </li>)}</ul> : <p className="notice">{normalized ? 'ไม่พบคำหรือความหมายนี้ในอภิธานศัพท์ของบท' : 'พิมพ์คำหรือวลีภาษาอังกฤษ'}</p>}
        <Dialog.Close className="button">ปิด</Dialog.Close>
      </Dialog.Content></Dialog.Portal>
    </Dialog.Root>
    <Translation text={reading.th} allowed={allowed} />
    <AudioState state={reading.media_state} url={reading.audio_url} />
    {questions && reading.questions.length > 0 && <section className="reading-check">
      <h3>ลองตอบจากบทอ่าน</h3><ol className="reading-questions" lang="en">{reading.questions.map((question, index) => <li key={index}>{question}</li>)}</ol>
    </section>}
  </div>
}

export function DialoguePlayer({ dialogue }: { dialogue: Omit<Dialogue, 'id'> }) {
  const [role, setRole] = useState('all')
  const [audioIndex, setAudioIndex] = useState(0)
  const speakers = [...new Set(dialogue.turns.map(turn => turn.speaker))]
  const audioTurns = dialogue.turns.map((turn, index) => ({ ...turn, index })).filter(turn => turn.audio_url)
  const activeAudio = audioTurns[audioIndex]
  const listId = useId()
  return <>
    <div className="dialogue-head"><h3>{dialogue.title_th}</h3>
      <Picker label="บทบาทของคุณ" value={role} onChange={setRole}
        options={[{ value: 'all', label: 'อ่านทุกบทบาท' }, ...speakers.map((speaker, i) => ({ value: String(i), label: speaker }))]} />
    </div>
    {role !== 'all' && <p className="muted">ลองตอบในบทบาทของคุณก่อนเปิดดูประโยคต้นฉบับ</p>}
    {activeAudio && <section className="recorder">
      <h3>เสียงอ้างอิงทีละประโยค</h3>
      <p>{activeAudio.speaker} · ประโยคที่ {activeAudio.index + 1} / {dialogue.turns.length}</p>
      <AudioState key={activeAudio.index} state={activeAudio.media_state} url={activeAudio.audio_url} />
      <div className="inline-actions">
        <button disabled={audioIndex === 0} onClick={() => setAudioIndex(index => index - 1)}><ArrowLeft size={16} />ประโยคก่อนหน้า</button>
        <button disabled={audioIndex >= audioTurns.length - 1} onClick={() => setAudioIndex(index => index + 1)}>ประโยคถัดไป<ArrowRight size={16} /></button>
      </div>
    </section>}
    <ol className="dialogue" id={listId} key={role}>{dialogue.turns.map((turn, index) => <li key={index} data-side={speakers.indexOf(turn.speaker) % 2}>
      <span className="speaker-mark" aria-hidden="true">{turn.speaker.slice(0, 1).toUpperCase()}</span>
      <div className="bubble"><strong>{turn.speaker}</strong>
        {role === String(speakers.indexOf(turn.speaker)) ? <details><summary>ดูประโยคของคุณ</summary><Pair {...turn} /></details> : <Pair {...turn} />}
        {!turn.audio_url && <AudioState state={turn.media_state} />}
      </div>
    </li>)}</ol>
  </>
}
