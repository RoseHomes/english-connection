import { expect, test } from '@playwright/test'
import type { ActivityCard, Dialogue, Exercise, Library, Reading, Vocabulary } from '../src/api'

const chapter = 'ec-v01-u01'
const prefix = '/api/v1/chapters/' + chapter
const enabled = process.env.EC_VERIFY_PUBLISHED_AUDIO === '1'

test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream'] } })

test('published curriculum media plays on the Vercel entry point', async ({ page, request }) => {
  test.skip(!enabled, 'Requires a fully published Supabase audio bucket')
  test.setTimeout(90000)
  await page.context().grantPermissions(['microphone'])
  await page.addInitScript(() => {
    const start = MediaRecorder.prototype.start
    MediaRecorder.prototype.start = function (timeslice) {
      this.addEventListener('dataavailable', event => {
        if (event.data.size) document.documentElement.dataset.microphoneSample = 'ready'
      })
      start.call(this, timeslice)
    }
  })
  const library = async <T,>(kind: string) => {
    const response = await request.get(prefix + '/library/' + kind)
    expect(response.ok()).toBeTruthy()
    return await response.json() as Library<T>
  }
  const range = async (url: string) => {
    const response = await request.get(url, { headers: { Range: 'bytes=0-31' } })
    expect(response.status()).toBe(206)
    expect(response.headers()['content-type']).toContain('audio/mpeg')
    expect((await response.body()).length).toBe(32)
  }
  const plays = async (name: string) => {
    const player = page.locator('audio[aria-label="' + name + '"]').first()
    await expect.poll(() => player.evaluate((audio: HTMLAudioElement) => audio.duration)).toBeGreaterThan(0)
    const controls = player.locator('..')
    await controls.getByRole('button', { name: 'เล่นซ้ำ' }).click()
    await expect.poll(() => player.evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeGreaterThan(0)
  }

  const vocabulary = (await library<Vocabulary>('vocabulary')).items.find(word => word.audio_url && word.example_audio?.audio_url)!
  expect(vocabulary).toBeTruthy()
  await range(vocabulary.audio_url!)
  await range(vocabulary.example_audio!.audio_url!)
  await page.goto('/#/vocabulary/' + chapter + '/' + vocabulary.id)
  await plays('เสียงคำศัพท์')
  await plays('เสียงประโยคตัวอย่าง')

  const dialogue = (await library<Dialogue>('dialogues')).items.find(item => item.turns[0]?.audio_url)!
  expect(dialogue).toBeTruthy()
  await range(dialogue.turns[0].audio_url!)
  await page.goto('/#/dialogues/' + chapter + '/' + dialogue.id)
  await plays(dialogue.turns[0].speaker + ' · 1')

  const reading = (await library<Reading>('reading')).items.find(item => item.audio_cues_url)!
  expect(reading).toBeTruthy()
  await range(reading.audio_url!)
  await page.goto('/#/reading/' + chapter + '/' + reading.id)
  await expect(page.getByRole('combobox', { name: 'เลือกประโยค' })).toBeVisible()
  await page.getByRole('button', { name: 'เล่นประโยคนี้' }).click()
  await expect.poll(() => page.locator('audio').first().evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeGreaterThan(0)

  const listening = await library<ActivityCard>('listening')
  const exercise = listening.items.find(item => item.status === 'ready')!
  expect(exercise).toBeTruthy()
  const activity = await (await request.get(prefix + '/activities/' + exercise.id + '?version=' + listening.version)).json() as Exercise
  expect(activity.reading).toBeUndefined()
  await range(activity.audio_url!)
  await page.goto('/#/practice/' + chapter + '/activity/' + exercise.id)
  await plays('เสียงอ้างอิง')
  if (activity.options?.length) await page.getByRole('radio', { name: activity.options[0], exact: true }).check()
  else await page.getByRole('textbox', { name: 'คำตอบของคุณ' }).fill('A')
  await page.getByRole('button', { name: 'ตรวจคำตอบ' }).click()
  await expect(page.locator('.feedback')).toBeVisible()

  await page.goto('/#/speaking/' + chapter)
  await plays('เสียงอ้างอิง')
  const recorder = page.locator('.recorder')
  await recorder.getByRole('button', { name: 'เริ่มบันทึก' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-microphone-sample', 'ready')
  await recorder.getByRole('button', { name: 'หยุดบันทึก' }).click()
  const clip = recorder.locator('audio')
  await expect(clip).toHaveAttribute('src', /^blob:/)
  await recorder.getByRole('button', { name: 'เล่นซ้ำ' }).click()
  await expect.poll(() => clip.evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeGreaterThan(0)
})
