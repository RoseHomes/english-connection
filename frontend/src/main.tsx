import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import * as Dialog from '@radix-ui/react-dialog'
import { ArrowLeft, ArrowRight, BookOpen, BookOpenText, Bookmark, ChartNoAxesColumnIncreasing, ChevronRight,
  CircleCheck, ClipboardCheck, Compass, GraduationCap, Headphones, Languages, Layers, Menu, MessagesSquare,
  Mic, Moon, PanelLeftClose, PanelLeftOpen, PencilLine, RotateCcw, Settings, Sun, UserRound, X, type LucideIcon } from 'lucide-react'
import { useAccount, type AccountState } from './account'
import { AccountPanel } from './AccountPanel'
import type { Chapter } from './api'
import { CatalogContext, useCatalog } from './catalog'
import { LearningContext, PREFERENCES, readPreferences, useLearning } from './learner'
import { dailyQueue, mastery } from './learningEvents'
import { useLearningStore } from './learningStore'
import { libraryNames, SkillPage, SkillPractice } from './Libraries'
import { CHAPTER_PATH, libraryLink, parseRoute, placementLink, readLocal, studyLink, writeLocal, type Destination, type Route } from './routes'
import { Loading, RequestError, useRequest } from './shared'
import { Study } from './Study'
import { Empty, matches, PageHeading, Picker, PlaybackSpeedControl, SaveButton, SearchField, TranslationControl } from './ui'
import '@fontsource-variable/inter'
import '@fontsource-variable/noto-sans-thai'
import './style.css'

const Placement = lazy(() => import('./Placement').then(module => ({ default: module.Placement })))

type NavItem = [id: 'home' | 'curriculum' | 'settings' | 'account' | 'placement' | Destination, text: string, icon: LucideIcon]
const navigation: { group: string; items: NavItem[] }[] = [
  { group: 'เรียนรู้', items: [['home', 'หน้าแรก', Compass], ['curriculum', 'หลักสูตร', BookOpen], ['vocabulary', 'คำศัพท์', Layers], ['grammar', 'ไวยากรณ์', Languages]] },
  { group: 'ฝึกทักษะ', items: [['reading', 'การอ่าน', BookOpenText], ['listening', 'การฟัง', Headphones], ['speaking', 'การพูด', Mic],
    ['writing', 'การเขียน', PencilLine], ['dialogues', 'บทสนทนา', MessagesSquare]] },
  { group: 'การเรียนของฉัน', items: [['review', 'ทบทวน', RotateCcw], ['assessments', 'แบบประเมิน', ClipboardCheck],
    ['placement', 'วัดระดับภาษา', GraduationCap],
    ['progress', 'ความคืบหน้า', ChartNoAxesColumnIncreasing], ['saved', 'รายการบันทึก', Bookmark]] },
  { group: '', items: [['settings', 'ตั้งค่า', Settings], ['account', 'บัญชี', UserRound]] },
]
const navHref = (id: NavItem[0]) => id === 'home' ? '#/' : '#/' + id
function navActive(route: Route) {
  return route.page === 'library' ? route.destination : route.page === 'chapter' || route.page === 'study' ? 'curriculum'
    : route.page === 'practice' ? route.group.startsWith('writing') ? 'writing' : route.group.startsWith('listening') ? 'listening'
      : route.group === 'speaking' ? 'speaking' : route.group === 'reading-practice' ? 'reading'
        : route.group === 'dialogue-practice' ? 'dialogues' : route.group === 'vocabulary-practice' ? 'vocabulary' : 'review'
    : route.page
}

function Brand() {
  return <a className="brand" href="#/" aria-label="English Connection"><span className="brand-mark"><GraduationCap size={23} /></span>
    <span className="brand-name" lang="en">English<span>Connection</span></span></a>
}

