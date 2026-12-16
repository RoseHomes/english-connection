import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, CheckCircle2, Headphones, Mic, PencilLine, RotateCcw } from 'lucide-react'
import type { ActivityCard, Chapter, ChapterCard, Concept, Dialogue, Exercise, Feedback, Library, Reading, ReviewSet, Vocabulary } from './api'
import { useCatalog } from './catalog'
import { Flashcards } from './Flashcards'
import { DailyReview } from './DailyReview'
import { AudioState, DialoguePlayer, Pair, Reader, Recorder } from './LearningContent'
import { useLearning } from './learner'
import { exerciseNames, Practice } from './Practice'
import { CHAPTER_PATH, libraryLink, practiceLink, readLocal, studyLink, writeLocal, type Destination } from './routes'
import { Loading, RequestError, useRequest } from './shared'
import { Empty, matches, PageHeading, Picker, SaveButton, SearchField, Translation, TranslationControl } from './ui'

export const libraryNames: Record<Destination, [string, string, string]> = {
  vocabulary: ['คำศัพท์', 'Vocabulary', 'ค้นความหมายในบริบท อ่านตัวอย่าง แล้วลองนึกคำศัพท์ด้วยตนเอง'],
  grammar: ['ไวยากรณ์และโครงสร้าง', 'Grammar', 'ค้นคำอธิบายตามหัวข้อบทเรียน เปิดตัวอย่าง และฝึกใช้โครงสร้าง'],
  reading: ['การอ่าน', 'Reading', 'อ่านเรื่องสั้น ค้นคำในอภิธานศัพท์ของบท แล้วลองตอบคำถาม'],
  dialogues: ['บทสนทนา', 'Dialogues', 'อ่านบทสนทนาตามลำดับ แล้วเลือกบทบาทเพื่อฝึกตอบ'],
  listening: ['การฟัง', 'Listening', 'เลือกบทและดูแบบฝึกที่ต้องใช้เสียงอ้างอิง'],
  speaking: ['การพูด', 'Speaking', 'อ่านออกเสียงตามโจทย์และฟังคลิปของตนเอง'],
  writing: ['การเขียน', 'Writing', 'ฝึกเรียงประโยค แปล และแก้ข้อความจากบทเรียนจริง'],
  review: ['ทบทวน', 'Review', 'ทบทวนคำศัพท์และข้อที่เคยตอบผิดตามกำหนด หรือเลือกชุดฝึกประจำบท'],
  assessments: ['แบบประเมิน', 'Assessments', 'เลือกแบบประเมินประจำบทเพื่อสำรวจหัวข้อที่ควรทบทวน'],
  progress: ['ความคืบหน้า', 'Progress', 'ข้อมูลการเรียนจากเบราว์เซอร์นี้'],
  saved: ['รายการบันทึก', 'Saved', 'กลับไปยังเนื้อหาที่บันทึกไว้ในเบราว์เซอร์นี้'],
  settings: ['ตั้งค่า', 'Settings', 'ปรับการอ่านและการฝึกให้เหมาะกับคุณ'],
}
const browseSize = 12

function useLibrary<T>(chapter: string, kind: string) {
  return useRequest<Library<T>>('/chapters/' + chapter + '/library/' + kind)
}

function Data<T>({ result, children }: { result: ReturnType<typeof useRequest<T>>; children: (data: T) => ReactNode }) {
  return result.error ? <RequestError error={result.error} retry={result.retry} /> : result.value === undefined ? <Loading /> : children(result.value)
}

