import { useId, useState, type ReactNode } from 'react'
import * as Select from '@radix-ui/react-select'
import * as Dialog from '@radix-ui/react-dialog'
import { useRef } from 'react'
import { Bookmark as BookmarkIcon, Check, ChevronDown, ChevronUp, Languages, Search } from 'lucide-react'
import { changeActivity, useLearning, type Bookmark, type TranslationMode } from './learner'

export function PageHeading({ label, title, description, action }: { label?: string; title: string; description?: string; action?: ReactNode }) {
  return <div className="page-heading">
    <div>{label && <p className="eyebrow">{label}</p>}<h1>{title}</h1>{description && <p className="page-description">{description}</p>}</div>
    {action}
  </div>
}

export function SearchField({ value, onChange, label = 'ค้นหา', placeholder }: {
  value: string; onChange: (value: string) => void; label?: string; placeholder?: string
}) {
  return <label className="search-field"><Search aria-hidden="true" size={18} />
    <span className="sr-only">{label}</span>
    <input type="search" value={value} onChange={event => onChange(event.target.value)} placeholder={placeholder ?? label} />
  </label>
}

export type SelectOption = { value: string; label: string }
type SelectGroup = { label: string; options: SelectOption[] }

function SearchPicker({ label, value, onChange, groups }: {
  label: string; value: string; onChange: (value: string) => void; groups: SelectGroup[]
}) {
  const [query, setQuery] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const selected = groups.flatMap(group => group.options).find(option => option.value === value)
  const visible = groups.map(group => ({ ...group, options: group.options.filter(option => matches(option.label, query)) }))
    .filter(group => group.options.length > 0)
  return <div className="picker">
    <span className="field-label" id={id}>{label}</span>
    <Dialog.Root onOpenChange={open => { if (!open) setQuery('') }}>
      <Dialog.Trigger className="select-trigger" aria-labelledby={id} aria-describedby={id + '-value'}><span id={id + '-value'}>{selected?.label ?? label}</span><ChevronDown size={16} /></Dialog.Trigger>
      <Dialog.Portal><Dialog.Overlay className="overlay" /><Dialog.Content className="dialog-content selector-dialog"
        onKeyDown={event => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          const options = [...(list.current?.querySelectorAll('button') ?? [])]
          const current = options.indexOf(document.activeElement as HTMLButtonElement)
          const next = options[current + (event.key === 'ArrowDown' ? 1 : -1)]
          if (next) { event.preventDefault(); next.focus() }
        }}>
        <Dialog.Title>{label}</Dialog.Title>
        <Dialog.Description className="sr-only">ค้นหรือเลือกจากรายการที่จัดกลุ่ม</Dialog.Description>
        <SearchField label={'ค้นหา' + label} value={query} onChange={setQuery} />
        <div ref={list} className="chapter-options">
          {!visible.length && <div className="select-empty" role="status">ไม่พบผลการค้นหา</div>}
          {visible.map(group => <section key={group.label}>
            {group.label && <h3 className="select-label">{group.label}</h3>}
            {group.options.map(option => <Dialog.Close asChild key={option.value}>
              <button className="select-option chapter-option" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
                <span>{option.label}</span>{option.value === value && <Check size={16} aria-hidden="true" />}
              </button>
            </Dialog.Close>)}
          </section>)}
        </div>
        <Dialog.Close className="button ghost">ปิด</Dialog.Close>
      </Dialog.Content></Dialog.Portal>
    </Dialog.Root>
  </div>
}