function Navigation({ active, close }: { active: string; close?: () => void }) {
  return <nav aria-label="เมนูหลัก" className="navigation">{navigation.map(group => <div className="nav-group" key={group.group}>
    {group.group && <div className="nav-caption">{group.group}</div>}
    {group.items.map(([id, title, Icon]) => <a key={id} href={navHref(id)} onClick={close} aria-current={active === id ? 'page' : undefined}
      aria-label={title} title={title}><Icon size={18} strokeWidth={1.8} aria-hidden="true" /><span>{title}</span></a>)}
  </div>)}</nav>
}

function Home() {
  const { value, error, retry } = useCatalog()
  const { activity, resume, cards, status } = useLearning()
  const active = value?.find(item => item.id === resume?.chapter) ?? value?.[0]
  const resumeData = useRequest<Chapter>(resume ? '/chapters/' + resume.chapter : '')
  const sameVersion = resumeData.value?.version === resume?.version
  const done = Object.entries(activity.study).filter(([key, entry]) => key.split(':')[2] === 'lesson' && entry.done).length
  const attempts = activity.attempts.length
  const links: { page: Destination; icon: LucideIcon; text: string; tone: string }[] = [
    { page: 'vocabulary', icon: Layers, text: 'นึกคำศัพท์จากตัวอย่างจริง', tone: 'violet' },
    { page: 'reading', icon: BookOpenText, text: 'อ่านเรื่องสั้นพร้อมอภิธานศัพท์', tone: 'teal' },
    { page: 'writing', icon: PencilLine, text: 'ลองเรียงคำและเขียนประโยค', tone: 'amber' },
    { page: 'review', icon: RotateCcw, text: dailyQueue(cards, Date.now()).length + ' รายการถึงเวลาทบทวน', tone: 'rose' },
  ]
  return <>
    <PageHeading label="YOUR LEARNING SPACE" title="พื้นที่เรียนของคุณ" description="เรียนจากบทเรียนจริง แล้วฝึกใช้ภาษาในแบบของคุณ" />
    <div className="home-grid">
      <section className="home-hero">
        <div className="hero-content">
          <span className="hero-course"><BookOpen size={16} />{active ? 'เล่ม ' + active.volume + ' · ' + active.level_target : 'หลักสูตร A1–B2'}</span>
          <h2>{resume ? 'เรียนต่อจากครั้งก่อน' : 'เริ่มเรียน'}</h2>
          <p className="hero-title">{resume ? resume.title : active?.title_th ?? 'หลักสูตรภาษาอังกฤษ'}</p>
          {active && <p className="hero-en" lang={resume && sameVersion ? 'th' : 'en'}>{resume && sameVersion ? 'ขั้นที่ ' + (resume.index + 1) : active.title_en}</p>}
          <div className="hero-actions">
            {resume && !resumeData.value && !resumeData.error ? <span className="hero-link" role="status">กำลังตรวจขั้นที่บันทึก…</span>
              : resume && sameVersion ? <a className="button primary" href={studyLink(resume)}>กลับไปที่ขั้นเดิม <ArrowRight size={18} /></a>
              : <a className="button primary" href={active ? CHAPTER_PATH + active.id : '#/curriculum'}>{resume ? 'เปิดบทเรียน' : 'เริ่มบทแรก'} <ArrowRight size={18} /></a>}
            <a className="hero-link" href="#/curriculum">ดูหลักสูตร <ChevronRight size={15} /></a>
            {!resume && <a className="hero-link" href={placementLink()}>วัดระดับภาษา <ChevronRight size={15} /></a>}
          </div>
        </div>
        <div className="study-art" aria-hidden="true">
          <div className="art-orbit" /><div className="art-orbit orbit-inner" /><span className="art-spark spark-one">✦</span><span className="art-spark spark-two">✦</span>
          <div className="art-book"><div className="art-page art-left"><span>Aa</span><i /><i /><i /></div><div className="art-page art-right"><i /><i /><i /><i /></div></div>
          <div className="art-speech">Hello<span>.</span></div><div className="art-pen" /><div className="art-dot" />
        </div>
      </section>
      <section className="home-progress">
        <div className="resource-header"><span className="feature-icon"><ChartNoAxesColumnIncreasing size={22} /></span><a className="icon-button" href="#/progress" aria-label="ดูความคืบหน้า"><ArrowRight size={18} /></a></div>
        <h2>ความคืบหน้าของฉัน</h2><p>{status === 'guest' ? 'ข้อมูลในเบราว์เซอร์นี้' : 'ข้อมูลในบัญชีของคุณ'}</p>
        <div className="home-stats"><div><strong>{done}</strong><span>บทเรียนที่จบ</span></div><div><strong>{attempts}</strong><span>คำตอบที่ส่ง</span></div></div>
      </section>
    </div>
    {error && <RequestError error={error} retry={retry} />}
    {resumeData.error && <RequestError error={resumeData.error} retry={resumeData.retry} />}
    <section className="home-suggestions">
      <div className="collection-heading"><div><h2>ฝึกเพิ่มเติมวันนี้</h2><p className="muted">เลือกกิจกรรมจากเนื้อหาในหลักสูตร</p></div></div>
      <div className="shortcut-grid">{links.map(({ page, icon: Icon, text, tone }) => <a className="shortcut" href={libraryLink(page, active?.id)} key={page}>
        <div className="resource-header"><span className={'feature-icon ' + tone}><Icon size={22} strokeWidth={1.8} /></span><ArrowRight size={18} /></div>
        <h3>{libraryNames[page][0]}</h3><p>{text}</p>
      </a>)}</div>
    </section>
    {active && <a className="course-strip" href={CHAPTER_PATH + active.id}><span className="feature-icon"><GraduationCap size={23} /></span>
      <span><strong>หลักสูตรของคุณ</strong><small>เล่ม {active.volume} · {active.level_target} · {active.title_th}</small></span><ArrowRight size={19} /></a>}
  </>
}

