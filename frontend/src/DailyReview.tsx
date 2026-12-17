import { AudioState } from './AudioPlayer'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, CalendarClock, CheckCircle2, Layers, RotateCcw } from 'lucide-react'
import type { Exercise, Library, Step, Vocabulary } from './api'
import { useLearning } from './learner'
import { dailyQueue, mastery, type Rating, type ReviewCard } from './learningEvents'
import { Practice } from './Practice'
import { parseRoute, practiceLink } from './routes'
import { Loading, useRequest } from './shared'
import { Empty } from './ui'

const grades: { value: Rating; label: string }[] = [
  { value: 'again', label: 'ยังจำไม่ได้' },
  { value: 'hard', label: 'จำได้ยาก' },
  { value: 'good', label: 'จำได้' },
  { value: 'easy', label: 'จำได้ง่าย' },
]

export function DailyReview() {
  const { cards, prefs, reviewTimes } = useLearning()
  const [now, setNow] = useState(() => Date.now())
  const [session, setSession] = useState<ReviewCard[]>()
  const [index, setIndex] = useState(0)
  const [count, setCount] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    const refresh = () => setNow(Date.now())
    const timer = window.setInterval(refresh, 30_000)
    window.addEventListener('focus', refresh)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [])
  useEffect(() => { if (session) heading.current?.focus() }, [index, session])
  const queue = dailyQueue(cards, now)
  const mastered = cards.filter(card => card.kind === 'vocabulary' && mastery(card) === 'mastered').length
  const midnight = new Date(now).setHours(0, 0, 0, 0)
  const today = reviewTimes.filter(at => at >= midnight).length
  const card = session?.[index]
  const current = cards.find(item => item.key === card?.key && item.lastId === card.lastId)
  const nextDue = cards.filter(item => item.due > now).reduce((min, item) => Math.min(item.due, min), Infinity)
  function next(reviewed: boolean) {
    if (reviewed) setCount(value => value + 1)
    setIndex(value => value + 1)
    setNow(Date.now())
  }
  function start(kind?: ReviewCard['kind']) {
    setNow(Date.now())
    setSession(queue.filter(item => !kind || item.kind === kind).slice(0, prefs.sessionSize))
    setIndex(0)
    setCount(0)
  }
  return <section className="resource-panel daily-review" aria-labelledby="daily-review-title">
    <div className="resource-header"><h2 id="daily-review-title"><CalendarClock size={22} /> ทบทวนวันนี้</h2></div>
    <div className="review-metrics">
      <span><strong>{queue.length}</strong> ถึงเวลาทบทวน</span>
      <span><strong>{today}</strong> ทบทวนวันนี้</span>
      <span><strong>{mastered}</strong> คำที่จำได้ระยะยาว</span>
    </div>
    {session ? card ? <>
      <div className="collection-heading"><h3 ref={heading} tabIndex={-1}>{card.kind === 'vocabulary' ? 'บัตรคำ' : 'ข้อที่เคยตอบผิด'}</h3>
        <span className="muted">{index + 1} / {session.length}</span></div>
      {card.kind === 'mistake' ? <MistakeCard key={card.key} card={card} next={next} /> : current ?
        <WordCard key={card.key} card={current} next={next} /> : <p className="notice">รายการนี้เปลี่ยนแปลงแล้ว</p>}
      <div className="inline-actions"><button className="ghost" onClick={() => next(false)}>ข้ามรายการนี้</button>
        <button className="ghost" onClick={() => setSession(undefined)}>ออกจากชุดทบทวน</button></div>
    </> : <div className="flash-card recap"><CheckCircle2 size={28} />
      <h3 ref={heading} tabIndex={-1}>จบชุดทบทวน</h3><p>ทบทวน {count} จาก {session.length} รายการ</p>
      <button onClick={() => setSession(undefined)}>กลับไปที่รายการทบทวน</button></div> : queue.length ?
      <div className="inline-actions">
        <button className="primary" onClick={() => start()}>เริ่มทบทวน <ArrowRight size={17} /></button>
        {queue.some(item => item.kind === 'vocabulary') && <button onClick={() => start('vocabulary')}><Layers size={17} /> คำศัพท์</button>}
        {queue.some(item => item.kind === 'mistake') && <button onClick={() => start('mistake')}><RotateCcw size={17} /> ข้อที่เคยตอบผิด</button>}
      </div> : Number.isFinite(nextDue) ?
        <p className="muted">ทบทวนครบแล้ว · รายการถัดไป {new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short' }).format(nextDue)}</p> :
        <p className="muted">บันทึกคำศัพท์เพื่อเริ่มทบทวน ข้อที่ตอบผิดจะเข้าคิวโดยอัตโนมัติ</p>}
  </section>
}

