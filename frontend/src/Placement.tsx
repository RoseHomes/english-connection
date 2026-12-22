import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, ClipboardCheck, Clock3, Headphones, Languages, Layers, Pause } from 'lucide-react'
import { ApiError, request } from './api'
import { useCatalog } from './catalog'
import { CHAPTER_PATH, placementLink, studyLink, type Route } from './routes'
import { Loading, useRequest } from './shared'
import { matches, SearchField } from './ui'

const skills = {
  vocabulary: { label: 'คำศัพท์', icon: Layers },
  grammar: { label: 'ไวยากรณ์', icon: Languages },
  reading: { label: 'การอ่าน', icon: BookOpen },
  listening: { label: 'การฟัง', icon: Headphones },
}
type Skill = keyof typeof skills
const skillKeys = Object.keys(skills) as Skill[]
const levels = ['A1', 'A2', 'B1', 'B2'] as const
type Level = typeof levels[number]
type Chapter = { id: string; title_th: string; title_en: string; level_target: string }
type Summary = { id: string; started_at: string; finished_at: string | null; position: number; total: number;
  level: Level | null; correct: number | null }
type History = { active: Summary[]; history: Summary[]; more: boolean; guest_available: boolean }
type SkillScore = { band: number; correct: number; answered: number; total: number }
type Result = { level: Level | null; foundation: boolean; correct: number; answered: number; total: number;
  skills: Record<Skill, SkillScore>; recommendation: Chapter | null; chosen: Chapter | null;
  prerequisites: { chapter: string; lesson: string; title_th: string; chapter_title_th: string; skill: Skill }[] }
type InProgress = Summary & { question: { skill: Skill; prompt: string; choices: string[]; passage?: string; audio_url?: string } }
type Complete = Summary & { result: Result; previous?: Summary }
type Attempt = InProgress | Complete
type Auth = { token?: string }
const dateFormat = new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short' })
const prefix = '/placement'
const chapterStarts = ['ec-v01-u01', 'ec-v03-u01', 'ec-v04-u01', 'ec-v06-u01']