function Curriculum() {
  const { value, error, retry } = useCatalog()
  const { activity } = useLearning()
  const [volume, setVolume] = useState(() => readLocal<number>('english-connection.curriculum.volume', 1))
  const [query, setQuery] = useState('')
  const [level, setLevel] = useState('all')
  const volumes = [...new Set(value?.map(item => item.volume) ?? [])]
  const levels = [...new Set(value?.map(item => item.level_target) ?? [])]
  const filtered = value?.filter(item => (query.trim() || volume === item.volume || volume === 0)
    && (level === 'all' || level === item.level_target) && matches(item.title_en + ' ' + item.title_th + ' ' + item.id, query)) ?? []
  return <>
    <PageHeading title="หลักสูตร" label="CURRICULUM" description="เลือกเล่มตามระดับ หรือค้นหัวข้อที่อยากฝึกได้ทันที" />
    {error ? <RequestError error={error} retry={retry} /> : !value ? <Loading /> : <>
      <div className="volume-grid" aria-label="เล่มในหลักสูตร">
        {volumes.map(item => {
          const chapters = value.filter(chapter => chapter.volume === item)
          return <button key={item} aria-pressed={!query.trim() && item === volume} className="volume-choice" data-volume={item}
            onClick={() => { setQuery(''); setLevel('all'); setVolume(item); writeLocal('english-connection.curriculum.volume', item) }}>
            <BookOpen size={19} /><span><strong>เล่ม {item}</strong><small>{chapters[0].level_target}</small></span>
          </button>
        })}
      </div>
      <div className="filter-bar">
        <SearchField label="ค้นหาบทในหลักสูตร" placeholder="ค้นทุกเล่มด้วยชื่อหรือหัวข้อ…" value={query} onChange={setQuery} />
        <Picker label="ระดับภาษา" value={level} options={[{ value: 'all', label: 'ทุกระดับ' }, ...levels.map(item => ({ value: item, label: item }))]}
          onChange={value => { setLevel(value); if (value !== 'all') setVolume(0) }} />
      </div>
      <section className="resource-panel chapter-list">
        <div className="collection-heading"><h2>{query.trim() || !volume ? 'ผลการค้นหา' : 'บทในเล่ม ' + volume}</h2>
          <span className="muted" role="status">{filtered.length} บท</span></div>
        {filtered.length ? <ol className="curriculum-list">{filtered.map(chapter => {
          const started = Object.entries(activity.study).some(([key]) => key.startsWith(chapter.id + ':'))
          return <li key={chapter.id}><a className="curriculum-item" href={CHAPTER_PATH + chapter.id}>
            <span className="sequence">{String(chapter.sequence).padStart(2, '0')}</span>
            <span><strong>{chapter.title_th}</strong><span className="english-title" lang="en">{chapter.title_en}</span></span>
            <span className="row-meta">{chapter.level_target} · {chapter.lesson_count ?? 0} บทเรียน{started ? ' · เริ่มแล้ว' : ''}</span><ChevronRight size={18} />
          </a></li>
        })}</ol> : <Empty title="ไม่พบบทตามตัวกรอง"><button className="ghost" onClick={() => { setQuery(''); setLevel('all'); setVolume(1) }}>ล้างตัวกรอง</button></Empty>}
      </section>
    </>}
  </>
}

