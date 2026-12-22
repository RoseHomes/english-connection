import { chromium, expect, test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'

function wav(seconds: number) {
  const bytes = Buffer.alloc(44 + 8000 * seconds, 128)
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
  return bytes
}

test('listening shows audio availability only inside the exercise', async ({ page }) => {
  const chapter = 'ec-v01-u02'
  const version = '1'.repeat(64)
  await page.route('**/api/v1/account/config', route => route.fulfill({ json: null }))
  await page.route('**/api/v1/catalog', route => route.fulfill({ json: [
    { id: chapter, sequence: 2, title_th: 'เสียงภาษาอังกฤษ', title_en: 'English sounds', volume: 1, level_target: 'A1' },
  ] }))
  let statusRequests = 0
  await page.route('**/api/v1/media-status', route => {
    statusRequests++
    return route.fulfill({ json: { pending: 1, ready: 1 } })
  })
  await page.route('**/api/v1/chapters/' + chapter + '/library/listening', route => route.fulfill({ json: {
    version, items: [
      { type: 'listen_spelling', id: 'pending', status: 'audio_unavailable' },
      { type: 'sentence_dictation', id: 'ready', status: 'ready' },
    ],
  } }))
  await page.route('**/api/v1/chapters/' + chapter + '/activities/pending?version=*', route => route.fulfill({ json: {
    id: 'pending', type: 'listen_spelling', status: 'audio_unavailable', prompt: 'ฟังและสะกดคำ',
  } }))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/listening/' + chapter)
  const main = page.getByRole('main')
  await expect(main.getByRole('status')).toHaveText('2 ข้อ')
  await expect(main.getByRole('link', { name: 'เริ่มชุดฝึก' })).toBeVisible()
  await expect(main.getByRole('link', { name: 'ทำแบบประเมินการฟัง' })).toBeVisible()
  await expect(main.getByText(/สถานะเสียงในหลักสูตร|รอเสียง|พร้อมฝึก|ดูสถานะแบบฝึก/)).toHaveCount(0)
  await expect(main.getByRole('link', { name: /อ่านบทอ่านแทน|ฝึกอ่านบทสนทนา/ })).toHaveCount(0)
  expect(statusRequests).toBe(0)
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await page.getByRole('button', { name: 'โหมดมืด', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  }
  await main.getByRole('link', { name: /ฟังและสะกดคำ/ }).click()
  await expect(main.getByRole('status')).toHaveText('ไม่มีเสียงสำหรับแบบฝึกหัดนี้')
  await expect(main.getByText('ข้อ 1 / 1')).toBeVisible()
  await expect(main.getByRole('button', { name: 'ดูสรุป' })).toBeVisible()
  await expect(main.getByRole('link', { name: 'อ่านเนื้อหาของบทนี้' })).toHaveCount(0)
})

test('approved audio UI with an isolated cue fixture and no transcript', async ({ page }) => {
  const chapter = 'ec-v01-u02'
  const version = '1'.repeat(64)
  const endpoint = '/api/v1/chapters/' + chapter + '/activities/fixture-audio'
  const audioUrl = endpoint + '/audio?version=' + version
  const bytes = wav(2)
  await page.route('**/api/v1/chapters/' + chapter, route => route.fulfill({ json: { version } }))
  await page.route('**' + endpoint + '?version=*', route => route.fulfill({ json: {
    type: 'sentence_dictation', id: 'fixture-audio', prompt: 'ชุดทดสอบเสียง · ฟังแล้วพิมพ์', status: 'ready',
    media_state: 'ready', audio_url: audioUrl,
  } }))
  await page.route('**' + audioUrl, route => route.fulfill({ contentType: 'audio/wav', body: bytes }))
  await page.goto('/#/practice/' + chapter + '/activity/fixture-audio')
  const audio = page.locator('audio')
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.readyState)).toBeGreaterThan(0)
  await expect(page.locator('.passage, .translation, .reference')).toHaveCount(0)
  await page.goto('/#/settings')
  await page.getByRole('group', { name: 'ความเร็วเริ่มต้น' }).getByRole('radio', { name: '1.25×' }).check()
  await page.reload()
  await expect(page.getByRole('radio', { name: '1.25×' })).toBeChecked()
  await page.goto('/#/practice/' + chapter + '/activity/fixture-audio')
  const speed = page.getByRole('group', { name: 'ความเร็ว' })
  await expect(speed.getByRole('radio')).toHaveCount(3)
  await expect(speed.getByRole('radio', { name: '1.25×' })).toBeChecked()
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.playbackRate)).toBe(1.25)
  await speed.getByRole('radio', { name: '0.75×' }).check()
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.playbackRate)).toBe(0.75)
  await page.keyboard.press('ArrowRight')
  await expect(speed.getByRole('radio', { name: '1×', exact: true })).toBeChecked()
  await page.getByRole('button', { name: 'เล่นซ้ำ' }).click()
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeGreaterThan(0)
  if (process.env.EC_CAPTURE_UI === '1') {
    const dir = resolve(import.meta.dirname, '../../local/ui-redesign/after')
    await mkdir(dir, { recursive: true })
    await page.screenshot({ path: resolve(dir, 'approved-audio-fixture.png') })
  }
})

