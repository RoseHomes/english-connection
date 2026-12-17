import { AudioState } from './AudioPlayer'
import { useRef, useState } from 'react'
import { ArrowRight, Check, Layers, RotateCcw } from 'lucide-react'
import type { Vocabulary } from './api'
import { useLearning } from './learner'
import { Picker } from './ui'

const modes = [
  { value: 'en-th', label: 'English → ไทย' }, { value: 'th-en', label: 'ไทย → English' },
  { value: 'typing', label: 'พิมพ์และตรวจการสะกด' }, { value: 'match', label: 'จับคู่ความหมาย' },
]

export function Flashcards({ items }: { items: Vocabulary[] }) {
  const { prefs } = useLearning()
  const [mode, setMode] = useState('en-th')
  const [index, setIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [response, setResponse] = useState('')
  const [recalled, setRecalled] = useState(0)
  const [rated, setRated] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const set = items.slice(0, prefs.sessionSize)
  const word = set[index]
  const normalize = (text: string) => text.trim().normalize('NFC').toLocaleLowerCase()
  const matchChoices = word ? [...new Set([word.th, ...items.filter(item => item.en !== word.en).map(item => item.th)])]
    .slice(0, 4).sort((a, b) => a.localeCompare(b, 'th')) : []
  const match = mode === 'match' && matchChoices.length > 1
  const promptInEnglish = mode === 'en-th' || mode === 'match'
  function advance(known: boolean) {
    if (rated) return
    setRated(true)
    if (known) setRecalled(count => count + 1)
    setIndex(i => i + 1)
    setRevealed(false)
    setResponse('')
    requestAnimationFrame(() => { setRated(false); heading.current?.focus() })
  }
  function reset(next = mode) {
    setMode(next); setIndex(0); setRecalled(0); setRevealed(false); setResponse('')
  }
  return <section className="flash-workspace">
    <div className="flash-toolbar"><Picker label="วิธีทบทวน" value={mode} options={modes} onChange={reset} />
      <span className="meta-pill"><Layers size={16} />{Math.min(index + 1, set.length)} / {set.length}</span></div>
    {word ? <>
      <progress max={set.length} value={index} aria-label="ความคืบหน้าของชุดคำศัพท์" />
      <div className="flash-card">
        <p className="eyebrow">นึกคำตอบก่อนเปิดดู</p>
        <h2 ref={heading} tabIndex={-1} lang={promptInEnglish ? 'en' : 'th'}>{promptInEnglish ? word.en : word.th}</h2>
        <span className="muted" lang="en">{word.pos}</span>
        {mode === 'typing' && !revealed && <form className="flash-input" onSubmit={event => { event.preventDefault(); setRevealed(true) }}>
          <input aria-label="สะกดคำภาษาอังกฤษ" value={response} onChange={event => setResponse(event.target.value)} autoComplete="off" spellCheck={false} />
          <button className="primary" disabled={!response.trim()}>ตรวจการสะกด</button></form>}
        {match && !revealed && <div className="flash-matches">{matchChoices.map(choice => <button key={choice}
          onClick={() => { setResponse(choice); setRevealed(true) }}>{choice}</button>)}</div>}
        {!match && mode !== 'typing' && !revealed && <div><button className="primary" onClick={() => setRevealed(true)}>เปิดคำตอบ</button></div>}
        {revealed && <div className="flash-answer" aria-live="polite">
          {(match || mode === 'typing') && <p>{normalize(response) === normalize(match ? word.th : word.en)
            ? 'ตรงกับคำตอบในชุดนี้' : 'ลองเทียบกับคำตอบในชุดนี้'}</p>}
          <strong lang={promptInEnglish ? 'th' : 'en'}>{promptInEnglish ? word.th : word.en}</strong>
          <p lang="en">{word.example_en}</p>
          {word.audio_url && <AudioState url={word.audio_url} label="เสียงคำศัพท์" />}
          {word.example_audio?.audio_url && <AudioState url={word.example_audio.audio_url} label="เสียงประโยคตัวอย่าง" />}
        </div>}
      </div>
      {revealed && <div className="study-actions">
        {(match || mode === 'typing') ? <><span /><button className="primary" onClick={() => advance(normalize(response) === normalize(match ? word.th : word.en))}>ถัดไป <ArrowRight size={17} /></button></>
          : <><button onClick={() => advance(false)}><RotateCcw size={17} />ยังจำไม่ได้</button>
            <button className="primary" onClick={() => advance(true)}><Check size={17} />จำได้</button></>}
      </div>}
    </> : <div className="flash-card recap"><h2 ref={heading} tabIndex={-1}>ทบทวนครบ {set.length} คำ</h2>
      <p>จำได้หรือตรงกับคำตอบ {recalled} จาก {set.length} คำ</p>
      <button className="primary" onClick={() => reset()}>เริ่มชุดเดิมอีกครั้ง</button></div>}
  </section>
}