function ChapterView({ chapter }: { chapter: Chapter }) {
  const { activity, resume } = useLearning()
  const { value } = useCatalog()
  const prerequisites = chapter.prerequisites.filter(item => item.available)
  const skillPages = (['vocabulary', 'grammar', 'reading', 'dialogues'] as const)
    .filter((_, i) => chapter.lessons.some(lesson => lesson.sections.some(section => section.type === ['vocabulary_card', 'explanation', 'reading_card', 'dialogue_card'][i])))
  const canResume = resume?.chapter === chapter.id && resume.version === chapter.version
  const first = chapter.lessons.find(item => item.size > 0)
  const action = canResume ? studyLink(resume) : first ? studyLink({ chapter: chapter.id, kind: 'lesson', id: first.id, index: 0 }) : ''
  return <>
    <a className="breadcrumb" href="#/curriculum"><ArrowLeft size={16} /> หลักสูตร</a>
    <section className="chapter-hero">
      <div className="resource-header"><span className="meta-pill">เล่ม {chapter.volume} · {chapter.level_target}</span>
        <SaveButton item={{ href: CHAPTER_PATH + chapter.id, title: chapter.title_th, detail: chapter.title_en }} /></div>
      <h1>{chapter.title_th}</h1><p className="chapter-subtitle" lang="en">{chapter.title_en}</p>
      <p className="muted">{chapter.lessons.length} บทเรียน</p>
      {action && <a className="button primary" href={action}>{canResume ? 'เรียนต่อจากขั้นเดิม' : 'เริ่มบทเรียน'} <ArrowRight size={17} /></a>}
    </section>
    <div className="chapter-layout">
      <section className="resource-panel chapter-list"><div className="collection-heading"><h2>บทเรียนในบทนี้</h2></div>
        {chapter.lessons.length ? <ol className="curriculum-list">{chapter.lessons.map((lesson, index) => {
          const record = activity.study[[chapter.id, chapter.version, 'lesson', lesson.id].join(':')]
          return <li key={lesson.id}><a className="curriculum-item" href={studyLink({ chapter: chapter.id, kind: 'lesson', id: lesson.id, index: 0 })}>
            <span className="sequence">{record?.done ? <CircleCheck size={19} /> : index + 1}</span>
            <span><strong>{lesson.title_th}</strong><span className="english-title">{lesson.objective_th}</span></span>
            <span className="row-meta">{record ? (record.done ? 'จบแล้ว' : record.seen.length + '/' + lesson.size + ' ขั้น') : lesson.estimated_minutes + ' นาที'}</span><ChevronRight size={17} />
          </a></li>
        })}</ol> : <Empty title="ยังไม่มีบทเรียน" />}
      </section>
      {(chapter.objectives_th.length > 0 || prerequisites.length > 0 || skillPages.length > 0) && <div className="chapter-side">
        {chapter.objectives_th.length > 0 && <section className="resource-panel"><h2>สิ่งที่จะได้ฝึก</h2><ul className="objectives">
          {chapter.objectives_th.map((item, index) => <li key={index}>{item}</li>)}</ul></section>}
        {prerequisites.length > 0 && <section className="resource-panel"><h2>บทที่แนะนำก่อนเรียน</h2><ul className="simple-list">
          {prerequisites.map((item, index) => <li key={item.id}>
            <a href={CHAPTER_PATH + item.id}>{value?.find(row => row.id === item.id)?.title_th ?? 'บทที่แนะนำ ' + (index + 1)}<ChevronRight size={16} /></a>
          </li>)}</ul></section>}
        {skillPages.length > 0 && <section className="resource-panel"><h2>ฝึกตามทักษะ</h2><ul className="simple-list">
          {skillPages.map(page => <li key={page}><a href={libraryLink(page, chapter.id)}>{libraryNames[page][0]}<ChevronRight size={16} /></a></li>)}
        </ul></section>}
      </div>}
    </div>
    {!!chapter.checkpoints.length && <section className="resource-panel chapter-list"><div className="collection-heading"><h2>แบบประเมินประจำบท</h2></div>
      <ul className="simple-list">{chapter.checkpoints.map(item => <li key={item.id}><a href={studyLink({ chapter: chapter.id, kind: 'checkpoint', id: item.id, index: 0 })}>
        <span><strong>{item.title_th ?? 'แบบทบทวนประจำบท'}</strong><small>{item.size} ข้อ</small></span><ArrowRight size={17} /></a></li>)}</ul>
    </section>}
  </>
}

