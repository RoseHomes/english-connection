import { expect, test } from '@playwright/test'
import { parseRoute, placementLink, studyLink } from '../src/routes'

test('round trips synthetic aggregate checkpoint and its index', () => {
  const work = { chapter: 'ec-v99-u01', kind: 'checkpoint' as const, id: '@aggregate', index: 12 }
  expect(parseRoute(studyLink(work))).toEqual({ page: 'study', ...work })
})

test('invalid routes fall back without throwing', () => {
  expect(parseRoute('#/curriculum/ec-v99-u01/lesson/%/1')).toEqual({ page: 'chapter', chapter: 'ec-v99-u01' })
  expect(parseRoute('#/bad')).toEqual({ page: 'home' })
})

test('account and settings are independent routes', () => {
  expect(parseRoute('#/account')).toEqual({ page: 'account' })
  expect(parseRoute('#/settings')).toEqual({ page: 'settings' })
  expect(parseRoute('#/account/ec-v99-u01')).toEqual({ page: 'home' })
})

test('placement intro, resume and results route independently', () => {
  const id = '7c872c8c-a0f8-4f95-be56-5914bd682951'
  expect(parseRoute(placementLink())).toEqual({ page: 'placement' })
  expect(parseRoute(placementLink(id))).toEqual({ page: 'placement', id, results: false })
  expect(parseRoute(placementLink(id, true))).toEqual({ page: 'placement', id, results: true })
  expect(parseRoute(placementLink('invalid'))).toEqual({ page: 'home' })
})