export function SkillPage({ destination, chapter, id }: { destination: Destination; chapter?: string; id?: string }) {
  const catalog = useCatalog()
  const [level, setLevel] = useState('all')
  const stored = readLocal<string>('english-connection.filter.' + destination, '')
  const current = catalog.value?.find(item => item.id === (chapter ?? stored)) ?? catalog.value?.[0]
  const [title, label, description] = libraryNames[destination]
  return <>
    <PageHeading title={title} label={label} description={description} />
    {destination === 'review' && <DailyReview />}
    <Data result={catalog}>{chapters => {
      if (!current) return <Empty title="ยังไม่มีบทที่เปิดให้เรียน" />
      if (chapter && !chapters.some(item => item.id === chapter)) {
        return <Empty title="บทที่เลือกยังไม่เปิดให้เรียน"><a href={libraryLink(destination)}>เลือกบทอื่น</a></Empty>
      }
      const levels = [...new Set(chapters.map(item => item.level_target))]
      const selectedLevel = level === 'all' || current.level_target === level ? level : 'all'
      const available = chapters.filter(item => selectedLevel === 'all' || item.level_target === selectedLevel)
      const volumes = [...new Set(available.map(item => item.volume))]
      const groups = volumes.map(volume => {
        const items = available.filter(item => item.volume === volume)
        return { label: 'เล่ม ' + volume + ' · ' + items[0].level_target,
          options: items.map(item => ({ value: item.id, label: item.sequence + '. ' + item.title_th + ' / ' + item.title_en })) }
      })
      return <>
        <div className="library-filters">
          <Picker label="ระดับภาษา" value={selectedLevel} onChange={value => {
            setLevel(value)
            if (value !== 'all' && value !== current.level_target) {
              const next = chapters.find(item => item.level_target === value)
              if (next) location.hash = libraryLink(destination, next.id)
            }
          }} options={[{ value: 'all', label: 'ทุกระดับ' }, ...levels.map(value => ({ value, label: value }))]} />
          <Picker label="บทเรียนตามหัวข้อ" value={current.id} groups={groups} searchable onChange={value => {
            writeLocal('english-connection.filter.' + destination, value)
            location.hash = libraryLink(destination, value)
          }} />
          <a className="button ghost" href={CHAPTER_PATH + current.id}>เปิดหน้าบท <ArrowRight size={16} /></a>
        </div>
        <SkillContent key={destination + current.id} destination={destination} chapter={current} id={id} />
      </>
    }}</Data>
  </>
}

function SkillContent({ destination, chapter, id }: { destination: Destination; chapter: ChapterCard; id?: string }) {
  switch (destination) {
    case 'vocabulary': return <VocabularyLibrary chapter={chapter.id} id={id} />
    case 'grammar': return <GrammarLibrary chapter={chapter.id} id={id} />
    case 'reading': return <ReadingLibrary chapter={chapter.id} id={id} />
    case 'dialogues': return <DialogueLibrary chapter={chapter.id} id={id} />
    case 'writing': return <ActivityLibrary chapter={chapter.id} kind="writing" />
    case 'listening': return <Listening chapter={chapter.id} />
    case 'speaking': return <Speaking chapter={chapter.id} />
    case 'review': return <Review chapter={chapter.id} />
    case 'assessments': return <Assessments chapter={chapter.id} />
    default: return null
  }
}

