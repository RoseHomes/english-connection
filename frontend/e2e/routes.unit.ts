import { expect, test } from '@playwright/test'
import { parseRoute, studyLink } from '../src/routes'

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
