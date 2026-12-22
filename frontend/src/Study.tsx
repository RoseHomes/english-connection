import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, Check, CheckCircle2, List, Timer } from 'lucide-react'
import type { Chapter, Feedback, Section, Step } from './api'
import { CHAPTER_PATH, libraryLink, readLocal, studyLink, writeLocal, type Workspace } from './routes'
import { Loading, RequestError, useRequest } from './shared'
import { DialoguePlayer, Pair, Reader } from './LearningContent'
import { AudioState } from './AudioPlayer'
import { Practice, results } from './Practice'
import { useLearning } from './learner'
import { SaveButton, TranslationControl } from './ui'

export const stepNames = {
  explanation: 'คำอธิบาย', vocabulary_card: 'คำศัพท์', example_card: 'ตัวอย่าง',
  reading_card: 'บทอ่าน', dialogue_card: 'บทสนทนา', exercise: 'แบบฝึกหัด', unsupported: 'เนื้อหา',
}

type CheckpointFeedback = Feedback & { prompt: string; index: number }

function Content({ step, chapter, version, endpoint, href, attemptKey, assessment, onAssessed }: {
  step: Step; chapter: string; version: string; endpoint: string; href: string; attemptKey: string; assessment: boolean;
  onAssessed: (feedback: CheckpointFeedback) => void
}) {
  switch (step.type) {
    case 'explanation':
      return <p className="explanation">{step.data.text_th}</p>
    case 'vocabulary_card':
      return <>
        <div className="resource-header"><p className="muted" lang="en">{[step.data.pos, step.data.ipa_us].filter(Boolean).join(' · ')}</p>
          <SaveButton item={{ href: libraryLink('vocabulary', chapter, step.data.id), title: step.data.en, detail: 'คำศัพท์ · ' + step.data.pos }} />
        </div>
        <div className="vocab-feature"><Pair {...step.data} /></div>
        <AudioState state={step.data.media_state} url={step.data.audio_url} label="เสียงคำศัพท์" />
        <div className="example"><span className="field-label">ตัวอย่างการใช้</span><Pair en={step.data.example_en} th={step.data.example_th} />
          <AudioState state={step.data.example_audio?.media_state} url={step.data.example_audio?.audio_url} label="เสียงประโยคตัวอย่าง" /></div>
      </>
    case 'example_card':
      return <><div className="example"><Pair {...step.data} /></div><AudioState state={step.data.media_state} url={step.data.audio_url} /></>
    case 'reading_card':
      return <Reader reading={step.data} chapter={chapter} />
    case 'dialogue_card':
      return <DialoguePlayer dialogue={step.data} />
    case 'exercise':
      return <Practice data={step.data} endpoint={endpoint} chapter={chapter} version={version} href={href} attemptKey={attemptKey} assessment={assessment}
        onResult={assessment ? feedback => onAssessed({ ...feedback, prompt: step.data.prompt, index: step.index }) : undefined} />
    default:
      return <p role="status" className="notice">เนื้อหารูปแบบนี้ยังเปิดใช้ไม่ได้</p>
  }
}

export function Study({ chapter, work }: { chapter: Chapter; work: Workspace }) {
  const [assessed, setAssessed] = useState<Record<string, CheckpointFeedback>>({})
  const lesson = work.kind === 'lesson' ? chapter.lessons.find(item => item.id === work.id) : undefined
  const resource = lesson ?? (work.kind === 'checkpoint' ? chapter.checkpoints.find(item => item.id === work.id) : undefined)
  if (!resource || work.index >= resource.size) {
    return <section className="notice"><h1>ไม่พบขั้นตอนนี้</h1><a href={CHAPTER_PATH + chapter.id}>กลับไปที่บท</a></section>
  }
  return <StudyStep key={studyLink(work)} chapter={chapter} work={work} title={resource.title_th ?? 'แบบทบทวนประจำบท'}
    sections={lesson?.sections ?? []} objective={lesson?.objective_th} minutes={lesson?.estimated_minutes}
    assessed={assessed} onAssessed={(key, feedback) => setAssessed(previous => ({ ...previous, [key]: feedback }))} />
}