function changePlacement<T>(path: string, token: string | undefined, body?: unknown, method = 'POST') {
  const headers = new Headers()
  if (token) headers.set('Authorization', 'Bearer ' + token)
  if (body !== undefined) headers.set('Content-Type', 'application/json')
  return request<T>(prefix + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
}

function PlacementError({ error, retry }: { error: unknown; retry: () => void }) {
  const status = error instanceof ApiError ? error.status : undefined
  return <div className="notice placement-error" role="alert">
    <p>{status === 404 ? 'ไม่พบแบบทดสอบนี้ในบัญชีหรือเบราว์เซอร์ปัจจุบัน'
      : status === 409 ? 'ข้อมูลแบบทดสอบเปลี่ยนไป โปรดโหลดใหม่เพื่อทำต่อ'
      : status === 401 || status === 403 ? 'โปรดตรวจสอบการเข้าสู่ระบบแล้วลองใหม่'
      : 'เชื่อมต่อแบบทดสอบไม่ได้ โปรดลองอีกครั้ง'}</p>
    <button onClick={retry}>ลองอีกครั้ง</button>
  </div>
}

function HistoryList({ page, offset, setOffset, current, comparison }: {
  page: History; offset: number; setOffset: (offset: number) => void; current?: string; comparison?: ReactNode
}) {
  const history = page.history.filter(attempt => attempt.id !== current)
  return <section className="resource-panel placement-panel" aria-labelledby="placement-history">
    <h2 id="placement-history">ประวัติการวัดระดับ</h2>
    {comparison}
    {history.length === 0 ? <p className="muted">{current ? 'ยังไม่มีผลครั้งอื่นในหน้านี้' : 'ผลการทดสอบที่ทำเสร็จจะแสดงที่นี่'}</p> :
      <ul className="placement-list">{history.map(attempt => <li key={attempt.id}>
        <a className="placement-row" href={placementLink(attempt.id, true)}>
          <span><strong>{attempt.level ? 'ระดับ ' + attempt.level : 'ข้อมูลไม่พอประเมินระดับ'}</strong>
            <small>{dateFormat.format(new Date(attempt.finished_at!))}</small></span>
          <span>{attempt.correct}/{attempt.total} <ArrowRight size={17} aria-hidden="true" /></span>
        </a>
      </li>)}</ul>}
    {(offset > 0 || page.more) && <div className="inline-actions">
      {offset > 0 && <button onClick={() => setOffset(Math.max(0, offset - 12))}>ใหม่กว่า</button>}
      {page.more && <button onClick={() => setOffset(offset + 12)}>เก่ากว่า</button>}
    </div>}
  </section>
}

function Intro({ token }: Auth) {
  const [offset, setOffset] = useState(0)
  const { value, error, retry } = useRequest<History>(prefix + '/history?offset=' + offset, token)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')

  async function start() {
    setBusy(true)
    setFailure('')
    try {
      const attempt = await changePlacement<Attempt>('/attempts', token)
      location.hash = placementLink(attempt.id)
    } catch (error) {
      setFailure(error instanceof ApiError && error.status === 409
        ? 'โปรดเปิดใช้คุกกี้ในเบราว์เซอร์เพื่อบันทึกแบบทดสอบของผู้เยี่ยมชม'
        : 'เริ่มแบบทดสอบไม่ได้ โปรดลองอีกครั้ง')
    } finally {
      setBusy(false)
    }
  }

  async function importGuest() {
    setBusy(true)
    setFailure('')
    try {
      await changePlacement('/import', token)
      setOffset(0)
      retry()
    } catch {
      setFailure('นำเข้าประวัติไม่ได้ โปรดลองอีกครั้ง')
    } finally {
      setBusy(false)
    }
  }

  return <div className="placement-page">
    <section className="placement-hero">
      <div className="placement-intro-copy">
        <p className="placement-hero-range" lang="en">A1–B2</p>
        <h1>วัดระดับภาษาอังกฤษ</h1>
        <p>หาจุดเริ่มต้นที่เหมาะกับคุณ แบบทดสอบเริ่มจากคำถามพื้นฐานและปรับความยากตามคำตอบของคุณ</p>
        <div className="placement-intro-meta"><span><ClipboardCheck size={18} /> 40 ข้อ</span>
          <span><Clock3 size={18} /> ประมาณ 20–30 นาที</span></div>
        <div className="inline-actions">
          {value?.active.length ? <a className="button primary" href={placementLink(value.active[0].id)}>
            ทำแบบทดสอบต่อ <ArrowRight size={17} /></a>
            : <button className="primary" onClick={() => void start()} disabled={!value || busy}>
              {busy ? 'กำลังบันทึก…' : value?.history.length ? 'ทำแบบทดสอบอีกครั้ง' : 'เริ่มแบบทดสอบ'}
              <ArrowRight size={17} /></button>}
          <a className="button ghost" href="#/curriculum">ไปที่หลักสูตร</a>
        </div>
      </div>
      <div className="placement-skill-grid" role="group" aria-label="ทักษะที่ประเมิน">
        {skillKeys.map(skill => {
          const { label, icon: Icon } = skills[skill]
          return <div key={skill}><Icon size={23} aria-hidden="true" /><span>{label}</span></div>
        })}
      </div>
    </section>
    <div className="placement-intro-notes">
      <p>ทำได้ตามสมัครใจและไม่มีเวลานับถอยหลัง เตรียมหูฟังหรือลำโพงไว้สำหรับข้อฟัง คุณพักแล้วกลับมาทำต่อได้</p>
      <p className="muted">{token ? 'ความคืบหน้าและผลทดสอบบันทึกในบัญชีนี้ เปิดทำต่อบนอุปกรณ์อื่นได้เมื่อเข้าสู่ระบบ'
        : 'ความคืบหน้าและผลทดสอบของผู้เยี่ยมชมผูกกับเบราว์เซอร์นี้ คุณนำเข้าผลสู่บัญชีหลังเข้าสู่ระบบได้'}</p>
    </div>
    {failure && <p className="notice" role="alert">{failure}</p>}
    {error != null && <PlacementError error={error} retry={retry} />}
    {value?.guest_available && <section className="resource-panel placement-panel placement-import">
      <div><h2>นำเข้าแบบทดสอบจากเบราว์เซอร์นี้</h2><p className="muted">เพิ่มแบบทดสอบและผลของผู้เยี่ยมชมลงในบัญชีปัจจุบัน</p></div>
      <button onClick={() => void importGuest()} disabled={busy}>นำเข้าแบบทดสอบ</button>
    </section>}
    {value && value.active.length > 0 && <section className="resource-panel placement-panel">
      <h2>แบบทดสอบที่กำลังทำ</h2>
      <ul className="placement-list">{value.active.map(attempt => <li key={attempt.id}>
        <a className="placement-row" href={placementLink(attempt.id)}>
          <span><strong>ข้อ {attempt.position + 1} จาก {attempt.total}</strong>
            <small>เริ่ม {dateFormat.format(new Date(attempt.started_at))}</small></span>
          <ArrowRight size={17} aria-hidden="true" />
        </a>
      </li>)}</ul>
    </section>}
    {value && <HistoryList page={value} offset={offset} setOffset={setOffset} />}
  </div>
}

function ListeningClip({ url, token }: Auth & { url: string }) {
  const [clip, setClip] = useState<string>()
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let objectUrl: string | undefined
    void fetch(url, { signal: controller.signal, headers: token ? { Authorization: 'Bearer ' + token } : undefined })
      .then(response => {
        if (!response.ok) throw new ApiError(response.status)
        return response.blob()
      })
      .then(blob => {
        if (controller.signal.aborted) return
        objectUrl = URL.createObjectURL(blob)
        setClip(objectUrl)
        setFailed(false)
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [url, token, retry])
  return <div className="placement-audio">
    <p><Headphones size={18} /> ฟังเสียงแล้วเลือกคำตอบ</p>
    {failed ? <div className="inline-actions"><span role="alert">โหลดเสียงไม่ได้</span>
      <button type="button" onClick={() => { setFailed(false); setClip(undefined); setRetry(value => value + 1) }}>โหลดเสียงใหม่</button></div>
      : clip ? <audio controls src={clip} aria-label="เสียงสำหรับคำถาม" onError={() => setFailed(true)} />
        : <p role="status" className="muted">กำลังโหลดเสียง…</p>}
  </div>
}

function QuestionScreen({ attempt, token, onUpdate, reload }: Auth & {
  attempt: InProgress; onUpdate: (value: Attempt) => void; reload: () => void
}) {
  const { question, position, total } = attempt
  const [choice, setChoice] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<unknown>()
  const title = useRef<HTMLHeadingElement>(null)
  const { icon: Icon, label } = skills[question.skill]
  useEffect(() => {
    window.scrollTo(0, 0)
    title.current?.focus({ preventScroll: true })
  }, [])

  async function answer(selection: number | null) {
    setBusy(true)
    setFailure(undefined)
    try {
      const next = await changePlacement<Attempt>('/attempts/' + attempt.id + '/answer', token,
        { position, choice: selection })
      if ('result' in next) location.replace(placementLink(attempt.id, true))
      else onUpdate(next)
    } catch (error) {
      setFailure(error)
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (choice !== undefined) void answer(choice)
  }

  return <div className="placement-page placement-test">
    <header className="placement-test-heading">
      <div><h1 ref={title} tabIndex={-1}>วัดระดับภาษาอังกฤษ</h1>
        <p className="muted" aria-live="polite">ข้อ {position + 1} จาก {total} · {label}</p></div>
      <a className="button ghost" href={placementLink()}><Pause size={17} /> พักไว้ก่อน</a>
    </header>
    <progress className="placement-progress" max={total} value={position} aria-label="ข้อที่ทำแล้ว" />
    <form className="resource-panel placement-panel placement-question" onSubmit={submit}>
      <div className="placement-question-label"><Icon size={19} aria-hidden="true" /> {label}</div>
      {question.passage && <p className="placement-passage" lang="en">{question.passage}</p>}
      {question.audio_url && <ListeningClip url={question.audio_url} token={token} />}
      <fieldset disabled={busy}>
        <legend lang="en">{question.prompt}</legend>
        <div className="placement-options" lang="en">
          {question.choices.map((option, index) => <label className="placement-option" key={option}>
            <input type="radio" name="placement-choice" checked={index === choice} onChange={() => setChoice(index)} />
            <span>{option}</span>
          </label>)}
        </div>
      </fieldset>
      {failure instanceof ApiError && failure.status === 409 ? <PlacementError error={failure} retry={reload} />
        : failure != null && <p className="notice" role="alert">บันทึกคำตอบไม่ได้ โปรดลองส่งอีกครั้ง</p>}
      <div className="placement-question-actions">
        <button className="ghost" type="button" onClick={() => void answer(null)} disabled={busy}>ข้ามข้อนี้</button>
        <button className="primary" type="submit" disabled={busy || choice === undefined}>
          {busy ? 'กำลังบันทึก…' : position + 1 === total ? 'ส่งแบบทดสอบ' : 'ข้อต่อไป'} <ArrowRight size={17} />
        </button>
      </div>
    </form>
  </div>
}

function StartChapterForm({ current, save }: { current: Chapter | null; save: (chapter: string | null) => Promise<void> }) {
  const catalog = useCatalog()
  const [query, setQuery] = useState('')
  const [pending, setPending] = useState(false)
  const items = catalog.value?.filter(chapter => query.trim()
    ? matches([chapter.title_en, chapter.title_th, chapter.id, chapter.level_target].join(' '), query)
    : chapterStarts.includes(chapter.id)).slice(0, 8)
  async function choose(chapter: string | null) {
    setPending(true)
    try { await save(chapter) } finally { setPending(false) }
  }
  return <div className="placement-override">
    <SearchField label="ค้นหาบทเรียนหรือระดับเพื่อเลือกจุดเริ่ม" value={query} onChange={setQuery} />
    {catalog.error ? <PlacementError error={catalog.error} retry={catalog.retry} /> : !items ? <Loading />
      : items.length === 0 ? <p className="muted">ไม่พบบทเรียนตามคำค้น</p>
        : <ul className="placement-list">{items.map(chapter => <li key={chapter.id}>
          <button className="placement-row" onClick={() => void choose(chapter.id)} disabled={pending || current?.id === chapter.id}>
            <span><strong>{chapter.title_th}</strong><small lang="en">{chapter.title_en} · {chapter.level_target}</small></span>
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        </li>)}</ul>}
    {current && <button className="ghost" disabled={pending} onClick={() => void choose(null)}>ใช้จุดเริ่มที่ระบบแนะนำ</button>}
  </div>
}

function Results({ attempt, token, onUpdate }: Auth & { attempt: Complete; onUpdate: (result: Complete) => void }) {
  const { result, previous } = attempt
  const [edit, setEdit] = useState(false)
  const [failure, setFailure] = useState(false)
  const [offset, setOffset] = useState(0)
  const history = useRequest<History>(prefix + '/history?offset=' + offset, token)
  const editButton = useRef<HTMLButtonElement>(null)
  const chapter = result.chosen ?? result.recommendation
  const strongest = Math.max(...skillKeys.map(skill => result.skills[skill].band))
  const weakest = Math.min(...skillKeys.map(skill => result.skills[skill].band))
  const strengths = strongest < 0 ? [] : skillKeys.filter(skill => result.skills[skill].band === strongest)
  const needsPractice = skillKeys.filter(skill => result.skills[skill].band === weakest && (weakest < strongest || weakest < 0))
  const labels = (list: Skill[]) => list.map(skill => skills[skill].label).join(' · ')
  const comparison = previous ? <div>
    <h3>เปรียบเทียบกับครั้งก่อน</h3>
    <p>{dateFormat.format(new Date(previous.finished_at!))} · {previous.level ?? 'ข้อมูลไม่เพียงพอ'} → {result.level ?? 'ข้อมูลไม่เพียงพอ'}</p>
    <p className="muted">ความยากของคำถามปรับตามคำตอบในแต่ละครั้ง ใช้ระดับโดยประมาณเพื่อติดตามแนวโน้ม</p>
  </div> : undefined

  async function save(chapterId: string | null) {
    setFailure(false)
    try {
      const updated = await changePlacement<Complete>('/attempts/' + attempt.id + '/starting-chapter', token,
        { chapter: chapterId }, 'PATCH')
      onUpdate({ ...updated, previous })
      setEdit(false)
      editButton.current?.focus()
    } catch {
      setFailure(true)
    }
  }

  return <div className="placement-page">
    <a className="breadcrumb" href={placementLink()}><ArrowLeft size={16} /> แบบทดสอบและประวัติ</a>
    <section className="placement-hero placement-result-hero">
      <div>
        <h1>ผลวัดระดับภาษาอังกฤษ</h1>
        <p>ผลประเมินภายใน English Connection เพื่อแนะนำจุดเริ่มเรียน ไม่ใช่ใบรับรอง CEFR
          การทดสอบนี้ครอบคลุมคำศัพท์ ไวยากรณ์ การอ่านและการฟัง</p>
      </div>
      <div className="placement-result-metrics">
        <div><span>ระดับโดยประมาณ</span><strong>{result.level ?? 'ข้อมูลไม่เพียงพอ'}</strong></div>
        <div><span>คะแนนรวม</span><strong>{result.correct}/{result.total}</strong></div>
      </div>
    </section>
    {result.foundation && <p className="notice">แนะนำให้เริ่มที่พื้นฐาน A1 ผลครั้งนี้ยังยืนยันพื้นฐาน A1 ได้ไม่ครบทุกทักษะ</p>}
    {!result.level && <p className="notice">จำนวนคำตอบยังไม่พอประเมินระดับ ลองทำอีกครั้งหรือลองเริ่มที่บทพื้นฐานได้</p>}
    <div className="placement-results-grid">
      <section className="resource-panel placement-panel">
        <h2>คะแนนรายทักษะ</h2>
        <ul className="placement-score-list">
          {skillKeys.map(skill => {
            const info = skills[skill]
            const score = result.skills[skill]
            return <li key={skill}>
              <span><info.icon size={17} aria-hidden="true" /><strong>{info.label}</strong></span>
              <span className="muted">{levels[score.band] ?? 'หลักฐานพื้นฐานยังไม่พอ'}</span>
              <strong><span className="sr-only">ตอบถูก {score.correct} จาก {score.total} ข้อ</span>
                <span aria-hidden="true">{score.correct}/{score.total}</span></strong>
            </li>
          })}
        </ul>
        <p className="muted">ตอบ {result.answered} ข้อ · ข้าม {result.total - result.answered} ข้อ</p>
      </section>
      <section className="resource-panel placement-panel placement-insights">
        <h2>จุดแข็งและจุดที่ควรฝึก</h2>
        <div><h3>ทักษะที่ทำได้เด่น</h3><p>{strengths.length ? labels(strengths) : 'ยังมีหลักฐานไม่พอระบุจุดแข็ง'}</p></div>
        <div><h3>ทักษะที่ควรฝึกเพิ่ม</h3><p>{needsPractice.length ? labels(needsPractice) : 'ผลแต่ละทักษะใกล้เคียงกัน'}</p></div>
      </section>
    </div>
    <section className="resource-panel placement-panel">
      <h2>{result.chosen ? 'จุดเริ่มที่คุณเลือก' : 'บทเรียนที่แนะนำให้เริ่ม'}</h2>
      {chapter ? <div className="placement-recommendation">
        <div><h3>{chapter.title_th}</h3><p lang="en" className="muted">
          {!chapter.title_th.includes(chapter.title_en) && chapter.title_en + ' · '}{chapter.level_target}
        </p></div>
        <a href={CHAPTER_PATH + chapter.id} className="button primary">เปิดบทเรียน <ArrowRight size={17} /></a>
      </div> : <a href="#/curriculum">เลือกจากหลักสูตร</a>}
      {result.chosen && result.recommendation && result.chosen.id !== result.recommendation.id && <p className="muted">
        จุดเริ่มตามผลทดสอบ · <a href={CHAPTER_PATH + result.recommendation.id}>{result.recommendation.title_th}</a>
      </p>}
      <button className="ghost placement-edit" ref={editButton} type="button" aria-expanded={edit}
        onClick={() => { setEdit(open => !open); setFailure(false) }}>{edit ? 'ปิดการเลือกบทเรียน' : 'เลือกจุดเริ่มเอง'}</button>
      {edit && <StartChapterForm current={result.chosen} save={save} />}
      {failure && <p className="notice" role="alert">บันทึกจุดเริ่มไม่ได้ โปรดลองอีกครั้ง</p>}
    </section>
    {result.prerequisites.length > 0 && <section className="resource-panel placement-panel">
      <h2>บทเรียนแนะนำให้ทบทวนก่อนเริ่ม</h2>
      <ul className="placement-list">{result.prerequisites.map(item => <li key={item.chapter + item.lesson}>
        <a className="placement-row" href={studyLink({ chapter: item.chapter, kind: 'lesson', id: item.lesson, index: 0 })}>
          <span><strong>{item.title_th}</strong><small>{item.chapter_title_th} · {skills[item.skill].label}</small></span>
          <ArrowRight size={17} aria-hidden="true" />
        </a>
      </li>)}</ul>
    </section>}
    {history.error != null ? <PlacementError error={history.error} retry={history.retry} />
      : history.value ? <HistoryList page={history.value} offset={offset} setOffset={setOffset} current={attempt.id}
        comparison={comparison} /> : <Loading />}
  </div>
}

function AttemptPage({ id, results, token }: Auth & { id: string; results?: boolean }) {
  const { value, error, retry } = useRequest<Attempt>(prefix + '/attempts/' + id, token)
  const [updated, setUpdated] = useState<Attempt>()
  const attempt = updated ?? value
  const completed = attempt && 'result' in attempt
  useEffect(() => {
    if (attempt && completed !== !!results) location.replace(placementLink(id, completed))
  }, [attempt, completed, id, results])
  if (error && !attempt) return <div className="placement-page">
    <a className="breadcrumb" href={placementLink()}><ArrowLeft size={16} /> กลับไปหน้าวัดระดับ</a>
    <PlacementError error={error} retry={retry} />
  </div>
  if (!attempt || completed !== !!results) return <Loading />
  if ('result' in attempt) return <Results attempt={attempt} token={token} onUpdate={setUpdated} />
  return <QuestionScreen key={attempt.position} attempt={attempt} token={token} onUpdate={setUpdated}
    reload={() => { setUpdated(undefined); retry() }} />
}

export function Placement({ route, token }: Auth & { route: Extract<Route, { page: 'placement' }> }) {
  return route.id ? <AttemptPage key={String(route.results)} id={route.id} results={route.results} token={token} />
    : <Intro token={token} />
}