function VocabularyLibrary({ chapter, id }: { chapter: string; id?: string }) {
  const result = useLibrary<Vocabulary>(chapter, 'vocabulary')
  const [query, setQuery] = useState('')
  const [pos, setPos] = useState('all')
  const [limit, setLimit] = useState(browseSize)
  const [flash, setFlash] = useState<Vocabulary[]>()
  return <Data result={result}>{({ items }) => {
    const filtered = items.filter(item => (pos === 'all' || item.pos === pos)
      && matches(item.en + ' ' + item.th + ' ' + item.example_en, query))
    const parts = [...new Set(items.map(item => item.pos))].filter(Boolean)
    const selected = items.find(item => item.id === id)
    return flash ? <>
      <button className="ghost breadcrumb" onClick={() => setFlash(undefined)}><ArrowLeft size={17} /> กลับไปที่คำศัพท์</button>
      <Flashcards items={flash} />
    </> : <>
      <div className="filter-bar">
        <SearchField value={query} onChange={value => { setQuery(value); setLimit(browseSize) }} label="ค้นคำศัพท์" placeholder="ค้นคำศัพท์หรือความหมาย…" />
        <Picker label="ชนิดคำ" value={pos} onChange={value => { setPos(value); setLimit(browseSize) }}
          options={[{ value: 'all', label: 'ทุกชนิดคำ' }, ...parts.map(value => ({ value, label: value }))]} />
        <TranslationControl />
        <button className="primary" disabled={!filtered.length} onClick={() => setFlash(selected
          ? [selected, ...filtered.filter(item => item.id !== selected.id)] : filtered)}>ฝึกด้วยบัตรคำ <ArrowRight size={17} /></button>
      </div>
      {selected && <article className="resource-panel"><div className="resource-header"><a href={libraryLink('vocabulary', chapter)}>← คำศัพท์ทั้งหมดในบท</a>
        <SaveButton item={{ href: libraryLink('vocabulary', chapter, selected.id), title: selected.en, detail: 'คำศัพท์ · ' + selected.pos }} /></div>
        <VocabularyEntry item={selected} /></article>}
      <div className="collection-heading"><h2>คำศัพท์ในบท</h2><span className="muted" role="status">{filtered.length} ความหมาย</span></div>
      {!filtered.length ? <Empty title="ไม่พบคำศัพท์ตามตัวกรอง" /> : <div className="vocab-grid">{filtered.slice(0, limit).map(item =>
        <article className="vocab-tile" key={item.id}>
          <div className="resource-header"><a className="vocab-word" lang="en" href={libraryLink('vocabulary', chapter, item.id)}>{item.en}</a>
            <SaveButton item={{ href: libraryLink('vocabulary', chapter, item.id), title: item.en, detail: 'คำศัพท์ · ' + item.pos }} /></div>
          <VocabularyEntry item={item} compact />
        </article>)}</div>}
      {limit < filtered.length && <button className="more-button" onClick={() => setLimit(n => n + browseSize)}>แสดงคำศัพท์เพิ่มเติม</button>}
      <a className="button" href={practiceLink(chapter, 'vocabulary-practice', 'start')}>ทำแบบฝึกคำศัพท์ตามบท <ArrowRight size={16} /></a>
    </>
  }}</Data>
}

function VocabularyEntry({ item, compact }: { item: Vocabulary; compact?: boolean }) {
  return <>
    <p className="word-meta" lang="en">{[item.pos, item.ipa_us].filter(Boolean).join(' · ')}</p>
    {compact ? <><Translation text={item.th} /><div className="small-example"><p className="english" lang="en">{item.example_en}</p></div></> : <>
      <div className="vocab-feature"><Pair {...item} /></div>
      <div className="example"><Pair en={item.example_en} th={item.example_th} /></div>
      <AudioState state={item.media_state} url={item.audio_url} />
    </>}
  </>
}

function ResourceTabs<T extends { id: string }>({ items, id, label, destination, chapter, children }: {
  items: T[]; id?: string; label: (item: T, index: number) => string; destination: Destination; chapter: string;
  children: (item: T, title: string) => ReactNode
}) {
  const item = id ? items.find(row => row.id === id) : items[0]
  if (!item) return <Empty title={id ? 'ไม่พบเนื้อหาที่เลือก' : 'ยังไม่มีเนื้อหาสำหรับบทนี้'}>
    {id && <a href={libraryLink(destination, chapter)}>ดูรายการในบท</a>}</Empty>
  const title = label(item, items.indexOf(item))
  return <>
    <div className="filter-bar resource-filters"><Picker label="เลือกเนื้อหา" value={item.id} onChange={value => { location.hash = libraryLink(destination, chapter, value) }}
      options={items.map((row, index) => ({ value: row.id, label: label(row, index) }))} />
      <TranslationControl /></div>
    <article className="resource-panel" key={item.id}><div className="resource-header">
      <h2>{title}</h2><SaveButton item={{ href: libraryLink(destination, chapter, item.id), title, detail: libraryNames[destination][0] }} /></div>
      {children(item, title)}
    </article>
  </>
}