function StudyStep({ chapter, work, title, sections, objective, minutes, assessed, onAssessed }: {
  chapter: Chapter; work: Workspace; title: string; sections: Section[]; objective?: string; minutes?: number;
  assessed: Record<string, CheckpointFeedback>; onAssessed: (key: string, feedback: CheckpointFeedback) => void
}) {
  const { activity, record } = useLearning()
  const [finished, setFinished] = useState(false)
  const path = '/chapters/' + work.chapter + '/' + work.kind + '/' + encodeURIComponent(work.id) + '/steps/' + work.index
  const version = '?version=' + chapter.version
  const { value: step, error, retry } = useRequest<Step>(path + version)
  const heading = useRef<HTMLHeadingElement>(null)
  const finishedHeading = useRef<HTMLHeadingElement>(null)
  const sessionKey = [work.chapter, chapter.version, work.kind, work.id].join(':')
  const recorded = activity.study[sessionKey]
  const assessment = work.kind === 'checkpoint'
  const href = studyLink(work)
  const recordedHref = useRef('')
  const history = [...new Map(activity.attempts.filter(item => item.key.startsWith(sessionKey + ':'))
    .map(item => [item.key, item])).values()]
  const feedback = Object.entries(assessed).filter(([key]) => key.startsWith(sessionKey + ':'))
    .map(([, value]) => value).sort((a, b) => a.index - b.index)
  useEffect(() => {
    if (step && recordedHref.current !== sessionKey + ':' + step.index) {
      recordedHref.current = sessionKey + ':' + step.index
      void record({ type: 'study', key: sessionKey, seen: [step.index], done: false,
        resume: { chapter: work.chapter, kind: work.kind, id: work.id, index: work.index, title, version: chapter.version } })
      window.scrollTo(0, 0)
      heading.current?.focus()
    }
  }, [chapter.version, record, sessionKey, step, title, work])
  useEffect(() => { if (finished) finishedHeading.current?.focus() }, [finished])

  const chapterHref = CHAPTER_PATH + chapter.id
  const currentSection = [...sections].reverse().find(section => section.start <= work.index)
  return <>
    <a className="breadcrumb" href={chapterHref}><ArrowLeft size={16} />{chapter.title_th}</a>
    <div className="study-title">
      <div><h1>{title}</h1>{objective && work.index === 0 && <p className="page-description">{objective}</p>}</div>
      {minutes && <span className="meta-pill"><Timer size={16} />{minutes} นาที</span>}
    </div>
    {error ? <RequestError error={error} retry={retry} /> : !step ? <Loading /> : finished ?
      <section className="study-panel recap"><CheckCircle2 size={36} />
        <h2 ref={finishedHeading} tabIndex={-1}>{assessment ? 'สรุปแบบประเมิน' : 'สรุปบทเรียน'}</h2>
        <p>เปิดเรียนแล้ว {recorded?.seen.length ?? 0} จาก {step.total} ขั้น · ส่งคำตอบ {history.length} ข้อ</p>
        {assessment && <p>ตอบถูกหรือใช้คำตอบที่ยอมรับ {history.filter(item => ['correct', 'matches_reference'].includes(item.result)).length} จาก {history.length} ข้อที่ตอบ · ประเมินด้วยตนเอง {history.filter(item => item.result === 'self_review').length} ข้อ</p>}
        {assessment && feedback.length > 0 && <section className="assessment-feedback"><h3>ตรวจคำอธิบายของข้อที่ส่งในรอบนี้</h3>
          {feedback.map(item => <details key={item.index} className="reading-context">
            <summary>ข้อ {item.index + 1} · {results[item.result]}</summary>
            <p>{item.prompt}</p><p className="reference">{item.reference}</p><p>{item.explanation_th}</p>
          </details>)}
        </section>}
        <div className="inline-actions"><a className="button primary" href={chapterHref}>กลับไปที่บท</a>
          <a className="button" href={'#/review/' + chapter.id}>ทบทวนเนื้อหา</a>
          <button className="ghost" onClick={() => { setFinished(false); requestAnimationFrame(() => heading.current?.focus()) }}>กลับไปขั้นสุดท้าย</button></div>
      </section> :
      <>
        <div className="study-toolbar">
          <div className="step-progress">
            <label htmlFor="step-progress">ขั้นที่ {step.index + 1} / {step.total}</label>
            <progress id="step-progress" max={step.total} value={step.index + 1} />
          </div>
          {!assessment && <TranslationControl />}
        </div>
        <div className="lesson-grid">
          <div className="lesson-body">
            <section className="study-panel">
              <div className="activity-heading"><span className="feature-icon"><BookOpen size={21} /></span><h2 ref={heading} tabIndex={-1}>{stepNames[step.type]}</h2></div>
              <Content step={step} chapter={chapter.id} version={chapter.version} endpoint={path + '/answer' + version} href={href}
                attemptKey={sessionKey + ':' + step.index} assessment={assessment}
                onAssessed={feedback => onAssessed(sessionKey + ':' + step.index, feedback)} />
            </section>
            <div className="study-actions">
              {step.index > 0 ? <a className="button" href={studyLink({ ...work, index: step.index - 1 })}><ArrowLeft size={16} />ก่อนหน้า</a> : <span />}
              {step.index + 1 < step.total
                ? <a className="button primary" href={studyLink({ ...work, index: step.index + 1 })}>ถัดไป <ArrowRight size={17} /></a>
                : <button className="primary" onClick={() => {
                  const seen = [...new Set([...(recorded?.seen ?? []), step.index])]
                  void record({ type: 'study', key: sessionKey, seen: [step.index], done: seen.length === step.total })
                  setFinished(true)
                }}>ดูสรุป <Check size={18} /></button>}
            </div>
          </div>
          {sections.length > 1 && <details className="lesson-outline" open={readLocal('english-connection.lesson-outline', matchMedia('(min-width: 921px)').matches)}
            onToggle={event => {
              if (event.currentTarget.open !== readLocal('english-connection.lesson-outline', matchMedia('(min-width: 921px)').matches)) {
                writeLocal('english-connection.lesson-outline', event.currentTarget.open)
              }
            }}>
            <summary><List size={18} /> โครงบทเรียน</summary>
            <ol>{sections.map(section => <li key={section.start}>
              <a aria-current={section.start === currentSection?.start ? 'step' : undefined} href={studyLink({ ...work, index: section.start })}>
                {stepNames[section.type as Step['type']] ?? stepNames.unsupported}
                <span>{section.start + 1}</span>
              </a>
            </li>)}</ol>
          </details>}
        </div>
      </>}
  </>
}