export function Picker({ label, value, onChange, options, groups, searchable = false }: {
  label: string; value: string; onChange: (value: string) => void; options?: SelectOption[];
  groups?: SelectGroup[]; searchable?: boolean
}) {
  const all = groups ?? [{ label: '', options: options ?? [] }]
  const selected = all.flatMap(group => group.options).find(option => option.value === value)
  const id = useId()
  if (searchable) return <SearchPicker label={label} value={value} onChange={onChange} groups={all} />
  return <div className="picker">
    <span className="field-label" id={id}>{label}</span>
    <Select.Root value={value} onValueChange={onChange}>
      <Select.Trigger aria-labelledby={id} className="select-trigger"><Select.Value>{selected?.label ?? label}</Select.Value><ChevronDown size={16} /></Select.Trigger>
      <Select.Portal><Select.Content position="popper" sideOffset={7} className="select-content">
        <Select.ScrollUpButton className="select-scroll"><ChevronUp size={16} /></Select.ScrollUpButton>
        <Select.Viewport>
          {!all.some(group => group.options.length) && <div className="select-empty" role="status">ไม่พบผลการค้นหา</div>}
          {all.map(group => <Select.Group key={group.label}>
            {group.label && <Select.Label className="select-label">{group.label}</Select.Label>}
            {group.options.map(option => <Select.Item key={option.value} value={option.value} className="select-option">
              <Select.ItemText>{option.label}</Select.ItemText><Select.ItemIndicator><Check size={16} /></Select.ItemIndicator>
            </Select.Item>)}
          </Select.Group>)}
        </Select.Viewport>
        <Select.ScrollDownButton className="select-scroll"><ChevronDown size={16} /></Select.ScrollDownButton>
      </Select.Content></Select.Portal>
    </Select.Root>
  </div>
}

const modes: { id: TranslationMode; text: string }[] = [
  { id: 'english', text: 'English only' }, { id: 'hints', text: 'Hints' }, { id: 'bilingual', text: 'Bilingual' },
]
export function TranslationControl() {
  const { prefs, change } = useLearning()
  const name = useId()
  return <fieldset className="segmented translation-control">
    <legend className="sr-only">โหมดแปลภาษา</legend>
    {modes.map(mode => <label key={mode.id}><input type="radio" name={name} checked={prefs.translation === mode.id}
      onChange={() => change({ translation: mode.id })} /><span lang="en">{mode.text}</span></label>)}
  </fieldset>
}

export function Translation({ text, allowed = true }: { text?: string; allowed?: boolean }) {
  const { prefs } = useLearning()
  const [revealed, setRevealed] = useState(false)
  const id = useId()
  if (!text || !allowed || prefs.translation === 'english') return null
  if (prefs.translation === 'bilingual') return <p className="translation" lang="th">{text}</p>
  return <div className="translation-reveal">
    <button className="ghost reveal-button" aria-expanded={revealed} aria-controls={id} onClick={() => setRevealed(open => !open)}>
      <Languages size={17} aria-hidden="true" />{revealed ? 'ซ่อนคำแปล' : 'ดูคำแปล'}
    </button>
    <div className="translation-fold" data-open={revealed} inert={!revealed} id={id} aria-hidden={!revealed}>
      <div>{revealed && <p className="translation" lang="th">{text}</p>}</div>
    </div>
  </div>
}

export function SaveButton({ item }: { item: Bookmark }) {
  const { activity } = useLearning()
  const saved = activity.bookmarks.some(bookmark => bookmark.href === item.href)
  return <button className="icon-button" aria-label={saved ? 'นำออกจากรายการบันทึก' : 'บันทึกไว้เรียน'} title={saved ? 'นำออกจากรายการบันทึก' : 'บันทึกไว้เรียน'}
    aria-pressed={saved} onClick={() => changeActivity(current => ({ ...current,
      bookmarks: current.bookmarks.some(bookmark => bookmark.href === item.href)
        ? current.bookmarks.filter(bookmark => bookmark.href !== item.href) : [...current.bookmarks, item],
    }))}><BookmarkIcon size={19} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" /></button>
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <section className="empty-state"><h2>{title}</h2>{children}</section>
}

export function matches(text: string, query: string) {
  const normalized = text.toLocaleLowerCase()
  return query.toLocaleLowerCase().trim().split(/\s+/).every(word => normalized.includes(word))
}
