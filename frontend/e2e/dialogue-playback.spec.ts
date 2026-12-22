import { expect, test, type Page } from '@playwright/test'

const chapter = 'ec-v01-u02'
const library = '/#/dialogues/' + chapter
const ended = (audio: HTMLAudioElement) => audio.ended

async function openDialogue(page: Page, speakers: string[], exercise?: string) {
  // A short in-memory PCM fixture exercises Chrome's real media events.
  const bytes = Buffer.alloc(44 + 8000, 128)
  bytes.write('RIFF', 0)
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(8000, 24)
  bytes.writeUInt32LE(8000, 28)
  bytes.writeUInt16LE(1, 32)
  bytes.writeUInt16LE(8, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(bytes.length - 44, 40)

  await page.addInitScript(() => {
    for (const type of ['playing', 'ended']) {
      document.addEventListener(type, event => {
        const audio = event.target
        if (!(audio instanceof HTMLAudioElement)) return
        const root = document.documentElement
        const events = JSON.parse(root.dataset.dialogueEvents || '[]')
        events.push({ type, label: audio.getAttribute('aria-label'), time: performance.now(), rate: audio.playbackRate })
        root.dataset.dialogueEvents = JSON.stringify(events)
      }, true)
    }
  })
  await page.route('**/api/v1/catalog', route => route.fulfill({ json: [{
    id: chapter, sequence: 2, level_target: 'A1', volume: 1, title_th: 'บททดสอบ', title_en: 'Test chapter', status: 'ready',
  }] }))
  await page.route('**/api/v1/chapters/' + chapter + '/library/dialogues', route => route.fulfill({ json: {
    version: '1'.repeat(64), items: [{ id: 'fixture', title_th: 'บทสนทนาทดสอบ', response_exercise_id: exercise,
      turns: speakers.map((speaker, index) => ({
      speaker, en: ('Sentence ' + (index + 1) + '. ').repeat(14), th: '', media_state: 'ready',
      audio_url: '/dialogue-test-' + (index < 2 ? 0 : index) + '.wav',
    })) }],
  } }))
  await page.route('**/dialogue-test-*.wav', route => route.fulfill({ contentType: 'audio/wav', body: bytes }))
  await page.goto(library)
  await expect(page.locator('.dialogue li')).toHaveCount(speakers.length)
}

test('dialogue interaction opens only its linked response exercise', async ({ page }) => {
  const version = '1'.repeat(64)
  const exercise = 'linked-response'
  const prefix = '/api/v1/chapters/' + chapter
  await page.route('**' + prefix, route => route.fulfill({ json: { version } }))
  await page.route('**' + prefix + '/activities/' + exercise + '?version=' + version, route => route.fulfill({
    json: { id: exercise, type: 'dialogue_response', prompt: 'How should we respond?', status: 'ready' },
  }))
  await openDialogue(page, ['A', 'B'], exercise)
  const interaction = page.getByRole('link', { name: 'โต้ตอบกับบทสนทนานี้' })
  await expect(interaction).toHaveAttribute('href', '#/practice/' + chapter + '/activity/' + exercise)
  await interaction.click()
  await expect(page.getByText('How should we respond?')).toBeVisible()
  await expect(page.getByText('ข้อ 1 / 1')).toBeVisible()
})

test('an unlinked dialogue opens its own role practice when it has multiple speakers', async ({ page }) => {
  await openDialogue(page, ['A', 'B', 'A'])
  await page.getByRole('button', { name: 'โต้ตอบกับบทสนทนานี้' }).click()
  await expect(page.getByRole('combobox', { name: 'บทบาทของคุณ' })).toContainText('B')
  await expect(page.getByText('ถึงบทของคุณ', { exact: false })).toBeAttached()
  await expect(page.locator('.dialogue [aria-current=step] strong')).toHaveText('B')
  await expect(page).toHaveURL(new RegExp('/dialogues/' + chapter + '$'))
})

test('a dialogue without a partner or exercise has no interaction action', async ({ page }) => {
  await openDialogue(page, ['A'])
  await expect(page.getByText('โต้ตอบกับบทสนทนานี้', { exact: true })).toHaveCount(0)
})

async function events(page: Page): Promise<{ type: string; label: string; time: number; rate: number }[]> {
  return JSON.parse(await page.locator('html').getAttribute('data-dialogue-events') ?? '[]')
}

test('plays each sentence once, keeps speed and focus, and scrolls to the active speaker', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 720 })
  await openDialogue(page, ['A', 'B', 'A'])
  await page.getByRole('button', { name: 'โหมดมืด', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByRole('switch', { name: 'เล่นอัตโนมัติ' })).toBeChecked()
  await page.getByRole('radio', { name: '1.25×' }).check()
  const toolbar = page.locator('.dialogue-toolbar')
  await toolbar.getByRole('button', { name: 'เล่นบทสนทนา' }).click()
  const audio = page.locator('.dialogue-rehearsal audio')
  await expect(audio).toHaveAttribute('aria-label', 'A · 3')
  await expect.poll(() => audio.evaluate(ended)).toBe(true)
  const message = page.locator('.dialogue [aria-current=step]')
  await expect(message).toContainText('Sentence 3.')
  await expect(message.locator('strong')).toHaveText('A')
  await expect(message).toBeInViewport({ ratio: 0.9 })
  await expect(page.getByRole('combobox', { name: 'ประโยคในบทสนทนา' })).toContainText('3. A')
  await expect(toolbar.getByRole('button', { name: 'เล่นบทสนทนา' })).toBeFocused()
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.waitForTimeout(650)
  const trace = await events(page)
  expect(trace.map(event => [event.type, event.label, event.rate])).toEqual([
    ['playing', 'A · 1', 1.25], ['ended', 'A · 1', 1.25],
    ['playing', 'B · 2', 1.25], ['ended', 'B · 2', 1.25],
    ['playing', 'A · 3', 1.25], ['ended', 'A · 3', 1.25],
  ])
  expect(trace[2].time - trace[1].time).toBeGreaterThanOrEqual(450)
  expect(trace[4].time - trace[3].time).toBeGreaterThanOrEqual(450)
})

