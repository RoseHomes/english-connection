import { useId, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, BookOpen } from 'lucide-react'
import * as Dialog from '@radix-ui/react-dialog'
import type { Dialogue, Library, Reading, TextPair, Vocabulary } from './api'
import { libraryLink } from './routes'
import { useRequest } from './shared'
import { AudioState, type SentenceCue } from './AudioPlayer'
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
    <AudioState state={reading.media_state} url={reading.audio_url} cues={cues} />
    {shadowing && <details className="shadowing"><summary>ฝึกพูดตามบทอ่าน</summary>
      <p className="muted">เลือกหนึ่งประโยคจากบทอ่าน ฟังต้นแบบ แล้วบันทึกประโยคเดียวกันเพื่อฟังเทียบ</p>
      <SpeakingPractice />
    </details>}
    {questions && reading.questions.length > 0 && <section className="reading-check">
      <h3>ลองตอบจากบทอ่าน</h3><ol className="reading-questions" lang="en">{reading.questions.map((question, index) => <li key={index}>{question}</li>)}</ol>
    </section>}
  </div>
}

export function DialoguePlayer({ dialogue }: { dialogue: Omit<Dialogue, 'id'> }) {
  const [role, setRole] = useState('all')
  const [active, setActive] = useState(0)
  const speakers = [...new Set(dialogue.turns.map(turn => turn.speaker))]
  const listId = useId()
  const turn = dialogue.turns[active]
  const ownTurn = turn && speakers.indexOf(turn.speaker).toString() === role
  return <>
    <div className="dialogue-head"><h3>{dialogue.title_th}</h3>
      <Picker label="บทบาทของคุณ" value={role} onChange={value => { setRole(value); setActive(0) }}
        options={[{ value: 'all', label: 'อ่านทุกบทบาท' }, ...speakers.map((speaker, i) => ({ value: String(i), label: speaker }))]} />
    </div>
    {turn && <section className="dialogue-rehearsal" aria-label="ฝึกบทสนทนาทีละประโยค">
      <div className="filter-bar">
        <Picker label="ประโยคในบทสนทนา" value={String(active)} onChange={value => setActive(Number(value))}
          options={dialogue.turns.map((line, index) => ({ value: String(index), label: (index + 1) + '. ' + line.speaker }))} />
        <div className="inline-actions">
          <button disabled={active === 0} onClick={() => setActive(index => index - 1)}><ArrowLeft size={16} />ประโยคก่อนหน้า</button>
          <button disabled={active === dialogue.turns.length - 1} onClick={() => setActive(index => index + 1)}>ประโยคถัดไป<ArrowRight size={16} /></button>
        </div>
      </div>
      {ownTurn ? <div key={active}><p>ถึงบทของคุณ ลองตอบก่อนเปิดประโยคตัวอย่าง</p>
        <SpeakingPractice text={turn.en} media={turn} rehearsal /></div>
        : <AudioState state={turn.media_state} url={turn.audio_url} label={turn.speaker + ' \u00b7 ' + (active + 1)} />}
    </section>}
    <ol className="dialogue" id={listId} key={role}>{dialogue.turns.map((line, index) => <li key={index} data-side={speakers.indexOf(line.speaker) % 2}>
      <span className="speaker-mark" aria-hidden="true">{line.speaker.slice(0, 1).toUpperCase()}</span>
      <div className="bubble"><strong>{line.speaker}</strong>
        {role === String(speakers.indexOf(line.speaker)) ? <details><summary>ดูประโยคของคุณ</summary><Pair {...line} /></details> : <Pair {...line} />}
        {index !== active && <button className="ghost" onClick={() => setActive(index)}>เลือกประโยคที่ {index + 1}</button>}
      </div>
    </li>)}</ol>
  </>
}
