import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

const localMail = process.env.EC_TEST_MAILPIT
const password = 'Initial-password-42!'
const replacement = 'Updated-password-84!'
const lesson = '#/curriculum/ec-v01-u02/lesson/a1-u02-l01/1'

async function mailLink(request: APIRequestContext, email: string, type: string) {
  let link = ''
  await expect.poll(async () => {
    const list = await (await request.get(localMail + '/api/v1/messages')).json() as {
      messages: { ID: string; To: { Address: string }[] }[]
    }
    for (const summary of list.messages.filter(item => item.To.some(to => to.Address === email))) {
      const message = await (await request.get(localMail + '/api/v1/message/' + summary.ID)).json()
      const links = [...String(message.HTML).matchAll(/href="([^"]+)"/g)]
        .map(match => match[1].replaceAll('&amp;', '&'))
      const found = links.find(link => new URL(link).searchParams.get('type') === type)
      if (found) { link = found; break }
    }
    return link
  }, { timeout: 15000 }).not.toBe('')
  return link
}

async function signIn(page: Page, email: string, value: string) {
  await page.goto('/#/account')
  const back = page.getByRole('button', { name: 'กลับไปเข้าสู่ระบบ' })
  if (await back.isVisible()) await back.click()
  await page.getByLabel('อีเมล', { exact: true }).fill(email)
  await page.getByLabel('รหัสผ่าน', { exact: true }).fill(value)
  await page.getByRole('button', { name: 'เข้าสู่ระบบ', exact: true }).click()
}

