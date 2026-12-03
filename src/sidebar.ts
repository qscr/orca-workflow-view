// Форматирование и вычисление компактного статуса для названия ворктри в левом меню Orca.

export type SidebarTaskRow = {
  id: string
  title: string
  status: string
  deps: string[]
}

export type SidebarStatusSummary = {
  kind: 'working' | 'failed' | 'gate' | 'ready' | 'done' | 'pending'
  badge: string
}

export type OrcaWorkspaceStatusDef = {
  id: string
  label: string
  color?: string
  icon?: string
}

export type SidebarStatusMode = 'workspace' | 'run' | 'off'

const STATUS_SUFFIX_RE = /\s+·\s+(?:⚙|🔒|❌|✅|▶|⏳|⏸|⚪|🔴|🟡|🟢|🔵|🟣|🟠)\s+.+$/u

const DEFAULT_WORKSPACE_STATUSES: OrcaWorkspaceStatusDef[] = [
  { id: 'todo', label: 'Todo', color: 'neutral', icon: 'circle' },
  { id: 'in-progress', label: 'In Progress', color: 'conductor-progress', icon: 'conductor-progress' },
  { id: 'in-review', label: 'In Review', color: 'rose', icon: 'conductor-review' },
  { id: 'completed', label: 'Completed', color: 'emerald', icon: 'conductor-done' }
]

const STEP_LABELS: Record<string, string> = {
  diagnose: 'диагноз',
  'code-research': 'ресёрч',
  'docs-research': 'ресёрч',
  'web-search': 'ресёрч',
  research: 'ресёрч',
  plan: 'план',
  'plan-review': 'ревью плана',
  'architecture-review': 'архит. ревью',
  fix: 'фикс',
  development: 'разработка',
  dev: 'разработка',
  'stat-analyze': 'анализ',
  'plan-diff-review': 'сверка',
  'core-code-review': 'ревью',
  'frontend-review': 'ревью UI',
  'security-review': 'ревью сек.',
  'code-review': 'ревью',
  review: 'ревью',
  'test-suite': 'тесты',
  'test-ui': 'UI-тесты',
  'test-api': 'API-тесты',
  tests: 'тесты',
  'pre-commit': 'проверка',
  commit: 'коммит'
}

/** Снимает наш суффикс статуса, чтобы не дублировать его и уметь вернуть исходное имя. */
export function stripSidebarStatus(name: string): string {
  return String(name ?? '').replace(STATUS_SUFFIX_RE, '').trim()
}

/** Собирает отображаемое имя ворктри с компактным статусом. */
export function formatSidebarName(baseName: string, badge: string): string {
  const clean = stripSidebarStatus(baseName)
  return badge ? `${clean} · ${badge}` : clean
}

/** Подбирает цветной маркер под Orca workspace status (Move to Status). */
export function workspaceStatusIcon(def: OrcaWorkspaceStatusDef): string {
  const color = (def.color ?? '').toLowerCase()
  const icon = (def.icon ?? '').toLowerCase()
  const label = def.label.trim().toLowerCase()
  if (label === 'готово' || label === 'done') return '✅'
  if (color === 'emerald' || icon === 'conductor-done') return '🟢'
  if (color === 'rose' || color === 'red' || color === 'crimson' || color === 'pink') return '🔴'
  if (color === 'conductor-progress' || color === 'amber' || color === 'yellow') return '🟡'
  if (color === 'orange') return '🟠'
  if (color === 'blue' || color === 'sky' || color === 'cyan') return '🔵'
  if (color === 'purple' || color === 'violet' || color === 'indigo') return '🟣'
  if (color === 'conductor-review' || color === 'green') return '✅'
  return '⚪'
}

/** Форматирует бейдж для Orca workspaceStatus (Move to Status) по списку статусов из профиля Orca. */
export function formatWorkspaceStatusBadge(
  statusId: string | null | undefined,
  defs: OrcaWorkspaceStatusDef[]
): string | null {
  if (!statusId || typeof statusId !== 'string' || statusId.trim() === '') return null
  const list = defs.length > 0 ? defs : DEFAULT_WORKSPACE_STATUSES
  const found = list.find((d) => d.id === statusId)
  if (!found) return `⚪ ${statusId}`
  return `${workspaceStatusIcon(found)} ${found.label}`
}

/** Короткая метка шага из заголовка задачи ("fix Фикс" -> "фикс"). */
export function shortStepLabel(rawTitle: string): string {
  const token = String(rawTitle ?? '').trim().split(/\s+/)[0] ?? ''
  const key = token.toLowerCase().replace(/#\d+$/, '')
  if (key in STEP_LABELS) return STEP_LABELS[key]
  if (token !== '') return token.slice(0, 14)
  return 'шаг'
}

function normalizeTaskStatus(raw: string): string {
  if (raw === 'done' || raw === 'succeeded') return 'completed'
  if (raw === 'working') return 'dispatched'
  return raw
}

/** Вычисляет один компактный статус рана для левого меню по его задачам и открытым гейтам. */
export function summarizeRunStatus(
  tasks: SidebarTaskRow[],
  pendingGateTaskIds: Set<string>,
  optionalTaskIds: Set<string> = new Set()
): SidebarStatusSummary | null {
  if (tasks.length === 0) return null
  const normalized = tasks.map((t) => ({ ...t, status: normalizeTaskStatus(t.status) }))
  const statusById = new Map(normalized.map((t) => [t.id, t.status]))

  const working = normalized.find((t) => t.status === 'dispatched')
  if (working) {
    return { kind: 'working', badge: `⚙ ${shortStepLabel(working.title)}` }
  }

  const failed = normalized.find((t) => t.status === 'failed')
  if (failed) {
    return { kind: 'failed', badge: `❌ ${shortStepLabel(failed.title)}` }
  }

  // Гейт реально ждёт человека только когда все зависимости держимого шага уже завершены.
  const activeGate = normalized.find((t) => {
    if (!pendingGateTaskIds.has(t.id)) return false
    if (t.status !== 'blocked' && t.status !== 'pending') return false
    return t.deps.every((dep) => {
      const depStatus = statusById.get(dep)
      return !depStatus || depStatus === 'completed' || optionalTaskIds.has(dep)
    })
  })
  if (activeGate) {
    return { kind: 'gate', badge: '🔒 гейт' }
  }

  const required = normalized.filter((t) => !optionalTaskIds.has(t.id))
  const pool = required.length > 0 ? required : normalized

  const readyReq = pool.find((t) => t.status === 'ready')
  if (readyReq) {
    return { kind: 'ready', badge: `▶ ${shortStepLabel(readyReq.title)}` }
  }

  const completedCount = pool.filter((t) => t.status === 'completed').length
  if (completedCount > 0 && completedCount === pool.length) {
    return { kind: 'done', badge: '✅ готово' }
  }

  const readyAny = normalized.find((t) => t.status === 'ready')
  if (readyAny) {
    return { kind: 'ready', badge: `▶ ${shortStepLabel(readyAny.title)}` }
  }

  return { kind: 'pending', badge: '⏳ старт' }
}