function ReadingLibrary({ chapter, id }: { chapter: string; id?: string }) {
  const result = useLibrary<Reading>(chapter, 'reading')
  return <Data result={result}>{({ items }) => <ResourceTabs items={items} id={id} chapter={chapter} destination="reading"
    label={(item, i) => item.title_th ?? 'บทอ่าน ' + (i + 1)}>{item => <>
      <Reader reading={{ ...item, title_th: undefined }} chapter={chapter} />
      <a className="button primary" href={practiceLink(chapter, 'reading-practice', 'start')}>ฝึกตอบคำถามในบท <ArrowRight size={16} /></a>
    </>}</ResourceTabs>}</Data>
}

function DialogueLibrary({ chapter, id }: { chapter: string; id?: string }) {
  const result = useLibrary<Dialogue>(chapter, 'dialogues')
  return <Data result={result}>{({ items }) => <ResourceTabs items={items} id={id} chapter={chapter} destination="dialogues"
    label={item => item.title_th}>{item => <>
      <DialoguePlayer dialogue={{ ...item, title_th: '' }} />
      <a className="button primary" href={practiceLink(chapter, 'dialogue-practice', 'start')}>ฝึกโต้ตอบจากบทนี้ <ArrowRight size={16} /></a>
    </>}</ResourceTabs>}</Data>
}

function GrammarLibrary({ chapter, id }: { chapter: string; id?: string }) {
  const result = useLibrary<Concept>(chapter, 'grammar')
  const [query, setQuery] = useState('')
  return <Data result={result}>{({ items }) => {
    const filtered = items.filter(item => matches(item.title_th + ' ' + item.objective_th + ' ' + item.text_th, query))
    return <>
      <div className="filter-bar"><SearchField value={query} onChange={setQuery} label="ค้นหัวข้อไวยากรณ์" placeholder="ค้นหัวข้อหรือโครงสร้าง…" /></div>
      {!filtered.length ? <Empty title="ไม่พบหัวข้อที่ค้นหา" /> :
        <ResourceTabs items={filtered} id={filtered.some(item => item.id === id) ? id : undefined} chapter={chapter} destination="grammar" label={item => item.title_th}>
          {item => <>
            <p className="goal"><BookOpen size={18} />{item.objective_th}</p>
            <p className="explanation grammar-text">{item.text_th}</p>
            {item.examples.length > 0 && <div className="grammar-examples"><h3>ตัวอย่างจากบทเรียน</h3>
              {item.examples.map(example => <div className="example" key={example.id}><Pair {...example} /></div>)}
            </div>}
            <div className="inline-actions">
              <a className="button" href={studyLink({ chapter, kind: 'lesson', id: item.id, index: 0 })}>เปิดบทเรียนต้นฉบับ</a>
              {item.practice_index !== null && <a className="button primary" href={studyLink({ chapter, kind: 'lesson', id: item.id, index: item.practice_index })}>ฝึกใช้ในบทเรียน <ArrowRight size={16} /></a>}
            </div>
          </>}
        </ResourceTabs>}
    </>
  }}</Data>
}
function ActivityLibrary({ chapter, kind }: { chapter: string; kind: 'writing' | 'listening' }) {
  const result = useLibrary<ActivityCard>(chapter, kind)
  const [type, setType] = useState('all')
  return <Data result={result}>{({ items }) => {
    const types = [...new Set(items.map(item => item.type))]
    const filtered = type === 'all' ? items : items.filter(item => item.type === type)
    const ready = filtered.filter(item => item.status === 'ready').length
    return <>
      <div className="filter-bar"><Picker label="รูปแบบแบบฝึกหัด" value={type} onChange={setType}
        options={[{ value: 'all', label: 'ทุกรูปแบบ' }, ...types.map(value => ({ value, label: exerciseNames[value] ?? value }))]} />
        <span className="muted">{filtered.length} ข้อ · พร้อมฝึก {ready} ข้อ</span>
        {filtered.length > 0 && <a className="button primary" href={practiceLink(chapter, kind + (type === 'all' ? '' : ':' + type), 'start')}>
          {ready ? 'เริ่มชุดฝึก' : 'ดูสถานะแบบฝึก'} <ArrowRight size={16} /></a>}
      </div>
      {filtered.length === 0 ? <Empty title="ไม่มีแบบฝึกชนิดนี้ในบทที่เลือก" /> : <div className="activity-categories">
        {types.filter(value => type === 'all' || value === type).map(value => {
          const group = filtered.filter(item => item.type === value)
          return <a className="category-card" href={practiceLink(chapter, kind + ':' + value, 'start')} key={value}>
            {kind === 'listening' ? <Headphones size={21} /> : <PencilLine size={21} />}
            <span><strong>{exerciseNames[value] ?? value}</strong><small>{group.length} ข้อ{group.every(item => item.status !== 'ready') ? ' · รอเสียง' : ''}</small></span><ArrowRight size={16} />
          </a>
        })}
      </div>}
    </>
  }}</Data>
}