function Learning({ route }: { route: Extract<Route, { page: 'study' | 'chapter' }> }) {
  const { value, error, retry } = useRequest<Chapter>('/chapters/' + route.chapter)
  if (error) return <RequestError error={error} retry={retry} />
  if (!value) return <Loading />
  return route.page === 'study' ? <Study chapter={value} work={route} /> : <ChapterView chapter={value} />
}

function ProgressPage() {
  const { activity, reviewTimes, cards, status } = useLearning()
  const { value } = useCatalog()
  const [period, setPeriod] = useState('all')
  const from = period === 'all' ? 0 : Date.now() - Number(period) * 86400000
  const scored = activity.attempts.filter(item => item.at >= from)
  const visited = Object.entries(activity.study).filter(([, item]) => item.at >= from)
  const finished = visited.filter(([key, item]) => item.done && key.split(':')[2] === 'lesson').length
  const total = value?.reduce((sum, item) => sum + (item.lesson_count ?? 0), 0)
  const correct = scored.filter(item => ['correct', 'matches_reference'].includes(item.result)).length
  const graded = scored.filter(item => item.result !== 'self_review').length
  return <>
    <PageHeading title="ความคืบหน้า" label="PROGRESS" description={status === 'guest' ? 'สถิติการเรียนในเบราว์เซอร์นี้' : 'สถิติการเรียนจากอุปกรณ์ที่เชื่อมกับบัญชีของคุณ'} />
    <div className="filter-bar"><Picker label="ช่วงเวลา" value={period} onChange={setPeriod}
      options={[{ value: 'all', label: 'ทั้งหมด' }, { value: '7', label: '7 วันที่ผ่านมา' }, { value: '30', label: '30 วันที่ผ่านมา' }]} /></div>
    <div className="metric-grid">
      <article><CircleCheck size={23} /><strong>{finished}{total != null && <small> / {total}</small>}</strong><span>บทเรียนที่เปิดครบทุกขั้นและดูสรุป</span></article>
      <article><PencilLine size={23} /><strong>{scored.length}</strong><span>ครั้งที่ส่งคำตอบ</span></article>
      <article><ClipboardCheck size={23} /><strong>{graded ? Math.round(100 * correct / graded) + '%' : '—'}</strong><span>ตอบถูกหรือใช้คำตอบที่ยอมรับ {correct} / {graded}</span></article>
      <article><RotateCcw size={23} /><strong>{reviewTimes.filter(at => at >= from).length}</strong><span>ครั้งที่ทบทวน</span></article>
      <article><Layers size={23} /><strong>{cards.filter(card => card.kind === 'vocabulary' && mastery(card) === 'mastered').length}</strong><span>คำศัพท์ที่จำได้ระยะยาวทั้งหมด</span></article>
      <article><CircleCheck size={23} /><strong>{scored.filter(item => item.result === 'incorrect').length}</strong><span>ครั้งที่ตอบผิด</span></article>
    </div>
    <section className="resource-panel"><h2>คำตอบล่าสุด</h2>
      {scored.length ? <ul className="simple-list">{scored.slice(-12).reverse().map((item, index) => <li key={item.at + ':' + index}>
        <a href={item.href}><span><strong>{item.title}</strong><small>{new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium' }).format(item.at)} · {
          ({ correct: 'ถูกต้อง', incorrect: 'ตอบผิด', matches_reference: 'คำตอบที่ยอมรับ', self_review: 'ตรวจด้วยตนเอง' })[item.result]}</small></span><ArrowRight size={17} /></a>
      </li>)}</ul> : <Empty title="ยังไม่มีคำตอบในช่วงเวลานี้"><a className="button" href="#/writing">ไปที่แบบฝึกเขียน</a></Empty>}
    </section>
  </>
}

