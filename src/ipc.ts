// Local JSON-over-HTTP Unix domain socket server allowing companion Orca plugins
// (such as Flutter Annotator) to discover workflow templates, prefill the launch form,
// or instantiate a Workflow Run directly without duplicating orchestration logic.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { chmodSync, existsSync, mkdirSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { WfJob } from './protocol'

const MAX_BODY_BYTES = 512 * 1024

export interface WorkflowIpcTemplateSummary {
  id: string
  title: string
  source: 'project' | 'library'
  missingWorkers: string[]
  error: string | null
}

export interface WorkflowIpcPrefillInput {
  source?: 'library' | 'project'
  templateId?: string
  projectPath?: string | null
  objective?: string
  description?: string
  context?: string
  worktreeName?: string
  baseBranch?: string | null
  branch?: string | null
  agent?: string
}

export interface WorkflowIpcInstantiateInput {
  source?: 'library' | 'project'
  templateId: string
  projectPath?: string | null
  objective: string
  description?: string | null
  context?: string | null
  baseBranch?: string | null
  worktreeName?: string
  branch?: string | null
  agent?: string
  raiseModel?: string | null
}

export interface WorkflowIpcHandlers {
  listTemplates(projectPath: string | null): Promise<{
    templates: WorkflowIpcTemplateSummary[]
    defaultAgent: string
    projectPath: string | null
  }>
  prefill(input: WorkflowIpcPrefillInput): Promise<{ ok: true }>
  instantiate(input: WorkflowIpcInstantiateInput): Promise<{ ok: true; jobId: string }>
  getJob(jobId: string): Promise<{ job: WfJob | null }>
}

export interface WorkflowIpcServerHandle {
  socketPath: string
  ready: Promise<void>
  close(): Promise<void>
}

export function defaultWorkflowIpcPath(): string {
  if (process.platform === 'win32') {
    return '\\\\.\\pipe\\orca-workflow-view-ipc'
  }
  return join(homedir(), '.orca', 'workflow-view-ipc.sock')
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload)
  })
  res.end(payload)
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    req.on('data', (chunk: Buffer) => {
      total += chunk.length
      if (total > MAX_BODY_BYTES) {
        reject(new Error('IPC payload too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({})
        return
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        resolve(parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {})
      } catch {
        reject(new Error('Invalid JSON payload'))
      }
    })
    req.on('error', reject)
  })
}

export function startWorkflowIpcServer(
  handlers: WorkflowIpcHandlers,
  options: { socketPath?: string; onError?: (error: unknown) => void } = {}
): WorkflowIpcServerHandle {
  const socketPath = options.socketPath ?? defaultWorkflowIpcPath()
  const isUnixSocket = process.platform !== 'win32'

  if (isUnixSocket) {
    mkdirSync(dirname(socketPath), { recursive: true })
    if (existsSync(socketPath)) {
      try {
        unlinkSync(socketPath)
      } catch {
        // Stale socket removal failed; listen() will report if still in use.
      }
    }
  }

  let closed = false
  const server: Server = createServer((req, res) => {
    void (async () => {
      try {
        const method = req.method ?? 'GET'
        const parsedUrl = new URL(req.url ?? '/', 'http://localhost')
        const pathname = parsedUrl.pathname

        if (method === 'GET' && pathname === '/health') {
          sendJson(res, 200, { ok: true, plugin: 'workflow-view', apiVersion: 1 })
          return
        }

        if (method === 'POST' && pathname === '/templates') {
          const body = await readJsonBody(req)
          const projectPath = typeof body.projectPath === 'string' && body.projectPath.trim() !== ''
            ? body.projectPath.trim()
            : null
          const result = await handlers.listTemplates(projectPath)
          sendJson(res, 200, { ok: true, ...result })
          return
        }

        if (method === 'POST' && pathname === '/prefill') {
          const body = await readJsonBody(req)
          const input: WorkflowIpcPrefillInput = {
            source: body.source === 'project' ? 'project' : body.source === 'library' ? 'library' : undefined,
            templateId: typeof body.templateId === 'string' ? body.templateId : undefined,
            projectPath: typeof body.projectPath === 'string' ? body.projectPath : null,
            objective: typeof body.objective === 'string' ? body.objective : undefined,
            description: typeof body.description === 'string' ? body.description : undefined,
            context: typeof body.context === 'string' ? body.context : undefined,
            worktreeName: typeof body.worktreeName === 'string' ? body.worktreeName : undefined,
            baseBranch: typeof body.baseBranch === 'string' ? body.baseBranch : null,
            branch: typeof body.branch === 'string' ? body.branch : null,
            agent: typeof body.agent === 'string' ? body.agent : undefined
          }
          const result = await handlers.prefill(input)
          sendJson(res, 200, result)
          return
        }

        if (method === 'POST' && pathname === '/instantiate') {
          const body = await readJsonBody(req)
          const templateId = typeof body.templateId === 'string' ? body.templateId.trim() : ''
          if (!templateId) {
            sendJson(res, 400, { ok: false, error: 'templateId is required' })
            return
          }
          const input: WorkflowIpcInstantiateInput = {
            source: body.source === 'project' ? 'project' : 'library',
            templateId,
            projectPath: typeof body.projectPath === 'string' ? body.projectPath : null,
            objective: typeof body.objective === 'string' ? body.objective : '',
            description: typeof body.description === 'string' ? body.description : null,
            context: typeof body.context === 'string' ? body.context : null,
            baseBranch: typeof body.baseBranch === 'string' ? body.baseBranch : null,
            worktreeName: typeof body.worktreeName === 'string' ? body.worktreeName : undefined,
            branch: typeof body.branch === 'string' ? body.branch : null,
            agent: typeof body.agent === 'string' ? body.agent : undefined,
            raiseModel: typeof body.raiseModel === 'string' ? body.raiseModel : null
          }
          const result = await handlers.instantiate(input)
          sendJson(res, 200, result)
          return
        }

        if (method === 'GET' && pathname === '/job') {
          const jobId = parsedUrl.searchParams.get('id') ?? ''
          if (!jobId) {
            sendJson(res, 400, { ok: false, error: 'id query parameter is required' })
            return
          }
          const result = await handlers.getJob(jobId)
          sendJson(res, 200, { ok: true, ...result })
          return
        }

        sendJson(res, 404, { ok: false, error: `Unknown IPC route: ${method} ${pathname}` })
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error)
        sendJson(res, 500, { ok: false, error: msg })
      }
    })()
  })

  const ready = new Promise<void>((resolve) => {
    server.once('listening', () => {
      if (isUnixSocket) {
        try {
          chmodSync(socketPath, 0o600)
        } catch {
          // Non-fatal if filesystem ignores chmod.
        }
      }
      resolve()
    })
    server.on('error', (error) => {
      options.onError?.(error)
      resolve()
    })
  })

  server.listen(socketPath)

  return {
    socketPath,
    ready,
    close(): Promise<void> {
      if (closed) return Promise.resolve()
      closed = true
      return new Promise((resolve) => {
        server.close(() => {
          if (isUnixSocket && existsSync(socketPath)) {
            try {
              unlinkSync(socketPath)
            } catch {
              // Ignore cleanup errors.
            }
          }
          resolve()
        })
      })
    }
  }
}