function Listening({ chapter }: { chapter: string }) {
  const stats = useRequest<Record<string, number>>('/media-status')
  return <>
    <section className="resource-panel availability"><span className="feature-icon"><Headphones size={24} /></span><div><h2>สถานะเสียงในหลักสูตร</h2>
      <Data result={stats}>{data => <>
        <p>{(data.pending ?? 0).toLocaleString()} รายการอยู่ระหว่างเตรียม · {data.ready ?? 0} รายการมีสถานะพร้อมในแหล่งข้อมูล</p>
        <p className="muted">{data.ready ? 'เลือกแบบฝึกที่มีไฟล์อ้างอิงพร้อมเล่น' : 'แบบฝึกที่ต้องใช้เสียงยังรอไฟล์เสียงที่ผ่านการตรวจ'}</p>
      </>}</Data>
      <div className="inline-actions"><a className="button" href={libraryLink('reading', chapter)}>อ่านบทอ่านแทน</a>
        <a className="button" href={libraryLink('dialogues', chapter)}>ฝึกอ่านบทสนทนา</a></div>
    </div></section>
    <ActivityLibrary chapter={chapter} kind="listening" />
  </>
}

function Speaking({ chapter }: { chapter: string }) {
  const result = useLibrary<ActivityCard>(chapter, 'speaking')
  return <section className="resource-panel">
    <div className="activity-heading"><span className="feature-icon"><Mic size={21} /></span><h2>ฝึกพูดด้วยตนเอง</h2></div>
    <p>เปิดบทสนทนา เลือกบทบาท และอ่านออกเสียง จากนั้นฟังคลิปของคุณเพื่อสังเกตจังหวะและความชัดเจน</p>
    <p className="notice">ยังไม่มีเสียงต้นแบบพร้อมเล่นหรือระบบให้คะแนนการออกเสียง</p>
    <div className="inline-actions"><a className="button primary" href={libraryLink('dialogues', chapter)}>เลือกบทสนทนา <ArrowRight size={16} /></a>
      <Data result={result}>{({ items }) => items.length > 0 && <a className="button" href={practiceLink(chapter, 'speaking', 'start')}>เปิดโจทย์ฝึกพูดในบท</a>}</Data></div>
    <Recorder />
  </section>
}

