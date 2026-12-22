import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { CheckCircle2, CircleHelp, Headphones, RotateCcw } from 'lucide-react'
import { ApiError, request, type Exercise, type Feedback } from './api'
import { useLearning } from './learner'
import { Reader } from './LearningContent'
import { AudioState } from './AudioPlayer'
import { SpeakingPractice } from './SpeakingPractice'
import { libraryLink } from './routes'

export const results = {
  correct: 'ถูกต้อง', incorrect: 'ลองเทียบกับคำตอบด้านล่าง',
  matches_reference: 'คำตอบที่ยอมรับ', self_review: 'เปรียบเทียบคำตอบด้วยตนเอง',
}
const unavailable = {
  audio_unavailable: 'แบบฝึกหัดนี้รอเสียงที่ผ่านการตรวจสอบ',
  speaking_unavailable: 'ยังไม่เปิดตรวจการพูด',
  unsupported: 'แบบฝึกหัดชนิดนี้ยังเปิดใช้ไม่ได้',
}
export const exerciseNames: Record<string, string> = {
  choice: 'เลือกคำตอบ', code_dictation: 'ฟังและพิมพ์รหัส', dialogue_response: 'ตอบคู่สนทนา',
  email_transcription: 'เขียนที่อยู่อีเมล', error_correction: 'แก้ข้อความ', fill_blank: 'เติมคำในช่องว่าง',
  letter_case: 'ตัวพิมพ์ใหญ่และเล็ก', listen_choice: 'ฟังแล้วเลือก', listen_number: 'ฟังตัวเลข',
  listen_spelling: 'ฟังและสะกดคำ', listen_time: 'ฟังเวลา', listening_comprehension: 'ฟังเพื่อความเข้าใจ',
  listening_letter: 'ฟังตัวอักษร', number_to_words: 'เขียนจำนวนเป็นคำ', open_response: 'เขียนคำตอบ',
  plural_form: 'เขียนรูปพหูพจน์', proofreading: 'ตรวจแก้ประโยค', reading: 'อ่านแล้วตอบ',
  reading_comprehension: 'อ่านเพื่อความเข้าใจ', recall_meaning: 'นึกความหมาย', recall_word: 'นึกคำศัพท์',
  self_explanation: 'อธิบายด้วยตนเอง', sentence_dictation: 'เขียนตามคำบอก', situation_response: 'ตอบตามสถานการณ์',
  speaking: 'พูดตามโจทย์', spelling_dictation: 'เขียนตามการสะกด', time_to_words: 'เขียนเวลาเป็นคำ',
  translate_dialogue: 'แปลบทสนทนา', translate_th_en: 'แปลไทยเป็นอังกฤษ', translation: 'แปลข้อความ',
  verb_inflection: 'ผันกริยา', vocab_recall: 'ทบทวนคำศัพท์', word_order: 'เรียงคำเป็นประโยค',
}
const longAnswer = new Set(['dialogue_response', 'error_correction', 'open_response', 'proofreading', 'self_explanation',
  'situation_response', 'translate_dialogue', 'translate_th_en', 'translation'])

