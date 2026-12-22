import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, Pause, Play, Square } from 'lucide-react'
import * as Dialog from '@radix-ui/react-dialog'
import type { Dialogue, Library, Reading, TextPair, Vocabulary } from './api'
import { libraryLink } from './routes'
import { useRequest } from './shared'
import { AudioState, type AudioControls, type SentenceCue } from './AudioPlayer'
import { useLearning, type PlaybackSpeed } from './learner'
import { SpeakingPractice } from './SpeakingPractice'
import { Picker, SearchField, Translation } from './ui'

const glossaryToken = /([A-Za-z]+(?:['’][A-Za-z]+)*)([.,!?;:…”)’]*)/g

export function Pair({ en, th, allowed = true }: TextPair & { allowed?: boolean }) {
  return <><p className="english" lang="en">{en}</p><Translation text={th} allowed={allowed} /></>
}

export function Reader({ reading, chapter, allowed = true, questions = true, glossary = true, shadowing = false }: {
  reading: Omit<Reading, 'id'>; chapter: string; allowed?: boolean; questions?: boolean; glossary?: boolean; shadowing?: boolean
}) {
  const { value } = useRequest<Library<Vocabulary>>(glossary ? '/chapters/' + chapter + '/library/vocabulary' : '')
  const cueRequest = useRequest<SentenceCue[]>(reading.audio_cues_url?.startsWith('/api/v1/')
    ? reading.audio_cues_url.slice('/api/v1'.length) : '')
  const cues = Array.isArray(cueRequest.value) ? cueRequest.value.filter(cue => typeof cue.text === 'string' &&
    Number.isFinite(cue.start) && Number.isFinite(cue.end) && cue.start >= 0 && cue.end > cue.start) : []
  const [query, setQuery] = useState('')
  const opener = useRef<HTMLButtonElement | null>(null)
  const glossaryTitle = useRef<HTMLHeadingElement>(null)
  const map = new Map<string, Vocabulary[]>()
  for (const sense of value?.items ?? []) {
    const term = sense.en.toLocaleLowerCase().trim()
    map.set(term, [...(map.get(term) ?? []), sense])
  }
  const passage: ReactNode[] = []
  let offset = 0
  for (const match of reading.en.matchAll(glossaryToken)) {
    const [token, word, punctuation] = match
    if (!allowed || !map.has(word.toLowerCase())) continue
    passage.push(reading.en.slice(offset, match.index), <span className="glossary-token" key={match.index}>
      <Dialog.Trigger asChild><button className="glossary-word" onClick={event => {
        opener.current = event.currentTarget
        setQuery(word)
      }}>{word}</button></Dialog.Trigger>{punctuation}
    </span>)
    offset = match.index + token.length
  }
  passage.push(reading.en.slice(offset))
  const normalized = query.trim().toLocaleLowerCase()
  const senses = map.get(normalized) ?? []
  return <div className="reader">
    {reading.title_th && <h3>{reading.title_th}</h3>}
    <Dialog.Root>
      <p className="passage" lang="en">{passage}</p>
      {allowed && glossary && <Dialog.Trigger asChild><button className="ghost" onClick={event => { opener.current = event.currentTarget; setQuery('') }}><BookOpen size={17} />อภิธานศัพท์ของบท</button></Dialog.Trigger>}
      <Dialog.Portal><Dialog.Overlay className="overlay" /><Dialog.Content className="dialog-content glossary-dialog" onOpenAutoFocus={event => {
        event.preventDefault()
        glossaryTitle.current?.focus({ preventScroll: true })
      }} onCloseAutoFocus={event => {
        if (opener.current?.isConnected) { event.preventDefault(); opener.current.focus() }
      }}>
        <header className="dialog-heading">
          <Dialog.Title ref={glossaryTitle} tabIndex={-1}>อภิธานศัพท์ของบท</Dialog.Title>
          <Dialog.Description>ค้นหาคำหรือวลีภาษาอังกฤษในบทนี้</Dialog.Description>
        </header>
        <SearchField label="ค้นหาคำศัพท์ในบท" value={query} onChange={setQuery} />
        <div className="dialog-results">
          <p className={senses.length ? 'sr-only' : 'muted'} role="status">{senses.length ? senses.length + ' ความหมาย' :
            normalized ? 'ไม่พบคำหรือความหมายนี้ในอภิธานศัพท์ของบท' : 'พิมพ์คำหรือวลีภาษาอังกฤษ'}</p>
          {senses.length > 0 && <ul className="dialog-senses">{senses.map(sense => <li key={sense.id}>
            <div className="sense-heading"><strong lang="en">{sense.en}</strong><span className="muted" lang="en">{sense.pos}</span></div>
            <Translation text={sense.th} />
            <p lang="en">{sense.example_en}</p>
            <Dialog.Close asChild><a className="button ghost" href={libraryLink('vocabulary', chapter, sense.id)}>
              เปิดคำศัพท์นี้ <ArrowRight size={16} />
            </a></Dialog.Close>
          </li>)}</ul>}
        </div>
        <div className="dialog-actions"><Dialog.Close className="button">ปิด</Dialog.Close></div>
      </Dialog.Content></Dialog.Portal>
    </Dialog.Root>
    <Translation text={reading.th} allowed={allowed} />
    <AudioState url={reading.audio_url} cues={cues} />
    {shadowing && <details className="shadowing"><summary>ฝึกพูดตามบทอ่าน</summary>
      <p className="muted">{reading.audio_url
        ? 'เลือกหนึ่งประโยคจากบทอ่าน ฟังต้นแบบ แล้วบันทึกประโยคเดียวกันเพื่อฟังเทียบ'
        : 'เลือกหนึ่งประโยคจากบทอ่าน แล้วบันทึกเสียงของคุณเพื่อฟังอีกครั้ง'}</p>
      <SpeakingPractice />
    </details>}
    {questions && reading.questions.length > 0 && <section className="reading-check">
      <h3>ลองตอบจากบทอ่าน</h3><ol className="reading-questions" lang="en">{reading.questions.map((question, index) => <li key={index}>{question}</li>)}</ol>
    </section>}
  </div>
}

export function DialoguePlayer({ dialogue, interaction }: {
  dialogue: Omit<Dialogue, 'id'>
  interaction?: { exerciseHref?: string }
}) {
  const { prefs } = useLearning()
  const [role, setRole] = useState('')
  const [selection, setSelection] = useState({ index: 0, play: false })
  const [autoPlay, setAutoPlay] = useState(true)
  const [running, setRunning] = useState(false)
  const [speed, setSpeed] = useState<PlaybackSpeed>()
  const audio = useRef<AudioControls>(null)
  const delay = useRef<number | undefined>(undefined)
  const activeMessage = useRef<HTMLLIElement>(null)
  const toolbar = useRef<HTMLDivElement>(null)
  const previousIndex = useRef(0)
  const speakers = [...new Set(dialogue.turns.map(turn => turn.speaker))]
  const active = selection.index
  const turn = dialogue.turns[active]
  const ownTurn = turn?.speaker === role && role !== ''
  const next = dialogue.turns[active + 1]

  useLayoutEffect(() => () => window.clearTimeout(delay.current), [])
  useLayoutEffect(() => {
    if (selection.play) audio.current?.play()
  }, [selection])
  useEffect(() => {
    if (previousIndex.current === active) return
    previousIndex.current = active
    const message = activeMessage.current
    if (!message) return
    const { top, bottom, height } = message.getBoundingClientRect()
    const visibleTop = toolbar.current?.getBoundingClientRect().bottom ?? 0
    const visibleBottom = window.innerHeight
    if (top < visibleTop || (bottom > visibleBottom && height <= visibleBottom - visibleTop) || top >= visibleBottom) {
      message.scrollIntoView({ block: 'nearest', inline: 'nearest',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
    }
  }, [active])

  function stopSequence() {
    window.clearTimeout(delay.current)
    delay.current = undefined
    setRunning(false)
  }

  function stopPlayback() {
    stopSequence()
    audio.current?.reset()
  }

  function select(index: number, play = false) {
    stopPlayback()
    setSelection({ index, play })
  }

  function startOrPause() {
    if (running) {
      stopSequence()
      audio.current?.pause()
    } else if (ownTurn || !turn?.audio_url) {
      if (next) select(active + 1, next.speaker !== role && !!next.audio_url)
    } else {
      audio.current?.play()
    }
  }

  function startRolePractice() {
    const learner = role || speakers[1]
    setRole(learner)
    const opening = dialogue.turns[0]
    select(0, opening.speaker !== learner && !!opening.audio_url)
  }

  function finishSentence(element: HTMLAudioElement) {
    if (!running || delay.current !== undefined) return
    if (!autoPlay || ownTurn || !next) {
      stopSequence()
      return
    }
    delay.current = window.setTimeout(() => {
      delay.current = undefined
      if (!element.ended) return
      const play = next.speaker !== role && !!next.audio_url
      setRunning(play)
      setSelection({ index: active + 1, play })
    }, 500)
  }

  return <>
    <div className="dialogue-head">{dialogue.title_th && <h3>{dialogue.title_th}</h3>}
      <Picker label="บทบาทของคุณ" value={role ? String(speakers.indexOf(role)) : 'all'}
        onChange={value => { setRole(speakers[Number(value)] ?? ''); select(0) }}
        options={[{ value: 'all', label: 'อ่านทุกบทบาท' }, ...speakers.map((speaker, i) => ({ value: String(i), label: speaker }))]} />
      {interaction && (interaction.exerciseHref
        ? <a className="button primary" href={interaction.exerciseHref}>โต้ตอบกับบทสนทนานี้ <ArrowRight size={16} /></a>
        : speakers.length > 1 && <button type="button" className="primary" onClick={startRolePractice}>
          โต้ตอบกับบทสนทนานี้ <ArrowRight size={16} /></button>)}
    </div>
    {turn && <div className="dialogue-toolbar inline-actions" ref={toolbar}>
      <button type="button" role="switch" aria-checked={autoPlay} onClick={() => {
        if (autoPlay && delay.current !== undefined) stopSequence()
        setAutoPlay(!autoPlay)
      }}><span className="dialogue-switch" aria-hidden="true" />เล่นอัตโนมัติ</button>
      <button type="button" className="primary" onClick={startOrPause}
        aria-disabled={!running && (ownTurn || !turn.audio_url) && !next}>
        {running ? <><Pause size={16} />พักการเล่น</> : <><Play size={16} />
          {ownTurn || !turn.audio_url ? 'เล่นต่อ' : 'เล่นบทสนทนา'}</>}
      </button>
      <button type="button" className="icon-button" aria-label="หยุดการเล่น" title="หยุดการเล่น"
        onClick={stopPlayback}><Square size={16} /></button>
    </div>}
    {turn && <section className="dialogue-rehearsal" aria-label="ฝึกบทสนทนาทีละประโยค">
      <div className="filter-bar">
        <Picker label="ประโยคในบทสนทนา" value={String(active)} onChange={value => select(Number(value))}
          options={dialogue.turns.map((line, index) => ({ value: String(index), label: (index + 1) + '. ' + line.speaker }))} />
        <div className="inline-actions">
          <button type="button" aria-disabled={active === 0} onClick={() => { if (active > 0) select(active - 1) }}><ArrowLeft size={16} />ประโยคก่อนหน้า</button>
          <button type="button" aria-disabled={!next} onClick={() => { if (next) select(active + 1) }}>ประโยคถัดไป<ArrowRight size={16} /></button>
        </div>
      </div>
      {ownTurn && <p role="status">ถึงบทของคุณ ลองตอบก่อนเปิดประโยคตัวอย่าง</p>}
      <AudioState url={turn.audio_url} label={ownTurn ? 'เสียงอ้างอิง' : turn.speaker + ' · ' + (active + 1)}
        sequence={{ controls: audio, speed: speed ?? prefs.audioSpeed, onSpeedChange: setSpeed,
          onPlay: () => { stopSequence(); setRunning(true) }, onPause: stopSequence, onEnded: finishSentence }} />
      {ownTurn && <SpeakingPractice key={active} text={turn.en} rehearsal />}
    </section>}
    <ol className="dialogue" key={role}>{dialogue.turns.map((line, index) => <li key={index}
      ref={index === active ? activeMessage : undefined} aria-current={index === active ? 'step' : undefined}
      data-side={speakers.indexOf(line.speaker) % 2}>
      <span className="speaker-mark" aria-hidden="true">{line.speaker.slice(0, 1).toUpperCase()}</span>
      <div className="bubble"><strong>{line.speaker}</strong>
        {role && role === line.speaker ? <details><summary>ดูประโยคของคุณ</summary><Pair {...line} /></details> : <Pair {...line} />}
        <button type="button" className="ghost" aria-disabled={index === active}
          onClick={() => { if (index !== active) select(index) }}>เลือกประโยคที่ {index + 1}</button>
      </div>
    </li>)}</ol>
  </>
}
