import { assert, test } from 'orca/testing'
import { formatSidebarName, formatWorkspaceStatusBadge, shortStepLabel, stripSidebarStatus, summarizeRunStatus } from './sidebar'

test('stripSidebarStatus и formatSidebarName не дублируют суффикс и чисто снимают его', () => {
  assert.equal(formatSidebarName('YCLMOBI-396', '🔒 гейт'), 'YCLMOBI-396 · 🔒 гейт')
  assert.equal(formatSidebarName('YCLMOBI-396 · 🔒 гейт', '🟡 В работе'), 'YCLMOBI-396 · 🟡 В работе')
  assert.equal(formatSidebarName('YCLMOBI-396 · 🟡 В работе', '🔴 На уточнении'), 'YCLMOBI-396 · 🔴 На уточнении')
  assert.equal(stripSidebarStatus('YCLMOBI-396 · ✅ Готово'), 'YCLMOBI-396')
  assert.equal(stripSidebarStatus('YCLMOBI-396 · 🟢 Готово к слитию'), 'YCLMOBI-396')
  assert.equal(stripSidebarStatus('YCLMOBI-396'), 'YCLMOBI-396')
})

test('formatWorkspaceStatusBadge сопоставляет кастомные статусы Orca (Move to Status)', () => {
  const defs = [
    { id: 'todo', label: 'Бэклог', color: 'neutral', icon: 'circle' },
    { id: 'in-review', label: 'На уточнении', color: 'rose', icon: 'conductor-review' },
    { id: 'in-progress', label: 'В работе', color: 'conductor-progress', icon: 'conductor-progress' },
    { id: 'completed', label: 'Готово к слитию', color: 'emerald', icon: 'conductor-done' },
    { id: 'status-5', label: 'Готово', color: 'conductor-review', icon: 'conductor-review' }
  ]
  assert.equal(formatWorkspaceStatusBadge('todo', defs), '⚪ Бэклог')
  assert.equal(formatWorkspaceStatusBadge('in-review', defs), '🔴 На уточнении')
  assert.equal(formatWorkspaceStatusBadge('in-progress', defs), '🟡 В работе')
  assert.equal(formatWorkspaceStatusBadge('completed', defs), '🟢 Готово к слитию')
  assert.equal(formatWorkspaceStatusBadge('status-5', defs), '✅ Готово')
  assert.equal(formatWorkspaceStatusBadge(null, defs), null)
})

test('shortStepLabel переводит стандартные шаги и режет #k суффикс роя', () => {
  assert.equal(shortStepLabel('fix Фикс'), 'фикс')
  assert.equal(shortStepLabel('development#2 Модуль оплаты'), 'разработка')
  assert.equal(shortStepLabel('core-code-review Основное код-ревью'), 'ревью')
  assert.equal(shortStepLabel('custom-step Свой шаг'), 'custom-step')
})

test('summarizeRunStatus: приоритет working → failed → активный гейт → ready → done → pending', () => {
  // Будущий гейт на commit (deps не завершены) не считается активным гейтом.
  const waitingFixGate = summarizeRunStatus(
    [
      { id: 't1', title: 'diagnose Диагноз', status: 'completed', deps: [] },
      { id: 't2', title: 'fix Фикс', status: 'blocked', deps: ['t1'] },
      { id: 't3', title: 'commit Коммит', status: 'blocked', deps: ['t2'] }
    ],
    new Set(['t2', 't3'])
  )
  assert.deepEqual(waitingFixGate, { kind: 'gate', badge: '🔒 гейт' })

  const futureGateOnly = summarizeRunStatus(
    [
      { id: 't1', title: 'diagnose Диагноз', status: 'ready', deps: [] },
      { id: 't2', title: 'fix Фикс', status: 'blocked', deps: ['t1'] }
    ],
    new Set(['t2'])
  )
  assert.deepEqual(futureGateOnly, { kind: 'ready', badge: '▶ диагноз' })

  const working = summarizeRunStatus(
    [
      { id: 't1', title: 'diagnose Диагноз', status: 'completed', deps: [] },
      { id: 't2', title: 'fix Фикс', status: 'dispatched', deps: ['t1'] },
      { id: 't3', title: 'commit Коммит', status: 'blocked', deps: ['t2'] }
    ],
    new Set(['t3'])
  )
  assert.deepEqual(working, { kind: 'working', badge: '⚙ фикс' })

  const failed = summarizeRunStatus(
    [
      { id: 't1', title: 'diagnose Диагноз', status: 'completed', deps: [] },
      { id: 't2', title: 'test-suite Тесты', status: 'failed', deps: ['t1'] }
    ],
    new Set()
  )
  assert.deepEqual(failed, { kind: 'failed', badge: '❌ тесты' })

  const doneWithOptional = summarizeRunStatus(
    [
      { id: 't1', title: 'diagnose Диагноз', status: 'completed', deps: [] },
      { id: 't2', title: 'web-search Внешние доки', status: 'ready', deps: [] },
      { id: 't3', title: 'fix Фикс', status: 'completed', deps: ['t1'] }
    ],
    new Set(),
    new Set(['t2'])
  )
  assert.deepEqual(doneWithOptional, { kind: 'done', badge: '✅ готово' })
})
