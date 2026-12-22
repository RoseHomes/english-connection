import { randomUUID } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'

const base = '/api/v1/placement'
const capture = process.env.EC_CAPTURE_PLACEMENT === '1'
const mail = process.env.EC_TEST_MAILPIT
const password = 'Placement-test-password-42!'
type Question = { prompt: string; choices: string[]; audio_url?: string }
type Attempt = { id: string; position: number; question?: Question; result?: { level: string; correct: number } }

async function screenshots(page: Page, screen: string) {
  if (!capture) return
  const output = resolve(import.meta.dirname, '../../local/placement-screenshots')
  await mkdir(output, { recursive: true })
  await page.evaluate(() => document.fonts.ready)
  for (const [name, width, height] of [['desktop', 1440, 960], ['tablet', 810, 1080], ['mobile', 390, 844]] as const) {
    await page.setViewportSize({ width, height })
    for (const theme of ['light', 'dark']) {
      const current = await page.locator('html').getAttribute('data-theme')
      if (current !== theme) await page.getByRole('button', { name: theme === 'dark' ? 'โหมดมืด' : 'โหมดสว่าง' }).click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({ path: resolve(output, `${screen}-${name}-${theme}.png`), fullPage: true, animations: 'disabled' })
    }
  }
  await page.setViewportSize({ width: 1440, height: 960 })
}

test('placement guest can pause, resume, listen, finish, override and retake', async ({ page, browser }) => {
  test.setTimeout(120_000)
  await page.goto('/placement')
  await expect(page.getByRole('heading', { name: 'วัดระดับภาษาอังกฤษ' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'ประวัติการวัดระดับ' })).toBeVisible()
  await screenshots(page, 'intro')
  await page.getByRole('button', { name: 'เริ่มแบบทดสอบ' }).click()
  await expect(page).toHaveURL(/#\/placement\/test\//)
  const firstURL = page.url()
  const attemptURL = base + '/attempts/' + firstURL.split('/').at(-1)
  const firstPrompt = await page.locator('legend').textContent()
  const bankFile = await readFile(resolve(import.meta.dirname, '../../backend/data/placement-v1.txt'), 'utf8')
  const bank = bankFile.split(/\r?\n/).filter(line => /^\d/.test(line)).map(line => line.split('|').map(value => value.trim()))
  await expect(page.getByRole('heading', { name: 'วัดระดับภาษาอังกฤษ' })).toBeFocused()
  await screenshots(page, 'question')
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '0')
  const incorrect = bank.find(row => row[2] === firstPrompt)![4]
  const radio = page.getByRole('radio', { name: incorrect, exact: true })
  await radio.focus()
  await page.keyboard.press('Space')
  await expect(radio).toBeChecked()
  await page.getByRole('button', { name: 'ข้อต่อไป' }).click()
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '1')
  const second = (await (await page.request.get(attemptURL)).json()) as Attempt
  await page.getByRole('link', { name: 'พักไว้ก่อน' }).click()
  await page.getByRole('link', { name: 'ทำแบบทดสอบต่อ' }).click()
  await page.reload()
  await expect(page.locator('legend')).toHaveText(second.question!.prompt)
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '1')
  expect(await page.locator('.placement-option span').allTextContents()).toEqual(second.question!.choices)

  const visitor = await browser.newContext()
  try {
    expect((await visitor.request.get(new URL(attemptURL, page.url()).href)).status()).toBe(404)
  } finally {
    await visitor.close()
  }
  let attempt = second
  while (attempt.question) {
    const { prompt, choices, audio_url: audioUrl } = attempt.question
    if (attempt.position === 3 && audioUrl) {
      await page.reload()
      const audio = page.getByLabel('เสียงสำหรับคำถาม')
      await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.duration)).toBeGreaterThan(0)
      await audio.evaluate((element: HTMLAudioElement) => element.play())
      await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeGreaterThan(0)
      await audio.evaluate((element: HTMLAudioElement) => element.pause())
      await screenshots(page, 'listening')
    }
    if (attempt.position === 2 && capture) {
      await page.reload()
      await expect(page.locator('.placement-passage')).toBeVisible()
      await screenshots(page, 'reading')
    }
    const entry = bank.find(row => row[2] === prompt && choices.every(option => row.slice(3).includes(option)))
    expect(entry).toBeTruthy()
    const submitted = await page.request.post(attemptURL + '/answer', {
      data: { position: attempt.position, choice: choices.indexOf(entry![3]) },
    })
    expect(submitted.ok()).toBeTruthy()
    attempt = await submitted.json() as Attempt
  }
  expect(attempt.result?.level).toBe('B2')
  expect(attempt.result?.correct).toBe(39)
  await page.reload()
  await expect(page).toHaveURL(/#\/placement\/results\//)
  await expect(page.getByRole('heading', { name: 'ผลวัดระดับภาษาอังกฤษ' })).toBeVisible()
  await expect(page.getByText('39/40')).toBeVisible()
  await screenshots(page, 'results')
  await page.getByRole('button', { name: 'เลือกจุดเริ่มเอง' }).click()
  await page.getByRole('button', { name: /Past Perfect/ }).click()
  await expect(page.getByRole('heading', { name: 'จุดเริ่มที่คุณเลือก' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'เปิดบทเรียน' })).toHaveAttribute('href', '#/curriculum/ec-v04-u01')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'จุดเริ่มที่คุณเลือก' })).toBeVisible()
  await page.getByRole('link', { name: 'แบบทดสอบและประวัติ' }).click()
  await expect(page.getByRole('link', { name: /ระดับ B2/ })).toBeVisible()
  await page.getByRole('button', { name: 'ทำแบบทดสอบอีกครั้ง' }).click()
  await expect(page.locator('legend')).not.toHaveText(firstPrompt!)
  await page.getByRole('button', { name: 'ข้ามข้อนี้' }).click()
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '1')
  const retakeURL = base + '/attempts/' + page.url().split('/').at(-1)
  for (let position = 1; position < 40; position++) {
    expect((await page.request.post(retakeURL + '/answer', { data: { position, choice: null } })).ok()).toBeTruthy()
  }
  await page.reload()
  await expect(page.getByText(/B2 → ข้อมูลไม่เพียงพอ/)).toBeVisible()
  await expect(page.getByRole('link', { name: /ระดับ B2/ })).toHaveAttribute('href', firstURL.replace(/.*#/, '#').replace('/test/', '/results/'))
})

