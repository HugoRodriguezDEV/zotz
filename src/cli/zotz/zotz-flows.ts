import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { CommandHandler } from '../dispatch/dispatch'
import type { RuntimeClient } from '../runtime/client'
import {
  getOptionalPositiveIntegerFlag,
  getOptionalStringFlag,
  getRepeatedStringFlag,
  getRequiredStringFlag
} from '../arguments/flags'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import { z } from 'zod'
import {
  ZOTZ_FLOW_SCHEMA,
  ZotzFlowExportSchema,
  type ZotzFlow,
  type ZotzFlowExport
} from '../../shared/zotz/flows/zotz-flow-contract'
import { validateZotzFlow } from '../../shared/zotz/flows/zotz-flow-validation'
import { hasZotzFlowErrors } from '../../shared/zotz/flows/zotz-flow-problems'
import { fillZotzFlowWebhookTokens } from '../../shared/zotz/flows/zotz-flow-git-backup'
import { isFinalZotzFlowRunStatus } from '../../shared/zotz/flows/zotz-flow-run-contract'
import type {
  ZotzFlowsListResult,
  ZotzFlowsRunGetResult,
  ZotzFlowsRunResult,
  ZotzFlowsRunsResult,
  ZotzFlowsSaveResult,
  ZotzFlowsBackupRestoreResult,
  ZotzFlowsBackupStatusResult,
  ZotzFlowsBackupSyncResult
} from '../../shared/rpc-contract/zotz/zotz-flows-params'
import {
  formatZotzFlowList,
  formatZotzFlowProblems,
  formatZotzFlowRun,
  formatZotzFlowRuns,
  formatZotzFlowsBackup
} from './zotz-flows-format'

const WAIT_POLL_MS = 1500

async function findFlow(client: RuntimeClient, slug: string): Promise<ZotzFlow> {
  const { result } = await client.call<ZotzFlowsListResult>('zotz.flows.list', {})
  const flow = result.flows.find((entry) => entry.slug === slug || entry.id === slug)
  if (!flow) {
    throw new RuntimeClientError('invalid_argument', `No flow "${slug}". See: orca flows list`)
  }
  return flow
}

function readInputs(flags: Map<string, string | boolean>): Record<string, string> {
  const inputs: Record<string, string> = {}
  for (const entry of getRepeatedStringFlag(flags, 'input')) {
    const separator = entry.indexOf('=')
    if (separator <= 0) {
      throw new RuntimeClientError(
        'invalid_argument',
        `--input must look like name=value, got "${entry}"`
      )
    }
    inputs[entry.slice(0, separator)] = entry.slice(separator + 1)
  }
  return inputs
}