function WordCard({ card, next }: { card: ReviewCard; next: (reviewed: boolean) => void }) {
  const { record } = useLearning()
  const [revealed, setRevealed] = useState(false)
  const [busy, setBusy] = useState(false)
  const route = parseRoute(card.href)
  const vocabulary = route.page === 'library' && route.chapter ? '/chapters/' + route.chapter + '/library/vocabulary' : ''
  const result = useRequest<Library<Vocabulary>>(vocabulary)
  const word = result.value?.items.find(item => route.page === 'library' && item.id === route.id)
  if (vocabulary && !result.value && !result.error) return <Loading />
  if (!word) return <Empty title="เปิดบัตรคำนี้ไม่ได้">
    {result.error ? <button onClick={result.retry}>ลองอีกครั้ง</button> : <a href={card.href}>เปิดหน้าคำศัพท์</a>}
  </Empty>
  return <div className="flash-card daily-word">
    <h3 lang="en">{word.en}</h3>
    <p className="muted">{mastery(card) === 'mastered' ? 'จำได้ระยะยาว' : mastery(card) === 'new' ? 'คำใหม่' : 'กำลังฝึกจำ'} · {word.pos}</p>
    {revealed ? <>
      <div className="flash-answer" aria-live="polite"><strong>{word.th}</strong><p lang="en">{word.example_en}</p>
          {word.audio_url && <AudioState url={word.audio_url} label="เสียงคำศัพท์" />}
          {word.example_audio?.audio_url && <AudioState url={word.example_audio.audio_url} label="เสียงประโยคตัวอย่าง" />}<p>{word.example_th}</p></div>
      <div className="inline-actions review-grades">{grades.map(({ value, label }) => <button key={value} disabled={busy}
        className={value === 'good' ? 'primary' : undefined} onClick={async () => {
          setBusy(true)
          if (await record({ type: 'rating', href: card.href, rating: value, previous: card.lastId })) next(true)
          else setBusy(false)
        }}>{label}</button>)}</div>
    </> : <button className="primary" onClick={() => setRevealed(true)}>เปิดคำตอบ</button>}
  </div>
}

function MistakeCard({ card, next }: { card: ReviewCard; next: (reviewed: boolean) => void }) {
  const [graded, setGraded] = useState(false)
  const { activity } = useLearning()
  const route = parseRoute(card.href)
  const old = [...activity.attempts].reverse().find(item => item.href === card.href)
  const version = card.exercise?.version ?? old?.key.split(':')[1] ?? ''
  const chapter = card.exercise?.chapter ?? ('chapter' in route ? route.chapter : undefined)
  const prefix = chapter ? '/chapters/' + chapter : ''
  const resource = card.exercise?.id ?? (route.page === 'practice' ? route.id : undefined)
  const path = prefix && resource ? prefix + '/activities/' + encodeURIComponent(resource) : prefix && route.page === 'study' ?
    prefix + '/' + route.kind + '/' + encodeURIComponent(route.id) + '/steps/' + route.index : ''
  const query = '?version=' + version
  const result = useRequest<Exercise | Step>(path && version ? path + query : '')
  const data = result.value && ('data' in result.value ? result.value.type === 'exercise' ? result.value.data : undefined : result.value)
  if (path && version && !result.value && !result.error) return <Loading />
  if (!data || !chapter || data.status !== 'ready') return <Empty title="แบบฝึกเดิมยังเปิดทบทวนไม่ได้">
    <a href={card.href}>เปิดบทหรือแบบฝึกฉบับปัจจุบัน</a>
  </Empty>
  const href = resource ? practiceLink(chapter, 'activity', resource) : card.href
  return <div className="study-panel daily-mistake">
    <Practice data={data} endpoint={path + '/answer' + query} chapter={chapter} version={version}
      href={href} attemptKey={old?.key ?? [chapter, version, 'activity', data.id].join(':')} onResult={() => setGraded(true)} />
    {graded && <button className="primary" onClick={() => next(true)}>ถัดไป <ArrowRight size={17} /></button>}
  </div>
}