test('role practice waits for the learner, including after playing their reference', async ({ page }) => {
  await openDialogue(page, ['A', 'A', 'B', 'A', 'B'])
  await page.getByRole('combobox', { name: 'บทบาทของคุณ' }).click()
  await page.getByRole('option', { name: 'B', exact: true }).click()
  await page.getByRole('button', { name: 'เล่นบทสนทนา' }).click()
  await expect(page.getByRole('combobox', { name: 'ประโยคในบทสนทนา' })).toContainText('3. B')
  await expect(page.getByText('ถึงบทของคุณ', { exact: false })).toBeAttached()
  const audio = page.locator('.dialogue-rehearsal audio')
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.paused)).toBe(true)
  expect((await events(page)).filter(event => event.type === 'playing').map(event => event.label)).toEqual(['A · 1', 'A · 2'])
  await page.getByRole('button', { name: 'เล่นซ้ำ' }).click()
  await expect.poll(() => audio.evaluate(ended)).toBe(true)
  await expect(page.getByRole('combobox', { name: 'ประโยคในบทสนทนา' })).toContainText('3. B')
  await page.getByRole('button', { name: 'เล่นต่อ' }).click()
  await expect(page.getByRole('combobox', { name: 'ประโยคในบทสนทนา' })).toContainText('5. B')
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.paused)).toBe(true)
  expect((await events(page)).filter(event => event.type === 'playing').map(event => event.label))
    .toEqual(['A · 1', 'A · 2', 'เสียงอ้างอิง', 'A · 4'])
})

test('pause, stop, Auto Play off, and manual selection cancel continuation', async ({ page }) => {
  await openDialogue(page, ['A', 'B', 'A'])
  const toolbar = page.locator('.dialogue-toolbar')
  const audio = page.locator('.dialogue-rehearsal audio')
  const picker = page.getByRole('combobox', { name: 'ประโยคในบทสนทนา' })
  await toolbar.getByRole('button', { name: 'เล่นบทสนทนา' }).click()
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeGreaterThan(0)
  await audio.evaluate((element: HTMLAudioElement) => element.pause())
  await expect(toolbar.getByRole('button', { name: 'เล่นบทสนทนา' })).toBeVisible()
  await expect(audio).toHaveAttribute('aria-label', 'A · 1')
  await toolbar.getByRole('button', { name: 'เล่นบทสนทนา' }).click()
  await expect.poll(() => audio.evaluate(ended), { intervals: [20] }).toBe(true)
  await toolbar.getByRole('button', { name: 'พักการเล่น' }).click()
  await page.waitForTimeout(550)
  await expect(picker).toContainText('1. A')
  const toggle = page.getByRole('switch', { name: 'เล่นอัตโนมัติ' })
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  await page.getByRole('button', { name: 'เล่นซ้ำ' }).click()
  await expect.poll(() => audio.evaluate(ended)).toBe(true)
  await page.waitForTimeout(550)
  await expect(picker).toContainText('1. A')
  await toggle.click()
  await page.getByRole('button', { name: 'เล่นซ้ำ' }).click()
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeGreaterThan(0)
  await toolbar.getByRole('button', { name: 'หยุดการเล่น' }).click()
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.paused && element.currentTime === 0)).toBe(true)
  await expect(picker).toContainText('1. A')
  await page.getByRole('button', { name: 'เล่นซ้ำ' }).click()
  await page.getByRole('button', { name: 'ประโยคถัดไป' }).click()
  await expect(audio).toHaveAttribute('aria-label', 'B · 2')
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.paused && element.currentTime === 0)).toBe(true)
  await page.getByRole('button', { name: 'ประโยคก่อนหน้า' }).click()
  await expect(picker).toContainText('1. A')
  await picker.click()
  await page.getByRole('option', { name: '3. A' }).click()
  await expect(page.locator('.dialogue [aria-current=step]')).toContainText('Sentence 3.')
  await expect(audio).toHaveAttribute('aria-label', 'A · 3')
})
