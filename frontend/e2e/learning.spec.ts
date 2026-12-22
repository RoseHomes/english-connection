import { expect, test } from '@playwright/test'

test('chapter and lesson keep learning navigation without editorial or optional media notices', async ({ page }) => {
  const chapter = 'ec-v01-u02'
  const prefix = '/api/v1/chapters/' + chapter
  await page.route('**/api/v1/account/config', route => route.fulfill({ json: null }))
  await page.route('**/api/v1/catalog', route => route.fulfill({ json: [] }))
  await page.route('**' + prefix, route => route.fulfill({ json: {
    id: chapter, volume: 1, level_target: 'A1', title_th: 'เสียงภาษาอังกฤษ', title_en: 'English sounds',
    version: '1'.repeat(64), status: 'editorial_draft', objectives_th: [], checkpoints: [],
    prerequisites: [{ id: 'unpublished-prerequisite', available: false }],
    lessons: [{ id: 'lesson', title_th: 'ตัวอย่างประโยค', objective_th: '', estimated_minutes: 5,
      size: 2, sections: [{ type: 'example_card', start: 0 }] }],
  } }))
  await page.route('**' + prefix + '/lesson/lesson/steps/0?version=*', route => route.fulfill({ json: {
    type: 'example_card', index: 0, total: 2, data: { en: 'This is an example.', th: '', media_state: 'pending' },
  } }))
  await page.goto('/#/curriculum/' + chapter)
  await expect(page.getByText('1 บทเรียน', { exact: true })).toBeVisible()
  await expect(page.getByText(/ฉบับรอตรวจทาน|unpublished-prerequisite/)).toHaveCount(0)
  await expect(page.locator('.chapter-side')).toHaveCount(0)
  await page.getByRole('link', { name: 'เริ่มบทเรียน' }).click()
  await expect(page.getByText('This is an example.')).toBeVisible()
  await expect(page.getByRole('progressbar', { name: 'ขั้นที่ 1 / 2' })).toBeVisible()
  await expect(page.locator('.study-panel .media-state, .study-panel .audio-player')).toHaveCount(0)
  await expect(page.getByRole('link', { name: /ถัดไป/ })).toBeVisible()
})

test('opens and refreshes a direct chapter URL', async ({ page }) => {
  const response = await page.goto('/curriculum/ec-v01-u01')
  expect(response?.ok()).toBeTruthy()
  await expect(page).toHaveURL(/\/#\/curriculum\/ec-v01-u01$/)
  await expect(page.locator('a[href$="/checkpoint/%40aggregate/0"]')).toBeVisible()
  await page.reload()
  await expect(page.locator('a[href$="/checkpoint/%40aggregate/0"]')).toBeVisible()
})

test('real lesson, translation preference, exact resume and fresh-browser isolation', async ({ page, browser }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'หลักสูตร', exact: true }).click()
  await page.getByRole('link', { name: /English Sounds and Pronunciation/ }).click()
  await page.getByRole('link', { name: 'เริ่มบทเรียน', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'คำอธิบาย' })).toBeVisible()
  const next = page.getByRole('link', { name: /ถัดไป/ })
  await next.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'คำศัพท์' })).toBeFocused()
  await expect(page.locator('.study-panel .english').first()).toHaveText('ship')
  await expect(page.locator('.study-panel .translation')).toHaveCount(0)
  const reveal = page.getByRole('button', { name: 'ดูคำแปล' }).first()
  await reveal.click()
  await expect(page.locator('.study-panel .translation').first()).toBeVisible()
  await page.getByRole('radio', { name: 'Bilingual' }).check()
  await expect(page.locator('.study-panel .translation')).toHaveCount(2)
  await page.getByRole('radio', { name: 'English only' }).check()
  await expect(page.locator('.study-panel .translation')).toHaveCount(0)
  await page.getByRole('button', { name: 'โหมดมืด' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('link', { name: 'หน้าแรก', exact: true }).click()
  await page.reload()
  await page.getByRole('link', { name: /กลับไปที่ขั้นเดิม/ }).click()
  await expect(page).toHaveURL(/\/a1-u02-l01\/1$/)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('.study-panel .translation')).toHaveCount(0)
  const unrelated = await browser.newPage()
  try {
    await unrelated.goto(new URL('/', page.url()).href)
    await expect(unrelated.getByRole('heading', { name: 'เริ่มเรียน' })).toBeVisible()
  } finally {
    await unrelated.close()
  }
})

