import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assert, test } from 'orca/testing'
import { bootstrapBundledLibrary } from './bootstrap'
import { BUNDLED_LIBRARY } from './bundled_library'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function readRepoDir(relDir: string, ext: string): Record<string, string> {
  const full = join(REPO_ROOT, relDir)
  const out: Record<string, string> = {}
  for (const name of readdirSync(full).sort()) {
    if (!name.endsWith(ext)) continue
    const p = join(full, name)
    if (!statSync(p).isFile()) continue
    out[name] = readFileSync(p, 'utf8')
  }
  return out
}

test('BUNDLED_LIBRARY совпадает с файлами workflows/, workers/ и scripts/ в репозитории', () => {
  assert.deepEqual(BUNDLED_LIBRARY.workflows, readRepoDir('workflows', '.yaml'))
  assert.deepEqual(BUNDLED_LIBRARY.workers, readRepoDir('workers', '.yaml'))
  assert.deepEqual(BUNDLED_LIBRARY.scripts, readRepoDir('scripts', '.sh'))
  assert.ok(Boolean(BUNDLED_LIBRARY.scripts['machine-slot.sh']), 'machine-slot.sh упакован в плагин')
})

test('bootstrapBundledLibrary разворачивает библиотеку, бережёт правки YAML и обновляет скрипты', () => {
  const root = mkdtempSync(join(tmpdir(), 'wf-bootstrap-'))
  try {
    const libraryDir = join(root, 'workflows')
    const first = bootstrapBundledLibrary({ libraryDir })

    assert.ok(first.workflowsCreated.includes('bugfix.workflow.yaml'))
    assert.ok(first.workersCreated.includes('coordinator.yaml'))
    assert.ok(first.workersCreated.includes('ui-tester.yaml'))
    assert.ok(first.scriptsSynced.includes('machine-slot.sh'))

    const scriptPath = join(root, 'scripts', 'machine-slot.sh')
    assert.ok(existsSync(scriptPath))
    assert.ok((statSync(scriptPath).mode & 0o111) !== 0, 'machine-slot.sh должен быть исполняемым')

    // Пользователь отредактировал карточку воркера и шаблон — повторный bootstrap не должен их затирать.
    const customWorkflow = join(libraryDir, 'bugfix.workflow.yaml')
    const customWorker = join(root, 'workers', 'coordinator.yaml')
    writeFileSync(customWorkflow, '# custom workflow\n', 'utf8')
    writeFileSync(customWorker, '# custom worker\n', 'utf8')
    // А служебный скрипт устарел — должен обновиться.
    writeFileSync(scriptPath, '#!/usr/bin/env bash\necho old\n', 'utf8')

    const second = bootstrapBundledLibrary({ libraryDir })
    assert.equal(second.workflowsCreated.length, 0)
    assert.equal(second.workersCreated.length, 0)
    assert.deepEqual(second.scriptsSynced, ['machine-slot.sh'])
    assert.equal(readFileSync(customWorkflow, 'utf8'), '# custom workflow\n')
    assert.equal(readFileSync(customWorker, 'utf8'), '# custom worker\n')
    assert.equal(readFileSync(scriptPath, 'utf8'), BUNDLED_LIBRARY.scripts['machine-slot.sh'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
