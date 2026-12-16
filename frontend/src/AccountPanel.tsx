import { useState, type FormEvent, type ReactNode } from 'react'
import { Cloud, UserRound } from 'lucide-react'
import { authRedirect, type AccountState } from './account'
import { useLearning } from './learner'

type Mode = 'login' | 'register' | 'forgot' | 'resend'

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

export function AccountPanel({ account }: { account: AccountState }) {
  const learning = useLearning()
  const [mode, setMode] = useState<Mode>('login')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; error?: boolean }>()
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
  function changeMode(next: Mode) { setMode(next); setMessage(undefined) }
  const wrap = (content: ReactNode) => <section className="resource-panel account-panel">
    <div className="resource-header"><h2><UserRound size={21} /> บัญชีของฉัน</h2></div>
    {account.notice && !message && <p className="notice" role="status">{account.notice}</p>}
    {message?.text && <p className="notice" role={message.error ? 'alert' : 'status'}>{message.text}</p>}
    {content}
  </section>
  if (!account.ready) return wrap(<p role="status">กำลังโหลดบัญชี…</p>)
  if (!client) return wrap(<><p>{account.unavailable ? 'ติดต่อบริการบัญชีไม่ได้ในขณะนี้' : 'ยังเปิดใช้บัญชีไม่ได้ คุณเรียนต่อในเบราว์เซอร์นี้ได้'}</p>
    {account.unavailable && <button onClick={account.retry}>ลองอีกครั้ง</button>}</>)

  if (!session) {
    const title = { login: 'เข้าสู่ระบบ', register: 'สมัครสมาชิก', forgot: 'ส่งลิงก์ตั้งรหัสผ่าน', resend: 'ส่งอีเมลยืนยันอีกครั้ง' }[mode]
    return wrap(<>
      <p className="muted">เข้าสู่ระบบเพื่อเรียนต่อจากขั้นเดิมและทบทวนบนอุปกรณ์อื่น</p>
      <form key={mode} className="account-form" onSubmit={event => submit(event, async fields => {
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
        {(mode === 'login' || mode === 'register') && <label>รหัสผ่าน<input name="password" type="password" maxLength={128}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={mode === 'register' ? 8 : undefined} required /></label>}
        <button className="primary" disabled={busy}>{title}</button>
      </form>
      <div className="inline-actions">
        {mode !== 'login' ? <button className="ghost" disabled={busy} onClick={() => changeMode('login')}>กลับไปเข้าสู่ระบบ</button> : <>
          <button className="ghost" disabled={busy} onClick={() => changeMode('register')}>สมัครสมาชิก</button>
          <button className="ghost" disabled={busy} onClick={() => changeMode('forgot')}>ลืมรหัสผ่าน</button>
          <button className="ghost" disabled={busy} onClick={() => changeMode('resend')}>ขออีเมลยืนยันใหม่</button>
        </>}
      </div>
    </>)
  }

  const passwordForm = <form className="account-form" onSubmit={event => submit(event, async fields => {
    const password = String(fields.get('password'))
    const current = fields.get('current')
    const { error } = await client.auth.updateUser({ password, ...(current ? { current_password: String(current) } : {}) })
    if (error) throw error
    if (recovery) account.finishRecovery()
    return 'บันทึกรหัสผ่านใหม่แล้ว'
  })}>
    {!recovery && <label>รหัสผ่านปัจจุบัน<input name="current" type="password" autoComplete="current-password" maxLength={128} required /></label>}
    <label>รหัสผ่านใหม่<input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required /></label>
    <button className="primary" disabled={busy}>บันทึกรหัสผ่านใหม่</button>
  </form>
  const signOut = () => void run(async () => {
    const { error } = await client.auth.signOut({ scope: 'local' })
    if (error) throw error
    changeMode('login')
    return 'ออกจากระบบแล้ว'
  })
  if (recovery) return wrap(<><p>ตั้งรหัสผ่านใหม่สำหรับ {session.user.email}</p>{passwordForm}
    <div><button className="ghost" disabled={busy} onClick={signOut}>ออกจากระบบ</button></div></>)

  return wrap(<>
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
