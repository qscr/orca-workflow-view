// Разворачивает встроенную библиотеку плагина (workflows, workers, machine-slot.sh)
// в пользовательский каталог libraryDir при первом запуске и обновляет служебные скрипты.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expandHome } from './bridge'
import { BUNDLED_LIBRARY, type BundledLibraryAssets } from './bundled_library'

export interface BootstrapLibraryResult {
  workflowsCreated: string[]
  workersCreated: string[]
  scriptsSynced: string[]
}

/**
 * Мягко инициализирует библиотеку:
 * - workflows/*.yaml и workers/*.yaml создаются ТОЛЬКО если файла ещё нет (пользовательские правки не трогаем);
 * - scripts/*.sh (например, machine-slot.sh) обновляются при изменении содержимого и получают права 0755.
 */
export function bootstrapBundledLibrary(options: {
  libraryDir: string
  bundled?: BundledLibraryAssets
}): BootstrapLibraryResult {
  const bundled = options.bundled ?? BUNDLED_LIBRARY
  const expandedWorkflowsDir = expandHome(options.libraryDir).replace(/\/+$/, '')
  const libraryRoot = expandedWorkflowsDir.replace(/\/workflows$/, '')
  const workersDir = join(libraryRoot, 'workers')
  const scriptsDir = join(libraryRoot, 'scripts')

  const result: BootstrapLibraryResult = {
    workflowsCreated: [],
    workersCreated: [],
    scriptsSynced: []
  }

  mkdirSync(expandedWorkflowsDir, { recursive: true })
  for (const [name, content] of Object.entries(bundled.workflows)) {
    const target = join(expandedWorkflowsDir, name)
    if (!existsSync(target)) {
      writeFileSync(target, content, 'utf8')
      result.workflowsCreated.push(name)
    }
  }

  mkdirSync(workersDir, { recursive: true })
  for (const [name, content] of Object.entries(bundled.workers)) {
    const target = join(workersDir, name)
    if (!existsSync(target)) {
      writeFileSync(target, content, 'utf8')
      result.workersCreated.push(name)
    }
  }

  mkdirSync(scriptsDir, { recursive: true })
  for (const [name, content] of Object.entries(bundled.scripts)) {
    const target = join(scriptsDir, name)
    let needsWrite = true
    if (existsSync(target)) {
      try {
        needsWrite = readFileSync(target, 'utf8') !== content
      } catch {
        needsWrite = true
      }
    }
    if (needsWrite) {
      writeFileSync(target, content, 'utf8')
      result.scriptsSynced.push(name)
    }
    try {
      chmodSync(target, 0o755)
    } catch {
      // На ФС без POSIX-прав игнорируем chmod.
    }
  }

  return result
}