async function signIn(page: Page, email: string) {
  await page.goto('/#/account')
  await page.getByLabel('อีเมล', { exact: true }).fill(email)
  await page.getByLabel('รหัสผ่าน', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'เข้าสู่ระบบ', exact: true }).click()
  await expect(page.getByText(email, { exact: true })).toBeVisible()
}

test('verified account imports guest attempts and resumes across browsers', async ({ page, browser, request, baseURL }) => {
  test.skip(!mail || !baseURL, 'Requires isolated Supabase Auth and Mailpit')
  test.setTimeout(90_000)
  const email = `placement-${randomUUID()}@example.com`
  await page.goto('/#/placement')
  await page.getByRole('button', { name: 'เริ่มแบบทดสอบ' }).click()
  await page.getByRole('button', { name: 'ข้ามข้อนี้' }).click()
  const resume = page.url()
  await expect(page.getByText('ข้อ 2 จาก 40', { exact: false })).toBeVisible()
  const question = await page.locator('legend').textContent()
  await page.goto('/#/account')
  await page.getByRole('button', { name: 'สมัครสมาชิก', exact: true }).click()
  await page.getByLabel('อีเมล', { exact: true }).fill(email)
  await page.getByLabel('รหัสผ่าน', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'สมัครสมาชิก', exact: true }).click()
  await expect(page.getByText('ตรวจกล่องจดหมายเพื่อยืนยันอีเมลของคุณ')).toBeVisible()

  let confirmation = ''
  await expect.poll(async () => {
    const messages = (await (await request.get(mail + '/api/v1/messages')).json()).messages as {
      ID: string; To: { Address: string }[]
    }[]
    const message = messages.find(item => item.To.some(to => to.Address === email))
    if (message) {
      const body = await (await request.get(mail + '/api/v1/message/' + message.ID)).json()
      confirmation = String(body.HTML).match(/href="([^"]+)"/)?.[1].replaceAll('&amp;', '&') ?? ''
    }
    return confirmation
  }, { timeout: 15_000 }).not.toBe('')
  await page.goto(confirmation)
  await expect(page.getByText(email, { exact: true })).toBeVisible()
  await page.goto('/#/placement')
  await page.getByRole('button', { name: 'นำเข้าแบบทดสอบ' }).click()
  await expect(page.getByRole('link', { name: 'ทำแบบทดสอบต่อ' })).toBeVisible()
  const otherContext = await browser.newContext({ baseURL })
  try {
    const device = await otherContext.newPage()
    await signIn(device, email)
    await device.goto('/#/placement')
    await device.getByRole('link', { name: 'ทำแบบทดสอบต่อ' }).click()
    await expect(device).toHaveURL(resume)
    await expect(device.locator('legend')).toHaveText(question!)
    await device.getByRole('button', { name: 'ข้ามข้อนี้' }).click()
    await expect(device.getByRole('progressbar')).toHaveAttribute('value', '2')
    await page.goto(resume)
    await expect(page.getByRole('progressbar')).toHaveAttribute('value', '2')
  } finally {
    await otherContext.close()
  }
})