function SavedPage() {
  const { activity, cards, status } = useLearning()
  const vocabulary = new Map(cards.filter(card => card.kind === 'vocabulary').map(card => [card.href, card]))
  return <><PageHeading title="รายการบันทึก" label="SAVED" description={status === 'guest' ? 'เนื้อหาที่เก็บไว้ในเบราว์เซอร์นี้' : 'เนื้อหาที่เก็บไว้ในบัญชีของคุณ'} />
    {activity.bookmarks.length ? <section className="resource-panel"><ul className="saved-list">{activity.bookmarks.map(item => <li key={item.href}>
      <a href={item.href}><strong>{item.title}</strong><small>{item.detail}{vocabulary.has(item.href) &&
        ' · ' + ({ new: 'คำใหม่', learning: 'กำลังฝึกจำ', mastered: 'จำได้ระยะยาว' })[mastery(vocabulary.get(item.href)!)]}</small></a><SaveButton item={item} />
    </li>)}</ul></section> : <Empty title="ยังไม่มีรายการบันทึก">
      <p>ใช้ปุ่มบันทึกในหน้าบท คำศัพท์ หรือบทอ่าน เพื่อกลับมาเรียนภายหลัง</p><a className="button primary" href="#/vocabulary">ค้นคำศัพท์</a>
    </Empty>}
  </>
}