test('mobile checkpoint, server feedback and listening availability', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/#/curriculum/ec-v01-u01/lesson/a1-u01-l01/1')
  const alpha = page.getByRole('radio', { name: 'a', exact: true })
  await expect(alpha).toBeVisible()
  await alpha.check()
  await page.getByRole('button', { name: 'ตรวจคำตอบ', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'ถูกต้อง', exact: true })).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await page.goto('/#/curriculum/ec-v01-u01')
  await page.locator('a[href$="/checkpoint/%40aggregate/0"]').click()
  await expect(page.getByRole('heading', { name: 'แบบทบทวนประจำบท' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'แบบฝึกหัด' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'ส่งคำตอบ', exact: true })).toBeDisabled()
  const listening = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/api/v1/chapters/ec-v01-u02/lesson/a1-u02-l01/steps/23')
  await page.goto('/#/curriculum/ec-v01-u02/lesson/a1-u02-l01/23')
  const { data } = await (await listening).json()
  if (process.env.EC_VERIFY_PUBLISHED_AUDIO === '1') expect(data.status).toBe('ready')
  if (data.status === 'ready') {
    const audio = page.locator('.study-panel audio')
    await expect(audio).toBeVisible()
    await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.duration)).toBeGreaterThan(0)
    await expect(page.getByRole('button', { name: 'ตรวจคำตอบ', exact: true })).toBeDisabled()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  } else {
    await expect(page.getByRole('status')).toHaveText('ไม่มีเสียงสำหรับแบบฝึกหัดนี้')
    await expect(page.getByRole('button', { name: 'ตรวจคำตอบ', exact: true })).toHaveCount(0)
  }
  await expect(page.getByRole('link', { name: /ถัดไป/ })).toBeVisible()
})

test('real dialogue and reading keep their text and questions', async ({ page }) => {
  await page.goto('/#/curriculum/ec-v01-u02/lesson/a1-u02-l12/33')
  await expect(page.getByRole('heading', { name: 'บทสนทนา', exact: true })).toBeVisible()
  expect(await page.locator('.dialogue > li').count()).toBeGreaterThan(1)
  await expect(page.locator('.dialogue .english').first()).toBeVisible()
  await page.goto('/#/curriculum/ec-v01-u02/lesson/a1-u02-l12/38')
  await expect(page.getByRole('heading', { name: 'บทอ่าน', exact: true })).toBeVisible()
  await expect(page.locator('.study-panel .passage').first()).toBeVisible()
  await expect(page.locator('.reading-questions li').first()).toBeVisible()
})

test('complete curriculum reaches the final B2 chapter', async ({ page, request }) => {
  test.skip(process.env.EC_EXPECT_COMPLETE !== '1', 'Requires the complete imported curriculum')
  let after = 0
  const ids: string[] = []
  for (let pageIndex = 0; pageIndex < 10; pageIndex++) {
    const reply = await request.get('/api/v1/chapters?limit=25&after=' + after)
    expect(reply.ok()).toBeTruthy()
    const data = await reply.json()
    ids.push(...data.items.map((item: { id: string }) => item.id))
    if (data.next_after == null) break
    after = data.next_after
  }
  expect(ids).toHaveLength(132)
  expect(new Set(ids).size).toBe(132)
  expect(ids.at(-1)).toBe('ec-v06-u22')
  await page.goto('/#/curriculum/ec-v06-u22')
  const lesson = page.locator('a[href*="/lesson/"]').first()
  await expect(lesson).toBeVisible()
  await lesson.click()
  await expect(page.getByRole('heading', { name: '\u0e04\u0e33\u0e2d\u0e18\u0e34\u0e1a\u0e32\u0e22' })).toBeVisible()
})
