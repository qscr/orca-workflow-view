import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { startWorkflowIpcServer, type WorkflowIpcInstantiateInput, type WorkflowIpcPrefillInput } from './ipc'

function callSocket(
  socketPath: string,
  method: 'GET' | 'POST',
  path: string,
  body?: unknown
): Promise<{ status: number; json: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body)
    const req = request(
      {
        socketPath,
        method,
        path,
        headers: payload
          ? {
              'content-type': 'application/json',
              'content-length': Buffer.byteLength(payload)
            }
          : undefined
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          resolve({
            status: res.statusCode ?? 0,
            json: text ? (JSON.parse(text) as Record<string, unknown>) : {}
          })
        })
      }
    )
    req.on('error', reject)
    if (payload) req.write(payload)
    req.end()
  })
}

test('workflow local IPC server serves health, templates, prefill, instantiate and job endpoints', async () => {
  const socketPath = join(tmpdir(), `wfv-ipc-test-${process.pid}-${Date.now()}.sock`)
  let lastPrefill: WorkflowIpcPrefillInput | null = null
  let lastInstantiate: WorkflowIpcInstantiateInput | null = null

  const server = startWorkflowIpcServer(
    {
      async listTemplates(projectPath) {
        return {
          templates: [
            { id: 'bugfix', title: 'Bugfix', source: 'library', missingWorkers: [], error: null }
          ],
          defaultAgent: 'claude',
          projectPath
        }
      },
      async prefill(input) {
        lastPrefill = input
        return { ok: true }
      },
      async instantiate(input) {
        lastInstantiate = input
        return { ok: true, jobId: 'job_abc' }
      },
      async getJob(jobId) {
        return {
          job: {
            id: jobId,
            kind: 'instantiate',
            label: 'Bugfix',
            status: 'done',
            step: 'done',
            runId: 'run_123',
            error: null
          }
        }
      }
    },
    { socketPath }
  )

  await server.ready
  try {
    const health = await callSocket(socketPath, 'GET', '/health')
    assert.equal(health.status, 200)
    assert.equal(health.json.ok, true)
    assert.equal(health.json.plugin, 'workflow-view')

    const templates = await callSocket(socketPath, 'POST', '/templates', { projectPath: '/repo' })
    assert.equal(templates.status, 200)
    assert.equal(templates.json.defaultAgent, 'claude')
    assert.equal((templates.json.templates as unknown[]).length, 1)

    const prefill = await callSocket(socketPath, 'POST', '/prefill', {
      source: 'library',
      templateId: 'bugfix',
      objective: 'Fix button radius',
      description: '## Flutter Design Feedback\n- Round corners'
    })
    assert.equal(prefill.status, 200)
    assert.equal(lastPrefill?.templateId, 'bugfix')
    assert.equal(lastPrefill?.objective, 'Fix button radius')
    assert.equal(lastPrefill?.description, '## Flutter Design Feedback\n- Round corners')

    const inst = await callSocket(socketPath, 'POST', '/instantiate', {
      source: 'library',
      templateId: 'bugfix',
      projectPath: '/repo',
      objective: 'Fix button radius',
      description: '## Flutter Design Feedback',
      worktreeName: 'ui-fix-button'
    })
    assert.equal(inst.status, 200)
    assert.equal(inst.json.jobId, 'job_abc')
    assert.equal(lastInstantiate?.worktreeName, 'ui-fix-button')
    assert.equal(lastInstantiate?.description, '## Flutter Design Feedback')

    const job = await callSocket(socketPath, 'GET', '/job?id=job_abc')
    assert.equal(job.status, 200)
    assert.equal((job.json.job as { runId: string }).runId, 'run_123')
  } finally {
    await server.close()
  }
})