function Review({ chapter }: { chapter: string }) {
  const result = useLibrary<ReviewSet>(chapter, 'review')
  const { cards } = useLearning()
  const missed = cards.filter(card => card.kind === 'mistake' && card.interval === 0)
    .sort((a, b) => b.due - a.due).slice(0, 10)
  return <div className="review-grid">
    <section className="resource-panel"><h2>ชุดฝึกตามแผนของหลักสูตร</h2>
      <p className="muted">วันในแผนคือระยะทบทวนที่แนะนำ คุณเปิดฝึกชุดใดก็ได้</p>
      <Data result={result}>{({ items }) => items.length ? <ol className="simple-list">{items.map(item => <li key={item.id}>
        <a href={practiceLink(chapter, 'review', item.id)}><span><strong>ชุดวันที่ {item.day}</strong><small>{item.exercise_ids.length} ข้อ · {item.note_th}</small></span><ArrowRight size={18} /></a>
      </li>)}</ol> : <Empty title="ยังโหลดชุดทบทวนของบทฉบับนี้ไม่ได้" />}</Data>
    </section>
    <section className="resource-panel"><h2>ข้อที่ควรลองอีกครั้ง</h2><p className="muted">ข้อที่คำตอบล่าสุดยังไม่ถูกต้อง</p>
      {missed.length ? <ul className="simple-list">{missed.map(item => <li key={item.key}><a href={item.href}>
        <span>{item.title}</span><RotateCcw size={17} /></a></li>)}</ul> : <p>ยังไม่มีข้อผิดพลาดที่บันทึกไว้</p>}
      <a className="button" href={libraryLink('vocabulary', chapter)}>ทบทวนบัตรคำ</a>
    </section>
  </div>
}

function Assessments({ chapter }: { chapter: string }) {
  const result = useLibrary<{ id: string; title_th?: string; size: number; ready: number; formative_only?: boolean }>(chapter, 'assessments')
  return <Data result={result}>{({ items }) => <section className="resource-panel">
    <h2>แบบประเมินประจำบท</h2>
    <p className="muted">แบบประเมินใช้เพื่อทบทวนเนื้อหาประจำบท ผลขึ้นกับข้อที่คุณส่งคำตอบ</p>
    {items.length > 0 ? <ol className="simple-list">{items.map(item => <li key={item.id}>
      <a href={studyLink({ chapter, kind: 'checkpoint', id: item.id, index: 0 })}>
        <span><strong>{item.title_th ?? 'แบบทบทวนประจำบท'}</strong><small>พร้อมตอบ {item.ready} / {item.size} ข้อ · {item.formative_only === true ? 'แบบประเมินระหว่างเรียน' : 'ทบทวนภาพรวมของบท'}</small></span><ArrowRight size={17} /></a>
    </li>)}</ol> : <Empty title="ยังไม่มีแบบประเมินสำหรับบทนี้" />}
  </section>}</Data>
}

export function SkillPractice({ chapter, group, id }: { chapter: string; group: string; id: string }) {
  const { prefs } = useLearning()
  const [kind, type] = group.split(':')
  const result = useRequest<Library<ActivityCard | ReviewSet>>(kind === 'activity' ? '' : '/chapters/' + chapter + '/library/' + kind)
  const chapterResult = useRequest<Chapter>(kind === 'activity' ? '/chapters/' + chapter : '')
  const destination = ({
    writing: 'writing', listening: 'listening', speaking: 'speaking', review: 'review', 'reading-practice': 'reading',
    'dialogue-practice': 'dialogues', 'vocabulary-practice': 'vocabulary', activity: 'review',
  } as Record<string, Destination>)[kind]
  if (!destination) return <Empty title="ไม่พบชุดฝึกนี้"><a href="#/review">เปิดหน้าทบทวน</a></Empty>
  const title = type ? exerciseNames[type] ?? libraryNames[destination][0] : libraryNames[destination][0]
  return <>
    <a className="breadcrumb" href={libraryLink(destination, chapter)}><ArrowLeft size={17} />{libraryNames[destination][0]}</a>
    <PageHeading title={title} label="แบบฝึกจากบทเรียน" />
    {kind === 'activity' ? <Data result={chapterResult}>{data => <ActivitySession chapter={chapter} version={data.version} ids={[id]} />}</Data> :
      <Data result={result}>{({ version, items }) => {
        const list = kind === 'review' ? (items.find(item => 'exercise_ids' in item && item.id === id) as ReviewSet | undefined)?.exercise_ids ?? []
          : (items as ActivityCard[]).filter(item => !type || item.type === type).map(item => item.id)
        const start = id === 'start' || kind === 'review' ? 0 : list.indexOf(id)
        const ids = start < 0 ? [] : list.slice(start, start + prefs.sessionSize)
        return ids.length ? <ActivitySession chapter={chapter} version={version} ids={ids}
          nextHref={start + ids.length < list.length && kind !== 'review' ? practiceLink(chapter, group, list[start + ids.length]) : undefined}
          reviewRemaining={kind === 'review' ? list.slice(ids.length) : []}
        /> : <Empty title="ไม่พบแบบฝึกในชุดนี้" />
      }}</Data>}
  </>
}

