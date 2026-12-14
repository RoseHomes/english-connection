import { chromium, expect, test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'

test('approved audio UI with an isolated cue fixture and no transcript', async ({ page }) => {
  const chapter = 'ec-v01-u02'
  const version = '1'.repeat(64)
  const endpoint = '/api/v1/chapters/' + chapter + '/activities/fixture-audio'
  const audioUrl = endpoint + '/audio?version=' + version
  const bytes = Buffer.alloc(8044, 128)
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
  bytes.writeUInt32LE(8000, 40)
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
  await page.getByRole('combobox', { name: 'ความเร็ว' }).click()
  await page.getByRole('option', { name: '0.75×' }).click()
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.playbackRate)).toBe(0.75)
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
    await page.goto('/#/speaking/ec-v01-u02')
    const recorder = page.locator('.recorder')
    await recorder.getByRole('button', { name: 'เริ่มบันทึก' }).click()
    await expect(recorder.getByRole('status')).toHaveText('กำลังบันทึกเสียง')
    await recorder.getByRole('button', { name: 'หยุดบันทึก' }).click()
    await expect(recorder.locator('audio')).toHaveAttribute('src', /^blob:/)
    await recorder.getByRole('button', { name: 'ลบคลิป' }).click()
    await expect(recorder.locator('audio')).toHaveCount(0)
  } finally {
    await browser.close()
  }
})