function SettingsPage() {
  const { prefs, change } = useLearning()
  const row = (title: string, detail: string, control: ReactNode) => <div className="setting-row"><div><h2>{title}</h2><p>{detail}</p></div>{control}</div>
  return <div className="settings-page"><PageHeading title="ตั้งค่า" label="SETTINGS" description="ปรับการอ่านและการฝึกให้เหมาะกับคุณ" />
    <section className="resource-panel settings-panel">
      {row('รูปแบบหน้าจอ', 'เลือกโหมดสว่างหรือโหมดมืด', <Picker label="ธีม" value={prefs.dark ? 'dark' : 'light'} onChange={value => change({ dark: value === 'dark' })}
        options={[{ value: 'light', label: 'สว่าง' }, { value: 'dark', label: 'มืด' }]} />)}
      {row('คำแปลของเนื้อหา', 'Hints เปิดคำแปลตามจุดที่ต้องการ ส่วน Bilingual แสดงภาษาไทยคู่กับต้นฉบับ', <TranslationControl />)}
      {row('ขนาดชุดฝึก', 'จำนวนข้อต่อชุดในแบบฝึกตามทักษะและบัตรคำ', <Picker label="จำนวนต่อชุด" value={String(prefs.sessionSize)}
        options={[5, 10, 15].map(size => ({ value: String(size), label: String(size) + ' รายการ' }))}
        onChange={value => change({ sessionSize: Number(value) as 5 | 10 | 15 })} />)}
      {row('เสียงและไมโครโฟน', 'ใช้ความเร็วนี้เมื่อเปิดเสียง คุณเปลี่ยนระหว่างเล่นได้ ส่วนสิทธิ์ไมโครโฟนจัดการในเบราว์เซอร์', <PlaybackSpeedControl
        label="ความเร็วเริ่มต้น" value={prefs.audioSpeed} onChange={audioSpeed => change({ audioSpeed })} />)}
    </section>
  </div>
}

function AccountPage({ account }: { account: AccountState }) {
  return <div className={'account-page' + (account.session && !account.recovery ? ' account-profile' : '')}>
    <PageHeading title="บัญชี" label="ACCOUNT" />
    <AccountPanel key={account.session?.user.id ?? 'guest'} account={account} />
  </div>
}