function ActivitySession({ chapter, version, ids, nextHref, reviewRemaining = [] }: {
  chapter: string; version: string; ids: string[]; nextHref?: string; reviewRemaining?: string[]
}) {
  const [index, setIndex] = useState(0)
  const [results, setResults] = useState<Record<string, Feedback['result']>>({})
  const [extra, setExtra] = useState<string[]>([])
  const sequence = [...ids, ...extra]
  const id = sequence[index]
  const path = id ? '/chapters/' + chapter + '/activities/' + encodeURIComponent(id) : ''
  const query = '?version=' + version
  const result = useRequest<Exercise>(path ? path + query : '')
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (!id || result.value) heading.current?.focus() }, [id, result.value])
  if (!id) {
    const answered = Object.values(results)
    return <section className="study-panel recap"><CheckCircle2 size={32} /><h2 ref={heading} tabIndex={-1}>สรุปชุดฝึก</h2>
      <p>ส่งคำตอบ {answered.length} จาก {sequence.length} ข้อที่เปิด · ถูกหรือตรงคำตอบอ้างอิง {answered.filter(item => item === 'correct' || item === 'matches_reference').length} ข้อ</p>
      <p>ประเมินด้วยตนเอง {answered.filter(item => item === 'self_review').length} ข้อ · ข้ามหรือยังไม่พร้อม {sequence.length - answered.length} ข้อ</p>
      <div className="inline-actions">{nextHref && <a className="button primary" href={nextHref}>ฝึกชุดถัดไป <ArrowRight size={17} /></a>}
        {reviewRemaining.length > extra.length && <button className="primary" onClick={() => setExtra(all => [...all, ...reviewRemaining.slice(all.length, all.length + ids.length)])}>
          ฝึกต่อในชุดนี้</button>}
        <button onClick={() => { setIndex(0); setResults({}); setExtra([]) }}>ฝึกชุดเดิมอีกครั้ง</button></div>
    </section>
  }
  return <>
    <div className="study-toolbar"><div className="step-progress"><label htmlFor="skill-progress">ข้อ {index + 1} / {sequence.length}</label>
      <progress id="skill-progress" max={sequence.length} value={index + 1} /></div></div>
    <Data result={result}>{data => <section className="study-panel" key={id}>
      <h2 ref={heading} tabIndex={-1}>แบบฝึกหัด</h2>
      <Practice data={data} endpoint={path + '/answer' + query} chapter={chapter} version={version}
        href={practiceLink(chapter, 'activity', id)} attemptKey={[chapter, version, 'activity', id].join(':')}
        onResult={feedback => setResults(all => ({ ...all, [id]: feedback.result }))} />
    </section>}</Data>
    <div className="study-actions"><button disabled={!index} onClick={() => setIndex(i => i - 1)}><ArrowLeft size={16} />ก่อนหน้า</button>
      <button className={result.value?.status === 'ready' && !results[id] ? '' : 'primary'} disabled={!result.value && !result.error}
        onClick={() => setIndex(i => i + 1)}>{result.error || (result.value?.status === 'ready' && !results[id]) ? 'ข้ามข้อนี้' : index + 1 === sequence.length ? 'ดูสรุป' : 'ถัดไป'} <ArrowRight size={16} /></button></div>
  </>
}
