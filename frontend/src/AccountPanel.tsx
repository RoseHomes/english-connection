import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Cloud, Eye, EyeOff } from 'lucide-react'
import { authRedirect, type AccountState } from './account'
import { useLearning } from './learner'
import { placementLink } from './routes'

type Mode = 'login' | 'register' | 'forgot' | 'resend'
const authCopy: Record<Mode, { heading: string; description: string; action: string }> = {
  login: { heading: 'เข้าสู่ระบบ', description: 'เข้าสู่ระบบเพื่อเรียนต่อและทบทวนบนอุปกรณ์อื่น', action: 'เข้าสู่ระบบ' },
  register: { heading: 'สมัครสมาชิก', description: 'ใช้อีเมลที่คุณเข้าถึงได้เพื่อยืนยันบัญชี', action: 'สมัครสมาชิก' },
  forgot: { heading: 'ตั้งรหัสผ่านใหม่', description: 'กรอกอีเมลของบัญชีเพื่อขอลิงก์ตั้งรหัสผ่านใหม่', action: 'ส่งลิงก์ตั้งรหัสผ่าน' },
  resend: { heading: 'ยืนยันอีเมล', description: 'กรอกอีเมลที่ใช้สมัครเพื่อรับลิงก์ยืนยันใหม่', action: 'ส่งอีเมลยืนยันอีกครั้ง' },
}

function authError(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : ''
  switch (code) {
    case 'email_not_confirmed': return 'กรุณายืนยันอีเมลก่อนเข้าสู่ระบบ'
    case 'invalid_credentials': return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง'
    case 'weak_password': return 'รหัสผ่านยังไม่ตรงตามข้อกำหนด กรุณาเลือกรหัสผ่านที่รัดกุมขึ้น'
    case 'same_password': return 'กรุณาเลือกรหัสผ่านใหม่'
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit': return 'ส่งคำขอบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่'
    default: return 'ดำเนินการไม่สำเร็จ กรุณาตรวจข้อมูลแล้วลองอีกครั้ง'
  }
}

