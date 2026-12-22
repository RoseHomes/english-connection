import { expect, test } from '@playwright/test'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

type Item = {
  id: string; type: string; answer: string; grading: string; availability: string; options?: string[]; resource_id?: string
}
type Source = { id: string; exercises: Item[] }
const root = resolve(import.meta.dirname, '../../docs/chapter')
const representatives = new Map<string, { chapter: string; activity: Item }>()
const sourceFiles = process.env.EC_EXPECT_COMPLETE === '1'
  ? readdirSync(root, { recursive: true, encoding: 'utf8' }).sort()
  : []
for (const file of sourceFiles) {
  if (!file.endsWith('.json')) continue
  const chapter = JSON.parse(readFileSync(resolve(root, file), 'utf8')) as Source
  for (const activity of chapter.exercises) {
    if (!representatives.has(activity.type)) representatives.set(activity.type, { chapter: chapter.id, activity })
    if (activity.type === 'listening_letter' && activity.options?.length && !representatives.has('listening_letter (choice)')) {
      representatives.set('listening_letter (choice)', { chapter: chapter.id, activity })
    }
    if (activity.type === 'reading' && activity.resource_id && !representatives.has('reading (linked passage)')) {
      representatives.set('reading (linked passage)', { chapter: chapter.id, activity })
    }
  }
}

test.describe.configure({ mode: 'parallel' })

for (const [name, { chapter, activity }] of representatives) {
  test('real exercise family: ' + name, async ({ page, request }) => {
    const { type } = activity
    const path = '/api/v1/chapters/' + chapter
    const definition = await (await request.get(path)).json()
    const exercisePath = path + '/activities/' + encodeURIComponent(activity.id)
    const version = '?version=' + definition.version
    const data = await (await request.get(exercisePath + version)).json()
    expect(data.type).toBe(type)
    for (const field of ['answer', 'accepted_answers', 'reference', 'grading', 'explanation_th', 'questions']) {
      expect(field in data).toBe(false)
      expect(field in (data.reading ?? {})).toBe(false)
    }

    await page.goto('/#/practice/' + chapter + '/activity/' + encodeURIComponent(activity.id))
    await expect(page.locator('.activity-label')).toBeVisible()
    const check = page.getByRole('button', { name: 'ตรวจคำตอบ' })
    const listening = activity.availability === 'requires_approved_audio'
    if (listening && process.env.EC_VERIFY_PUBLISHED_AUDIO === '1') expect(data.status).toBe('ready')
    if ((listening && data.status !== 'ready') || type === 'speaking') {
      await expect(check).toHaveCount(0)
      if (type === 'speaking') await expect(page.locator('.recorder')).toBeVisible()
      else await expect(page.locator('.notice[role=status]')).toBeVisible()
      const result = await request.post(exercisePath + '/answer' + version, { data: { response: 'probe' } })
      expect(result.status()).toBe(409)
      expect('reference' in await result.json()).toBe(false)
      return
    }
    if (listening) {
      await expect(page.locator('audio')).toBeVisible()
      await expect(page.locator('.reading-context')).toHaveCount(0)
    } else if (type === 'reading_comprehension' || activity.resource_id) {
      await expect(page.locator('.reading-context .passage')).toBeVisible()
    }
    if (activity.options?.length) {
      const index = activity.options.indexOf(activity.answer)
      expect(index >= 0).toBeTruthy()
      await page.locator('.choices').getByRole('radio').nth(index).check()
    } else if (type === 'fill_blank') {
      await page.locator('.inline-blank input').fill(activity.answer)
    } else if (type === 'word_order') {
      const tiles = await page.locator('.tile-bank button').allTextContents()
      const taken = new Set<number>()
      const normalizeTile = (text: string) => text.replace(/[.?!]$/, '').toLowerCase()
      for (const token of activity.answer.trim().split(/\s+/)) {
        const index = tiles.findIndex((tile, i) => normalizeTile(tile) === normalizeTile(token) && !taken.has(i))
        expect(index >= 0).toBeTruthy()
        taken.add(index)
        await page.locator('.tile-bank button').nth(index).click()
      }
      const ending = activity.answer.match(/[.?!]$/)?.[0]
      if (ending) await page.getByRole('button', { name: 'เครื่องหมาย ' + ending, exact: true }).click()
    } else {
      await page.locator('.response :is(input,textarea)').fill(activity.answer)
    }
    await check.click()
    const expected = ({
      exact_choice: 'correct', exact_case_sensitive: 'correct',
      reference_match_else_review: 'matches_reference', self_review: 'self_review',
    } as Record<string, string>)[activity.grading]
    await expect(page.locator('.feedback')).toHaveAttribute('data-result', expected)
  })
}