test('microphone fixture records and deletes a browser-local clip', async ({ baseURL }) => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--use-fake-device-for-media-stream'] })
  try {
    const context = await browser.newContext({ baseURL, permissions: ['microphone'] })
    const page = await context.newPage()
    await page.addInitScript(() => {
      const start = MediaRecorder.prototype.start
      MediaRecorder.prototype.start = function (timeslice) {
        this.addEventListener('dataavailable', event => {
          if (event.data.size) document.documentElement.dataset.microphoneSample = 'ready'
        })
        start.call(this, timeslice)
      }
    })
    await page.route('**/api/v1/chapters/ec-v01-u02/library/vocabulary', route => route.fulfill({
      json: { version: '1'.repeat(64), items: [
        { id: 'word', en: 'ship', th: 'เรือ', pos: 'noun', example_en: 'The ship arrived.', example_th: '',
          media_state: 'ready', audio_url: '/recording-reference.wav' },
      ] },
    }))
    await page.route('**/recording-reference.wav', route => route.fulfill({ contentType: 'audio/wav', body: wav(2) }))
    await page.goto('/#/speaking/ec-v01-u02')
    const reference = page.locator('audio[aria-label="เสียงอ้างอิง"]')
    await expect.poll(() => reference.evaluate((audio: HTMLAudioElement) => audio.duration)).toBe(2)
    const recorder = page.locator('.recorder')
    await recorder.getByRole('button', { name: 'เริ่มบันทึก' }).click()
    await expect(recorder.getByRole('status')).toHaveText('กำลังบันทึกเสียง')
    await expect(page.locator('html')).toHaveAttribute('data-microphone-sample', 'ready')
    await recorder.getByRole('button', { name: 'หยุดบันทึก' }).click()
    await expect(recorder.locator('audio')).toHaveAttribute('src', /^blob:/)
    await recorder.getByRole('button', { name: 'ลบคลิป' }).click()
    await expect(recorder.locator('audio')).toHaveCount(0)
  } finally {
    await browser.close()
  }
})