function PasswordField({ label, name, autoComplete, minLength }: {
  label: string
  name: string
  autoComplete: 'current-password' | 'new-password'
  minLength?: number
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [visible, setVisible] = useState(false)
  const action = `${visible ? 'ซ่อน' : 'แสดง'}${label}`

  useEffect(() => {
    const form = input.current?.form
    const hidePassword = () => setVisible(false)
    form?.addEventListener('reset', hidePassword)
    return () => form?.removeEventListener('reset', hidePassword)
  }, [])

  return <div className="password-field">
    <label htmlFor={id}>{label}</label>
    <div className="password-control">
      <input ref={input} id={id} name={name} type={visible ? 'text' : 'password'}
        autoComplete={autoComplete} autoCapitalize="none" spellCheck={false} minLength={minLength} maxLength={128} required />
      <button type="button" className="icon-button" aria-label={action} aria-controls={id} title={action}
        onClick={() => setVisible(previous => !previous)}>
        {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>
    </div>
  </div>
}

export function AccountPanel({ account }: { account: AccountState }) {
  const learning = useLearning()
  const [mode, setMode] = useState<Mode>('login')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; error?: boolean }>()
  const heading = useRef<HTMLHeadingElement>(null)
  const { client, session, recovery } = account
  const syncLabels = {
    guest: 'เรียนในเบราว์เซอร์นี้', ready: 'ซิงค์แล้ว', syncing: 'กำลังซิงค์…', error: 'ซิงค์ไม่สำเร็จ ข้อมูลที่บันทึกไว้จะรอส่งอีกครั้ง',
  }
  async function run(action: () => Promise<string>) {
    setMessage(undefined)
    setBusy(true)
    try { setMessage({ text: await action() }) }
    catch (error) { setMessage({ text: authError(error), error: true }) }
    finally { setBusy(false) }
  }
  function submit(event: FormEvent<HTMLFormElement>, action: (fields: FormData) => Promise<string>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    void run(async () => {
      const text = await action(fields)
      form.reset()
      return text
    })
  }
  function changeMode(next: Mode) {
    setMode(next)
    setMessage(undefined)
    requestAnimationFrame(() => heading.current?.focus())
  }
  const wrap = (title: string, content: ReactNode, description?: string) => <section className="resource-panel account-panel">
    <header className="account-heading"><h2 ref={heading} tabIndex={-1}>{title}</h2>
      {description && <p className="muted">{description}</p>}</header>
    {account.notice && !message && <p className="notice" role="status">{account.notice}</p>}
    {message?.text && <p className="notice" role={message.error ? 'alert' : 'status'}>{message.text}</p>}
    {content}
  </section>
  if (!account.ready) return wrap('บัญชีของฉัน', <p role="status">กำลังโหลดบัญชี…</p>)
  if (!client) return wrap('บัญชีของฉัน', <><p>{account.unavailable ? 'ติดต่อบริการบัญชีไม่ได้ในขณะนี้' : 'ยังเปิดใช้บัญชีไม่ได้ คุณเรียนต่อในเบราว์เซอร์นี้ได้'}</p>
    {account.unavailable && <button onClick={account.retry}>ลองอีกครั้ง</button>}</>)

  if (!session) {
    const copy = authCopy[mode]
    return wrap(copy.heading, <>
      <form key={mode} className="account-form auth-form" onSubmit={event => submit(event, async fields => {
        const email = String(fields.get('email')).trim()
        const password = String(fields.get('password') ?? '')
        if (mode === 'login') {
          const { error } = await client.auth.signInWithPassword({ email, password })
          if (error) throw error
          return 'เข้าสู่ระบบแล้ว'
        }
        if (mode === 'register') {
          const { error } = await client.auth.signUp({ email, password, options: { emailRedirectTo: authRedirect('confirm') } })
          if (error) throw error
          return 'ตรวจกล่องจดหมายเพื่อยืนยันอีเมลของคุณ'
        }
        if (mode === 'resend') {
          const { error } = await client.auth.resend({ type: 'signup', email, options: { emailRedirectTo: authRedirect('confirm') } })
          if (error) throw error
          return 'ตรวจกล่องจดหมายสำหรับลิงก์ยืนยันอีเมล'
        }
        const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: authRedirect('recovery') })
        if (error) throw error
        return 'หากอีเมลนี้มีบัญชี ระบบจะส่งลิงก์ตั้งรหัสผ่านให้'
      })}>
        <label>อีเมล<input name="email" type="email" autoComplete="email" maxLength={320} required /></label>
        {(mode === 'login' || mode === 'register') && <PasswordField label="รหัสผ่าน" name="password"
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={mode === 'register' ? 8 : undefined} />}
        <button className="primary" disabled={busy}>{copy.action}</button>
      </form>
      <div className="inline-actions auth-actions">
        {mode !== 'login' ? <button className="ghost" disabled={busy} onClick={() => changeMode('login')}>กลับไปเข้าสู่ระบบ</button> : <>
          <button disabled={busy} onClick={() => changeMode('register')}>สมัครสมาชิก</button>
          <button className="ghost" disabled={busy} onClick={() => changeMode('forgot')}>ลืมรหัสผ่าน</button>
          <button className="ghost" disabled={busy} onClick={() => changeMode('resend')}>ขออีเมลยืนยันใหม่</button>
        </>}
      </div>
    </>, copy.description)
  }

  const passwordForm = <form className={'account-form' + (recovery ? ' auth-form' : '')} onSubmit={event => submit(event, async fields => {
    const password = String(fields.get('password'))
    const current = fields.get('current')
    const { error } = await client.auth.updateUser({ password, ...(current ? { current_password: String(current) } : {}) })
    if (error) throw error
    if (recovery) account.finishRecovery()
    return 'บันทึกรหัสผ่านใหม่แล้ว'
  })}>
    {!recovery && <PasswordField label="รหัสผ่านปัจจุบัน" name="current" autoComplete="current-password" />}
    <PasswordField label="รหัสผ่านใหม่" name="password" autoComplete="new-password" minLength={8} />
    <button className="primary" disabled={busy}>บันทึกรหัสผ่านใหม่</button>
  </form>
  const signOut = () => void run(async () => {
    const { error } = await client.auth.signOut({ scope: 'local' })
    if (error) throw error
    changeMode('login')
    return 'ออกจากระบบแล้ว'
  })
  if (recovery) return wrap('ตั้งรหัสผ่านใหม่', <>{passwordForm}
    <div className="inline-actions auth-actions"><button className="ghost" disabled={busy} onClick={signOut}>ออกจากระบบ</button></div></>,
  'ตั้งรหัสผ่านใหม่สำหรับ ' + session.user.email)

  return wrap('บัญชีของฉัน', <>
    <div className="account-identity">
      <div><strong>{session.user.email}</strong><p className="muted" role="status"><Cloud size={16} /> {syncLabels[learning.status]}</p></div>
      <button disabled={busy} onClick={signOut}>ออกจากระบบ</button>
    </div>
    {learning.status === 'error' && <button onClick={learning.retry}>ลองซิงค์อีกครั้ง</button>}
    {learning.guestCount > 0 && <div className="notice guest-import">
      <div><strong>พบข้อมูลการเรียนของผู้เยี่ยมชมในเบราว์เซอร์นี้</strong><p>เลือกนำเข้าเมื่อข้อมูลนี้เป็นของคุณ</p></div>
      <button className="primary" disabled={busy} onClick={() => void run(async () => {
        await learning.importGuest()
        return 'เพิ่มข้อมูลจากเบราว์เซอร์ในบัญชีแล้ว'
      })}>นำเข้าความคืบหน้า</button>
    </div>}
    <a href={placementLink()}>แบบทดสอบและประวัติการวัดระดับ</a>
    <details className="account-detail"><summary>เปลี่ยนอีเมล</summary>
      <form className="account-form" onSubmit={event => submit(event, async fields => {
        const { error } = await client.auth.updateUser({ email: String(fields.get('email')).trim() },
          { emailRedirectTo: authRedirect('confirm') })
        if (error) throw error
        return 'ตรวจกล่องจดหมายเพื่อยืนยันการเปลี่ยนอีเมล'
      })}>
        <label>อีเมลใหม่<input name="email" type="email" autoComplete="email" maxLength={320} required /></label>
        <button disabled={busy}>ขอเปลี่ยนอีเมล</button>
      </form>
    </details>
    <details className="account-detail"><summary>เปลี่ยนรหัสผ่าน</summary>{passwordForm}</details>
  </>)
}