test('settings and account navigate independently and expose the email forms', async ({ page }) => {
  const auth = 'https://auth-fixture.example'
  await page.route('**/api/v1/account/config', route => route.fulfill({
    json: { url: auth, key: 'sb_publishable_fixture' },
  }))
  await page.route(auth + '/auth/v1/**', route => route.fulfill({ json: {} }))

  await page.goto('/settings')
  await expect(page).toHaveURL(/#\/settings$/)
  await expect(page.getByRole('group', { name: 'ความเร็วเริ่มต้น' })).toBeVisible()
  await expect(page.getByLabel('อีเมล', { exact: true })).toHaveCount(0)
  await page.getByRole('link', { name: 'เข้าสู่ระบบ', exact: true }).click()
  await expect(page).toHaveURL(/#\/account$/)
  await expect(page.getByRole('group', { name: 'ความเร็วเริ่มต้น' })).toHaveCount(0)
  const passwordField = page.getByLabel('รหัสผ่าน', { exact: true })
  await expect(passwordField).toHaveAttribute('type', 'password')
  await passwordField.fill(password)
  await page.getByRole('button', { name: 'แสดงรหัสผ่าน', exact: true }).press('Space')
  await expect(passwordField).toHaveAttribute('type', 'text')
  await expect(passwordField).toHaveValue(password)
  await page.getByRole('button', { name: 'ซ่อนรหัสผ่าน', exact: true }).click()
  await expect(passwordField).toHaveAttribute('type', 'password')
  await expect(passwordField).toHaveValue(password)
  const email = 'learner@example.com'
  for (const [mode, heading, action, path, callback, notice] of [
    ['สมัครสมาชิก', 'สมัครสมาชิก', 'สมัครสมาชิก', 'signup', 'confirm', 'ตรวจกล่องจดหมายเพื่อยืนยันอีเมลของคุณ'],
    ['ลืมรหัสผ่าน', 'ตั้งรหัสผ่านใหม่', 'ส่งลิงก์ตั้งรหัสผ่าน', 'recover', 'recovery', 'หากอีเมลนี้มีบัญชี ระบบจะส่งลิงก์ตั้งรหัสผ่านให้'],
    ['ขออีเมลยืนยันใหม่', 'ยืนยันอีเมล', 'ส่งอีเมลยืนยันอีกครั้ง', 'resend', 'confirm', 'ตรวจกล่องจดหมายสำหรับลิงก์ยืนยันอีเมล'],
  ]) {
    await page.getByRole('button', { name: mode, exact: true }).click()
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeFocused()
    await page.getByLabel('อีเมล', { exact: true }).fill(email)
    if (path === 'signup') {
      await expect(passwordField).toHaveAttribute('type', 'password')
      await expect(passwordField).toHaveValue('')
      await passwordField.fill(password)
      await page.getByRole('button', { name: 'แสดงรหัสผ่าน', exact: true }).click()
      await expect(passwordField).toHaveAttribute('type', 'text')
    }
    const outgoing = page.waitForRequest(request => request.url().startsWith(auth + '/auth/v1/' + path))
    await page.getByRole('button', { name: action, exact: true }).click()
    const request = await outgoing
    expect(request.postDataJSON()).toMatchObject({ email })
    expect(new URL(request.url()).searchParams.get('redirect_to')).toBe(new URL('/?auth=' + callback, page.url()).href)
    await expect(page.getByRole('status')).toHaveText(notice)
    if (path === 'signup') {
      expect(request.postDataJSON()).toMatchObject({ password })
      await expect(passwordField).toHaveAttribute('type', 'password')
      await expect(passwordField).toHaveValue('')
    }
    await page.getByRole('button', { name: 'กลับไปเข้าสู่ระบบ', exact: true }).click()
  }
  await page.goBack()
  await expect(page).toHaveURL(/#\/settings$/)
})

test('Supabase email auth, guest import, retry, cross-device progress and scheduled review', async ({ page, browser, request, baseURL }) => {
  test.skip(!localMail || !baseURL, 'Requires the isolated Supabase Auth and Mailpit setup')
  test.setTimeout(120_000)
  expect((await request.get('/api/v1/account/events', {
    headers: { Authorization: 'Bearer invalid-auth-token' },
  })).status()).toBe(401)
  const email = 'learner-' + randomUUID() + '@example.com'
  const vocabulary = await (await request.get('/api/v1/chapters/ec-v01-u02/library/vocabulary')).json()
  const sense = vocabulary.items.find((item: { en: string }) => item.en === 'ship')
  const chapter = await (await request.get('/api/v1/chapters/ec-v01-u01')).json()
  const attemptKey = ['ec-v01-u01', chapter.version, 'lesson', 'a1-u01-l01', 1].join(':')
  await page.addInitScript(({ vocabulary, sense, attemptKey, lesson }) => {
    if (sessionStorage.getItem('legacy-seeded')) return
    sessionStorage.setItem('legacy-seeded', '1')
    const now = Date.now() - 1000
    localStorage.setItem('english-connection.activity.v1', JSON.stringify({
      bookmarks: [{ href: '#/vocabulary/ec-v01-u02/' + sense.id, title: 'ship', detail: 'คำศัพท์' }],
      attempts: [{ key: attemptKey, href: '#/curriculum/ec-v01-u01/lesson/a1-u01-l01/1', title: 'Alphabet', result: 'incorrect', at: now }],
      study: { ['ec-v01-u02:' + vocabulary.version + ':lesson:a1-u02-l01']: { seen: [0, 1], done: false, at: now } },
    }))
    localStorage.setItem('english-connection.resume.v1', JSON.stringify({
      chapter: 'ec-v01-u02', kind: 'lesson', id: 'a1-u02-l01', index: Number(lesson.at(-1)),
      version: vocabulary.version, title: 'English Sounds',
    }))
  }, { vocabulary: { version: vocabulary.version }, sense: { id: sense.id }, attemptKey, lesson })

  await page.goto('/#/saved')
  await expect(page.getByText('ship', { exact: true })).toBeVisible()
  await page.goto('/#/account')
  await page.getByRole('button', { name: 'สมัครสมาชิก', exact: true }).click()
  await page.getByLabel('อีเมล', { exact: true }).fill(email)
  await page.getByLabel('รหัสผ่าน', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'สมัครสมาชิก', exact: true }).click()
  await expect(page.getByText('ตรวจกล่องจดหมายเพื่อยืนยันอีเมลของคุณ')).toBeVisible()
  await page.getByRole('button', { name: 'กลับไปเข้าสู่ระบบ' }).click()
  await signIn(page, email, password)
  await expect(page.getByText('กรุณายืนยันอีเมลก่อนเข้าสู่ระบบ')).toBeVisible()
  await page.goto(await mailLink(request, email, 'signup'))
  await expect(page.getByRole('button', { name: 'นำเข้าความคืบหน้า' })).toBeVisible()

  await page.route('**/api/v1/account/events', async route => {
    if (route.request().method() === 'POST') await route.fulfill({ status: 503, json: {} })
    else await route.continue()
  })
  await page.getByRole('button', { name: 'นำเข้าความคืบหน้า' }).click()
  await expect(page.getByText('มีข้อมูลรอซิงค์')).toBeVisible()
  await page.reload()
  await expect(page.getByText('มีข้อมูลรอซิงค์')).toBeVisible()
  await page.unroute('**/api/v1/account/events')
  await page.getByRole('button', { name: 'ลองซิงค์อีกครั้ง', exact: true }).click()
  await expect(page.getByText('ซิงค์แล้ว', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'นำเข้าความคืบหน้า' })).toHaveCount(0)

  const mobile = await browser.newContext({ baseURL, viewport: { width: 360, height: 740 } })
  const recovery = await browser.newContext({ baseURL })
  try {
    const device = await mobile.newPage()
    await signIn(device, email, password)
    await expect(device.getByText('ซิงค์แล้ว', { exact: true })).toBeVisible()
    await device.goto('/')
    const resume = device.getByRole('link', { name: /กลับไปที่ขั้นเดิม/ })
    await expect(resume).toHaveAttribute('href', lesson)
    await resume.click()
    await device.getByRole('link', { name: /ถัดไป/ }).click()
    await expect(device.locator('.step-progress')).toContainText('ขั้นที่ 3')
    await device.goto('/#/progress')
    await expect(device.locator('.metric-grid article').nth(1).locator('strong')).toHaveText('1')
    await device.goto('/#/review')
    await device.getByRole('button', { name: 'คำศัพท์', exact: true }).click()
    await device.getByRole('button', { name: 'เปิดคำตอบ' }).click()
    await device.getByRole('button', { name: 'จำได้', exact: true }).click()
    await expect(device.getByRole('heading', { name: 'จบชุดทบทวน' })).toBeVisible()
    await device.getByRole('button', { name: 'กลับไปที่รายการทบทวน' }).click()
    await device.getByRole('button', { name: 'ข้อที่เคยตอบผิด', exact: true }).click()
    await device.getByRole('radio', { name: 'a', exact: true }).check()
    await device.getByRole('button', { name: 'ตรวจคำตอบ', exact: true }).click()
    await expect(device.locator('.feedback')).toHaveAttribute('data-result', 'correct')
    await device.getByRole('button', { name: 'ถัดไป', exact: true }).click()
    await device.getByRole('button', { name: 'กลับไปที่รายการทบทวน' }).click()
    await expect(device.getByText(/ทบทวนครบแล้ว/)).toBeVisible()
    await device.getByRole('button', { name: 'โหมดมืด' }).click()
    expect(await device.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    await device.goto('/#/account')
    await expect(device.getByText('ซิงค์แล้ว', { exact: true })).toBeVisible()

    await page.goto('/#/saved')
    await expect(page.getByText(/กำลังฝึกจำ/)).toBeVisible({ timeout: 20000 })
    await page.goto('/')
    await expect(page.getByRole('link', { name: /กลับไปที่ขั้นเดิม/ })).toHaveAttribute('href', lesson.replace(/1$/, '2'))
    await page.goto('/#/progress')
    await expect(page.locator('.metric-grid article').nth(1).locator('strong')).toHaveText('2')
    await device.getByRole('button', { name: 'ออกจากระบบ' }).click()
    await device.goto('/#/saved')
    await expect(device.getByText('ยังไม่มีรายการบันทึก')).toBeVisible()
    await device.goto('/#/account')
    await device.getByRole('button', { name: 'ลืมรหัสผ่าน' }).click()
    await device.getByLabel('อีเมล', { exact: true }).fill(email)
    await device.getByRole('button', { name: 'ส่งลิงก์ตั้งรหัสผ่าน' }).click()
    const reset = await recovery.newPage()
    await reset.goto(await mailLink(request, email, 'recovery'))
    await expect(reset.getByText('ตั้งรหัสผ่านใหม่สำหรับ ' + email)).toBeVisible()
    await reset.reload()
    await reset.getByLabel('รหัสผ่านใหม่', { exact: true }).fill(replacement)
    await reset.getByRole('button', { name: 'บันทึกรหัสผ่านใหม่' }).click()
    await expect(reset.getByText('บันทึกรหัสผ่านใหม่แล้ว')).toBeVisible()
    await signIn(device, email, password)
    await expect(device.getByText('อีเมลหรือรหัสผ่านไม่ถูกต้อง')).toBeVisible()
    await signIn(device, email, replacement)
    await expect(device.getByRole('button', { name: 'ออกจากระบบ' })).toBeVisible()
  } finally {
    await recovery.close()
    await mobile.close()
  }
})