test('listening assessment retries failed audio and reveals references in the recap', async ({ page }) => {
  const chapter = 'ec-v01-u02'
  const version = '2'.repeat(64)
  const endpoint = '/api/v1/chapters/' + chapter + '/activities/listening-fixture'
  let failure = true
  await page.route('**/api/v1/chapters/' + chapter + '/library/listening', route => route.fulfill({ json: {
    version, items: [
      { type: 'listen_spelling', id: 'pending', status: 'audio_unavailable' },
      { type: 'sentence_dictation', id: 'listening-fixture', status: 'ready' },
    ],
  } }))
  await page.route('**' + endpoint + '?version=*', route => route.fulfill({ json: {
    type: 'sentence_dictation', id: 'listening-fixture', prompt: 'ฟังแล้วพิมพ์', status: 'ready',
    media_state: 'ready', audio_url: endpoint + '/audio?version=' + version,
  } }))
  await page.route('**' + endpoint + '/audio?version=*', route => failure
    ? route.fulfill({ status: 404 }) : route.fulfill({ contentType: 'audio/wav', body: wav(3) }))
  let submitted = ''
  await page.route('**' + endpoint + '/answer?version=*', route => {
    submitted = route.request().postDataJSON().response
    return route.fulfill({ json: { result: 'matches_reference', reference: 'An example.', explanation_th: 'เทียบกับเสียง' } })
  })
  await page.goto('/#/practice/' + chapter + '/listening-assessment/start')
  await expect(page.getByText('ข้อ 1 / 1')).toBeVisible()
  await page.getByRole('textbox', { name: 'คำตอบของคุณ' }).fill('An example.')
  const submit = page.getByRole('button', { name: 'ส่งคำตอบ' })
  await expect(submit).toBeDisabled()
  await expect(page.getByRole('alert')).toContainText('โหลดเสียงไม่ได้')
  failure = false
  await page.getByRole('button', { name: 'โหลดเสียงใหม่' }).click()
  await expect(submit).toBeEnabled()
  await submit.click()
  await expect(page.getByText('ส่งคำตอบแล้ว')).toBeVisible()
  expect(submitted).toBe('An example.')
  await expect(page.locator('.reference')).toHaveCount(0)
  await page.getByRole('button', { name: 'ดูสรุป' }).click()
  await expect(page.getByRole('heading', { name: 'สรุปชุดฝึก' })).toBeVisible()
  await expect(page.getByText('An example.')).toBeVisible()
})

test('reading sentence playback seeks and pauses at the cue in a mobile-sized dark viewport', async ({ page }) => {
  const chapter = 'ec-v01-u02'
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.route('**/api/v1/chapters/' + chapter + '/library/reading', route => route.fulfill({ json: {
    version: '1'.repeat(64), items: [{ id: 'reading', title_th: 'บทอ่าน', en: 'First. Second.', th: '',
      questions: [], media_state: 'ready', audio_url: '/reading.wav', audio_cues_url: '/api/v1/test-cues' }],
  } }))
  await page.route('**/api/v1/test-cues', route => route.fulfill({ json: [
    { start: 0, end: 1, text: 'First.' }, { start: 1, end: 2, text: 'Second.' },
  ] }))
  await page.route('**/reading.wav', route => route.fulfill({ contentType: 'audio/wav', body: wav(4) }))
  await page.goto('/#/reading/' + chapter)
  await page.getByRole('button', { name: 'โหมดมืด', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('combobox', { name: 'เลือกประโยค' }).click()
  await page.getByRole('option', { name: '2. Second.' }).click()
  await page.getByRole('button', { name: 'เล่นประโยคนี้' }).click()
  const audio = page.locator('audio')
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeGreaterThan(1)
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.paused)).toBe(true)
  expect(await audio.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeLessThan(2.3)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('microphone permission denial permits a retry', async ({ page }) => {
  const chapter = 'ec-v01-u02'
  await page.addInitScript(() => Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
    value: () => Promise.reject(new DOMException('Denied for test', 'NotAllowedError')),
  }))
  await page.route('**/api/v1/chapters/' + chapter + '/library/vocabulary', route => route.fulfill({ json: { items: [] } }))
  await page.goto('/#/speaking/' + chapter)
  const button = page.getByRole('button', { name: 'เริ่มบันทึก' })
  await button.click()
  await expect(page.getByRole('alert')).toContainText('อนุญาตให้เว็บไซต์ใช้ไมโครโฟน')
  await expect(button).toBeEnabled()
})