async function readText(file: string, cwd: string): Promise<string> {
  if (file !== '-') {
    return readFile(path.resolve(cwd, file), 'utf8')
  }
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * Reads a `zotz-flow/v1` file. Webhook tokens may be left out (an agent writing a flow should not
 * invent secrets); the flow keeps its current token or gets a new one.
 */
async function readFlowFile(
  flags: Map<string, string | boolean>,
  cwd: string,
  existingToken: (flowId: string, triggerId: string) => string | undefined = () => undefined
): Promise<ZotzFlowExport> {
  let parsed: unknown
  try {
    parsed = JSON.parse(await readText(getRequiredStringFlag(flags, 'file'), cwd))
  } catch (error) {
    throw new RuntimeClientError(
      'invalid_argument',
      `The file is not JSON: ${error instanceof Error ? error.message : String(error)}`
    )
  }
  if (parsed && typeof parsed === 'object' && 'flow' in parsed) {
    const record = parsed as { flow: unknown }
    if (record.flow && typeof record.flow === 'object') {
      const flow = record.flow as Record<string, unknown>
      const flowId = typeof flow.id === 'string' ? flow.id : ''
      record.flow = fillZotzFlowWebhookTokens(
        flow,
        (triggerId) => existingToken(flowId, triggerId),
        () => randomBytes(24).toString('hex')
      )
    }
  }
  const file = ZotzFlowExportSchema.safeParse(parsed)
  if (!file.success) {
    const issue = file.error.issues[0]
    throw new RuntimeClientError(
      'invalid_argument',
      `Not a ${ZOTZ_FLOW_SCHEMA} file: ${issue?.path.join('.') || '(root)'} ${issue?.message ?? ''}`
    )
  }
  return file.data
}

async function setEnabled(
  client: RuntimeClient,
  flags: Map<string, string | boolean>,
  json: boolean,
  enabled: boolean
): Promise<void> {
  const flow = await findFlow(client, getRequiredStringFlag(flags, 'slug'))
  const { createdAt: _createdAt, updatedAt, ...draft } = flow
  const response = await client.call<ZotzFlowsSaveResult>('zotz.flows.save', {
    flow: { ...draft, enabled },
    expectedUpdatedAt: updatedAt
  })
  printResult(response, json, (result) =>
    result.saved
      ? `"${result.flow.name}" is ${enabled ? 'on' : 'off'}.`
      : result.reason === 'invalid'
        ? `The flow was not saved:\n${formatZotzFlowProblems(result.problems)}`
        : 'The flow changed meanwhile; try again.'
  )
  if (!response.result.saved) {
    process.exitCode = 1
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export const ZOTZ_FLOWS_HANDLERS: Record<string, CommandHandler> = {
  'flows list': async ({ client, json }) => {
    const response = await client.call<ZotzFlowsListResult>('zotz.flows.list', {})
    printResult(response, json, (result) => formatZotzFlowList(result.flows))
  },
  'flows run': async ({ flags, client, json }) => {
    const flow = await findFlow(client, getRequiredStringFlag(flags, 'slug'))
    const started = await client.call<ZotzFlowsRunResult>('zotz.flows.run', {
      id: flow.id,
      inputs: readInputs(flags)
    })
    if (flags.get('wait') !== true) {
      printResult(started, json, (result) => `Started:\n${formatZotzFlowRun(result.run, flow)}`)
      return
    }
    let response: { result: ZotzFlowsRunGetResult } = { result: { run: started.result.run } }
    while (response.result.run && !isFinalZotzFlowRunStatus(response.result.run.status)) {
      await sleep(WAIT_POLL_MS)
      response = await client.call<ZotzFlowsRunGetResult>('zotz.flows.runGet', {
        runId: started.result.run.id
      })
    }
    const finished = response.result.run ?? started.result.run
    printResult({ ...started, result: { run: finished } }, json, (result) =>
      formatZotzFlowRun(result.run, flow)
    )
    if (finished.status !== 'done') {
      process.exitCode = 1
    }
  },
  'flows runs': async ({ flags, client, json }) => {
    const flow = await findFlow(client, getRequiredStringFlag(flags, 'slug'))
    const response = await client.call<ZotzFlowsRunsResult>('zotz.flows.runs', {
      flowId: flow.id,
      limit: getOptionalPositiveIntegerFlag(flags, 'limit') ?? 5
    })
    printResult(response, json, (result) => formatZotzFlowRuns(result.runs, flow))
  },
  'flows export': async ({ flags, client }) => {
    const flow = await findFlow(client, getRequiredStringFlag(flags, 'slug'))
    const { createdAt: _createdAt, updatedAt: _updatedAt, ...draft } = flow
    const file: ZotzFlowExport = { schema: ZOTZ_FLOW_SCHEMA, flow: draft }
    console.log(JSON.stringify(file, null, 2))
  },
  'flows import': async ({ flags, client, cwd, json }) => {
    const { result: listed } = await client.call<ZotzFlowsListResult>('zotz.flows.list', {})
    const file = await readFlowFile(flags, cwd, (flowId, triggerId) => {
      const trigger = listed.flows
        .find((entry) => entry.id === flowId)
        ?.triggers.find((entry) => entry.id === triggerId)
      return trigger?.kind === 'webhook' ? trigger.token : undefined
    })
    const existing = listed.flows.find((entry) => entry.id === file.flow.id)
    const response = await client.call<ZotzFlowsSaveResult>('zotz.flows.save', {
      flow: file.flow,
      expectedUpdatedAt: existing?.updatedAt ?? null
    })
    printResult(response, json, (result) => {
      if (result.saved) {
        const warnings =
          result.problems.length > 0 ? `\n${formatZotzFlowProblems(result.problems)}` : ''
        return `${existing ? 'Replaced' : 'Imported'} "${result.flow.name}" (${result.flow.slug}).${warnings}`
      }
      return result.reason === 'invalid'
        ? `The flow was not saved:\n${formatZotzFlowProblems(result.problems)}`
        : 'The flow changed while importing; run the import again.'
    })
    if (!response.result.saved) {
      process.exitCode = 1
    }
  },
  'flows validate': async ({ flags, cwd, json }) => {
    const file = await readFlowFile(flags, cwd)
    const problems = validateZotzFlow(file.flow)
    const ok = !hasZotzFlowErrors(problems)
    if (json) {
      console.log(JSON.stringify({ ok, problems }, null, 2))
    } else {
      const head = ok
        ? `"${file.flow.name}" (${file.flow.slug}) is a valid flow.`
        : `"${file.flow.name}" has errors:`
      console.log(problems.length > 0 ? `${head}\n${formatZotzFlowProblems(problems)}` : head)
    }
    if (!ok) {
      process.exitCode = 1
    }
  },
  'flows schema': async () => {
    console.log(
      JSON.stringify(
        z.toJSONSchema(ZotzFlowExportSchema, { unrepresentable: 'any', io: 'input' }),
        null,
        2
      )
    )
  },
  'flows enable': async ({ flags, client, json }) => setEnabled(client, flags, json, true),
  'flows disable': async ({ flags, client, json }) => setEnabled(client, flags, json, false),
  'flows sync': async ({ client, json }) => {
    const response = await client.call<ZotzFlowsBackupSyncResult>('zotz.flows.backupSync', {})
    printResult(response, json, (result) => formatZotzFlowsBackup(result.status, result.report))
  },
  'flows restore': async ({ flags, client, json }) => {
    const ids = getRepeatedStringFlag(flags, 'slug')
    if (ids.length === 0 && flags.get('all') !== true) {
      const { result } = await client.call<ZotzFlowsBackupStatusResult>(
        'zotz.flows.backupStatus',
        {}
      )
      throw new RuntimeClientError(
        'invalid_argument',
        result.status.available.length > 0
          ? `Name the flows to restore or pass --all. In the repo and not here: ${result.status.available.map((entry) => entry.slug).join(', ')}`
          : 'Name the flows to restore or pass --all.'
      )
    }
    const response = await client.call<ZotzFlowsBackupRestoreResult>(
      'zotz.flows.backupRestore',
      ids.length > 0 ? { ids } : {}
    )
    printResult(response, json, (result) =>
      result.restored.length > 0
        ? `Restored (turned off, enable them with \`flows enable\`): ${result.restored.join(', ')}`
        : 'Nothing to restore.'
    )
  },
  'flows backup': async ({ flags, client, json }) => {
    const off = flags.get('off') === true
    const repo = getOptionalStringFlag(flags, 'repo')
    const response =
      repo || off
        ? await client.call<ZotzFlowsBackupStatusResult>('zotz.flows.backupConfigure', {
            ...(repo ? { repo } : {}),
            enabled: !off
          })
        : await client.call<ZotzFlowsBackupStatusResult>('zotz.flows.backupStatus', {})
    printResult(response, json, (result) => formatZotzFlowsBackup(result.status, null))
  }
}