export function Practice({ data, endpoint, chapter, version, href, attemptKey, assessment = false, onResult }: {
  data: Exercise; endpoint: string; chapter: string; version: string; href: string; attemptKey: string; assessment?: boolean;
  onResult?: (feedback: Feedback) => void
}) {
  const { record } = useLearning()
  const [response, setResponse] = useState(() => data.type === 'proofreading'
    ? /[:：]\s*(.+)$/s.exec(data.prompt)?.[1] ?? '' : '')
  const [picked, setPicked] = useState<number[]>([])
  const [ending, setEnding] = useState('')
  const [feedback, setFeedback] = useState<Feedback>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [editingOrder, setEditingOrder] = useState(false)
  const [audioReady, setAudioReady] = useState(!data.audio_url)
  const feedbackHeading = useRef<HTMLHeadingElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const controller = useRef<AbortController | null>(null)
  const promptId = useId()
  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => { if (feedback) feedbackHeading.current?.focus() }, [feedback])
  const words = data.type === 'word_order' ? data.prompt.replace(/^.*?[:：]\s*/, '').split(/\s+\/\s+/) : []
  const tiles = words.length > 1
  const built = picked.map(index => words[index]).join(' ')
  const answer = tiles && !editingOrder ? ending && built ? built.replace(/[.?!]$/, '') + ending : built : response
  const blank = data.type === 'fill_blank' ? /_{2,}/.exec(data.prompt) : null

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!answer.trim() || feedback || controller.current || !audioReady) return
    setBusy(true)
    setError('')
    const active = new AbortController()
    controller.current = active
    try {
      const result = await request<Feedback>(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response: answer }), signal: active.signal,
      })
      if (active.signal.aborted) return
      setFeedback(result)
      onResult?.(result)
      void record({ type: 'attempt', key: attemptKey, href, title: data.prompt, result: result.result,
        exercise: { chapter, version, id: data.id } })
    } catch (failure) {
      if (!active.signal.aborted) setError(failure instanceof ApiError && failure.status === 409
        ? 'เนื้อหาเปลี่ยนแปลงแล้ว โปรดเปิดบทใหม่' : 'ตรวจคำตอบไม่สำเร็จ โปรดลองอีกครั้ง')
    } finally {
      controller.current = null
      if (!active.signal.aborted) setBusy(false)
    }
  }

  function retry() {
    setFeedback(undefined)
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('input:checked, textarea, input, button:not(:disabled)')?.focus())
  }

  return <>
    {data.reading && <details className="reading-context" open>
      <summary>บทอ่านประกอบ</summary>
      <Reader reading={{ ...data.reading, questions: [] }} chapter={chapter} allowed={false} questions={false} glossary={false} />
    </details>}
    <p className="activity-label">{exerciseNames[data.type] ?? data.type}</p>
    <p id={promptId} className={blank ? 'sr-only' : 'prompt'}>{data.prompt}</p>
    {data.status === 'ready' && data.audio_url && <AudioState state={data.media_state} url={data.audio_url} onReady={setAudioReady} />}
    {data.status === 'speaking_practice' ? <SpeakingPractice text={data.speaking_example} hint={data.speaking_hint}
      media={data.audio_url ? data : undefined} rehearsal /> : data.status !== 'ready' ? <>
      <p role="status" className="notice"><Headphones size={18} aria-hidden="true" />{unavailable[data.status]}</p>
      {data.status === 'audio_unavailable' &&
        <a className="button" href={libraryLink('reading', chapter)}>อ่านเนื้อหาของบทนี้</a>}
    </> : <form ref={form} onSubmit={submit}>
      {data.options?.length ? <fieldset aria-labelledby={promptId} disabled={busy || !!feedback}>
        <legend className="sr-only">เลือกคำตอบ</legend>
        <div className="choices">{data.options.map((option, index) => <label className="choice" key={option}>
          <input type="radio" aria-label={option} name={promptId + '-choice'} value={option} checked={option === response} onChange={() => setResponse(option)} />
          <span className="choice-key" aria-hidden="true">{index + 1}</span><span>{option}</span>
        </label>)}</div>
      </fieldset> : tiles && !editingOrder ? <fieldset disabled={busy || !!feedback} className="word-order">
        <legend>เลือกคำตามลำดับ</legend>
        <div className="tile-tray" aria-label="ประโยคของคุณ">{picked.length
          ? picked.map(index => <button type="button" className="word-tile chosen" key={index} aria-label={'นำ ' + words[index] + ' ออก'}
              onClick={() => setPicked(all => all.filter(item => item !== index))}>{words[index]}</button>)
          : <span className="muted">ประโยคของคุณจะแสดงที่นี่</span>}</div>
        <div className="tile-bank">{words.map((word, index) => <button className="word-tile" type="button" key={index}
          disabled={picked.includes(index)} onClick={() => setPicked(all => [...all, index])}>{word}</button>)}</div>
        {picked.length > 0 && <div className="punctuation-row"><span className="field-label">เครื่องหมายท้ายประโยค</span>
          {['.', '?', '!'].map(symbol => <button type="button" key={symbol} className="word-tile"
            aria-label={'เครื่องหมาย ' + symbol} aria-pressed={ending === symbol} onClick={() => setEnding(previous => previous === symbol ? '' : symbol)}>{symbol}</button>)}
        </div>}
        {picked.length > 0 && <p className="sentence-preview" lang="en">{answer}</p>}
        <div className="inline-actions"><button type="button" className="ghost" onClick={() => { setPicked([]); setEnding('') }}><RotateCcw size={15} />ล้างคำ</button>
          <button type="button" className="ghost" onClick={() => { setResponse(answer); setEditingOrder(true) }}>พิมพ์ประโยคเอง</button></div>
      </fieldset> : blank ? <label className="inline-blank">
        <span>{data.prompt.slice(0, blank.index)}</span><input aria-label="คำในช่องว่าง" aria-describedby={promptId}
          value={response} maxLength={2000} disabled={busy || !!feedback}
          onChange={event => setResponse(event.target.value)} /><span>{data.prompt.slice(blank.index + blank[0].length)}</span>
      </label> : <label className="response">คำตอบของคุณ
        {longAnswer.has(data.type) || editingOrder
          ? <textarea value={response} onChange={event => setResponse(event.target.value)} maxLength={2000} rows={3}
              disabled={busy || !!feedback} placeholder="พิมพ์คำตอบที่นี่"
              onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') form.current?.requestSubmit() }} />
          : <input value={response} onChange={event => setResponse(event.target.value)} disabled={busy || !!feedback}
              maxLength={2000} autoComplete="off" spellCheck={false} placeholder="พิมพ์คำตอบที่นี่" />}
      </label>}
      {!feedback && <button className="primary" type="submit" disabled={busy || !answer.trim() || !audioReady}>
        {busy ? 'กำลังตรวจ…' : assessment ? 'ส่งคำตอบ' : 'ตรวจคำตอบ'}</button>}
      {error && <p role="alert" className="error-text">{error}</p>}
    </form>}
    {feedback && <section aria-label="ผลการตรวจ" className="feedback" data-result={assessment ? 'recorded' : feedback.result}>
      <h3 ref={feedbackHeading} tabIndex={-1}>
        {assessment || feedback.result === 'correct' || feedback.result === 'matches_reference' ? <CheckCircle2 size={21} /> : <CircleHelp size={21} />}
        {assessment ? 'ส่งคำตอบแล้ว' : results[feedback.result]}</h3>
      {!assessment && <><p className="reference">{feedback.reference}</p><p>{feedback.explanation_th}</p>
        <button className="ghost" onClick={retry}><RotateCcw size={16} />ลองอีกครั้ง</button></>}
    </section>}
  </>
}