function App() {
  const [route, setRoute] = useState(() => parseRoute(location.hash))
  const [drawer, setDrawer] = useState(false)
  const [prefs, setPrefs] = useState(readPreferences)
  const account = useAccount()
  const learning = useLearningStore(account.recovery ? null : account.session, account.ready)
  const catalog = useRequest<import('./api').ChapterCard[]>('/catalog')
  useEffect(() => {
    const handleHash = () => {
      const next = parseRoute(location.hash)
      setRoute(next)
      setDrawer(false)
      if (next.page !== 'study') {
        window.scrollTo(0, 0)
        requestAnimationFrame(() => document.getElementById('main')?.focus({ preventScroll: true }))
      }
    }
    window.addEventListener('hashchange', handleHash)
    return () => {
      window.removeEventListener('hashchange', handleHash)
    }
  }, [])
  useEffect(() => {
    document.documentElement.dataset.theme = prefs.dark ? 'dark' : 'light'
    writeLocal(PREFERENCES, prefs)
  }, [prefs])
  const active = account.recovery ? 'account' : navActive(route)
  const label = navigation.flatMap(group => group.items).find(([id]) => id === active)?.[1]
  let content: ReactNode
  if (account.recovery || route.page === 'account') content = <AccountPage account={account} />
  else if (route.page === 'settings') content = <SettingsPage />
  else if (route.page === 'placement') content = account.ready
    ? <Suspense fallback={<Loading />}><Placement key={(account.session?.user.id ?? 'guest') + (route.id ?? '')}
      route={route} token={account.session?.access_token} /></Suspense>
    : <Loading />
  else if (!learning.ready) content = <Loading />
  else if (route.page === 'home') content = <Home />
  else if (route.page === 'curriculum') content = <Curriculum />
  else if (route.page === 'chapter' || route.page === 'study') content = <Learning route={route} />
  else if (route.page === 'practice') content = <SkillPractice key={location.hash} {...route} />
  else if (route.destination === 'progress') content = <ProgressPage />
  else if (route.destination === 'saved') content = <SavedPage />
  else content = <SkillPage key={route.destination} {...route} />
  return <LearningContext.Provider value={{ ...learning, prefs, change: patch => setPrefs(previous => ({ ...previous, ...patch })) }}>
    <CatalogContext.Provider value={catalog}>
      <div className={'app' + (prefs.collapsed ? ' rail-collapsed' : '')}>
        <a className="skip" href="#main" onClick={event => { event.preventDefault(); document.getElementById('main')?.focus() }}>ข้ามไปยังเนื้อหา</a>
        <aside id="sidebar" className="sidebar"><div className="sidebar-brand"><Brand /></div><Navigation active={active} />
          <div className="sidebar-footer"><span className="status-dot" /><span>{account.session ? 'เรียนด้วยบัญชี' : 'เรียนบนอุปกรณ์นี้'}</span></div>
        </aside>
        <header className="topbar">
          <div className="top-location">
            <button className="icon-button desktop-toggle" aria-label={prefs.collapsed ? 'ขยายเมนู' : 'ย่อเมนู'} title={prefs.collapsed ? 'ขยายเมนู' : 'ย่อเมนู'} aria-expanded={!prefs.collapsed} aria-controls="sidebar"
              onClick={() => setPrefs(prev => ({ ...prev, collapsed: !prev.collapsed }))}>{prefs.collapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}</button>
            <Dialog.Root open={drawer} onOpenChange={setDrawer}><Dialog.Trigger className="icon-button mobile-toggle" aria-label="เมนู"><Menu size={22} /></Dialog.Trigger>
              <Dialog.Portal><Dialog.Overlay className="overlay" /><Dialog.Content className="mobile-drawer">
                <Dialog.Title className="sr-only">เมนูหลัก</Dialog.Title><Dialog.Description className="sr-only">เส้นทางเรียนและการตั้งค่า</Dialog.Description>
                <div className="drawer-header"><Brand /><Dialog.Close className="icon-button" aria-label="ปิดเมนู"><X size={21} /></Dialog.Close></div>
                <Navigation active={active} close={() => setDrawer(false)} />
              </Dialog.Content></Dialog.Portal>
            </Dialog.Root>
            <span className="location-divider" /><span>{label}</span>
            {active === 'curriculum' && route.page === 'study' && <><ChevronRight size={14} /><span>{route.kind === 'checkpoint' ? 'แบบประเมิน' : 'บทเรียน'}</span></>}
          </div>
          <div className="top-actions"><a className="icon-button" href="#/account" aria-current={active === 'account' ? 'page' : undefined}
            aria-label={account.session ? 'บัญชีของฉัน' : 'เข้าสู่ระบบ'} title={account.session ? 'บัญชีของฉัน' : 'เข้าสู่ระบบ'}><UserRound size={20} /></a>
          <button className="icon-button" aria-label={prefs.dark ? 'โหมดสว่าง' : 'โหมดมืด'} title={prefs.dark ? 'โหมดสว่าง' : 'โหมดมืด'} onClick={() => setPrefs(prev => ({ ...prev, dark: !prev.dark }))}>
            {prefs.dark ? <Sun size={20} /> : <Moon size={19} />}
          </button></div>
        </header>
        <main id="main" tabIndex={-1} className={'main' + (route.page === 'study' ? ' main-study' : '')}>
          {learning.storageIssue && <p className="notice" role="alert">เบราว์เซอร์บันทึกข้อมูลการเรียนไม่ได้ ข้อมูลใหม่อาจหายเมื่อปิดหน้านี้</p>}
          {learning.status === 'error' && <p className="notice" role="status">
            {learning.pending > 0 ? 'มีข้อมูลรอซิงค์' : 'ติดต่อบริการซิงค์ไม่ได้'} <button className="ghost" onClick={learning.retry}>ลองอีกครั้ง</button>
          </p>}
          {content}
        </main>
      </div>
    </CatalogContext.Provider>
  </LearningContext.Provider>
}

// Keep one canonical URL for each study destination and preserve existing hash links.
if (location.pathname !== '/' && !location.hash) {
  const hash = '#' + location.pathname.replace(/\/$/, '')
  if (parseRoute(hash).page !== 'home') history.replaceState(history.state, '', '/' + location.search + hash)
}

createRoot(document.getElementById('root')!).render(<App />)
