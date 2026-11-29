// End to end through this Worker's director and relay-edge's real objects, with the SHIPPED
// desktop control client and phone-like sockets (relay-edge's own harness). No fakes.
//   Local workerd:   npx tsx test/e2e.ts
//   Deployed Worker: E2E_URL=https://<worker> E2E_HOST_KEY_FILE=<private JWK listed in RELAY_JWKS> \
//                    E2E_ADMIN_KEY_FILE=<ADMIN_SIGNING_KEY> npx tsx test/e2e.ts
import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SignJWT, calculateJwkThumbprint, exportJWK, generateKeyPair, importJWK, type JWK } from 'jose'
import WebSocket from 'ws'
import { ResolveResponseSchema } from '../../../packages/relay-contract/src/director-messages'

const PORT = 8790
const REMOTE = process.env.E2E_URL?.replace(/\/$/, '')
const ORIGIN = REMOTE ?? `http://127.0.0.1:${PORT}`
// The harness reads these when imported: its sockets and admin calls go to this Worker.
process.env.MVP_URL = ORIGIN
process.env.MVP_ISSUER = 'zotz-mobile-relay-director'
if (process.env.E2E_ADMIN_KEY_FILE) { process.env.MVP_KEY_FILE = process.env.E2E_ADMIN_KEY_FILE }
const harness = await import('../../relay-edge/test/harness-mvp-object')
const { USER, WS_ORIGIN, SIGNING_KEY, adminCall, b64url, control, newHost, phoneOutcome, record, results, sha, sleep } = harness

type HostKey = { kid: string; privateKey: CryptoKey | Uint8Array; publicJwk: JWK }

async function hostKey(privateJwk?: JWK): Promise<HostKey> {
  if (privateJwk) {
    const { kty, crv, x, y } = privateJwk
    const publicJwk = { kty, crv, x, y }
    return { kid: await calculateJwkThumbprint(publicJwk), privateKey: await importJWK(privateJwk, 'ES256'), publicJwk }
  }
  const pair = await generateKeyPair('ES256', { extractable: true })
  const publicJwk = await exportJWK(pair.publicKey)
  return { kid: await calculateJwkThumbprint(publicJwk), privateKey: pair.privateKey, publicJwk }
}

// What the desktop signs (src/main/zotz/mobile-relay/zotz-own-relay-host-key.ts); the harness's
// control client proves the same identity.
function hostJwt(key: HostKey, relayHostId: string): Promise<string> {
  return new SignJWT({ purpose: 'host-control', prof: `prof-${USER}`, relayHostId })
    .setProtectedHeader({ alg: 'ES256', kid: key.kid })
    .setSubject(USER)
    .setAudience('orca-relay')
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(key.privateKey)
}

async function post(path: string, body: unknown, token?: string): Promise<{ status: number; json: Record<string, unknown> | null }> {
  const response = await fetch(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body)
  })
  const text = await response.text()
  return { status: response.status, json: text ? (JSON.parse(text) as Record<string, unknown>) : null }
}

async function upgradeStatus(token: string): Promise<number> {
  const ws = new WebSocket(`${WS_ORIGIN}/v1/host/control`, { headers: { authorization: `Bearer ${token}` } })
  ws.on('error', () => {})
  return await new Promise<number>((resolve) => {
    ws.on('unexpected-response', (_request, response) => resolve(response.statusCode ?? 0))
    ws.on('open', () => {
      ws.close()
      resolve(101)
    })
  })
}

// A resolve answer must point the phone back at this Worker (canonical https only when deployed).
function resolvesHere(answer: { status: number; json: Record<string, unknown> | null }, epoch: number): boolean {
  const shapeOk = REMOTE ? ResolveResponseSchema.safeParse(answer.json).success : true
  return answer.status === 200 && shapeOk && answer.json?.cellUrl === ORIGIN && answer.json?.assignmentEpoch === epoch
}

async function run(owner: HostKey): Promise<void> {
  const host = newHost()
  const id = host.relayHostId
  const stranger = await hostKey()

  // A desktop whose key is not in RELAY_JWKS gets nothing: no assignment, no control socket.
  const strangerJwt = await hostJwt(stranger, id)
  const refusedAssign = await post('/v1/assign', { v: 1, relayHostId: id }, strangerJwt)
  const refusedUpgrade = await upgradeStatus(strangerJwt)
  record('unknown host key: /v1/assign 401 and control upgrade 401', refusedAssign.status === 401 && refusedUpgrade === 401, `${refusedAssign.status}/${refusedUpgrade}`)
  const neverAssigned = await post('/v1/resolve', { v: 1, relayHostId: id, resumeToken: b64url(randomBytes(32)) })
  record('phone resolve for a host nobody assigned: 401', neverAssigned.status === 401, `${neverAssigned.status}`)

  const first = await post('/v1/assign', { v: 1, relayHostId: id }, await hostJwt(owner, id))
  const epoch = typeof first.json?.assignmentEpoch === 'number' ? first.json.assignmentEpoch : -1
  record('owner key: /v1/assign 200 on this Worker', first.status === 200 && first.json?.cellUrl === ORIGIN && epoch >= 1, JSON.stringify(first.json))
  const desktop = control(host, await hostJwt(owner, id), epoch)
  const ack = await desktop.client.connect()
  desktop.attach(ack.generation)
  record('shipped control client: hello accepted at the director epoch', ack.generation >= 1, `generation=${ack.generation}`)

  // Pairing as the QR does it: invite phone, then the desktop installs the phone's resume token.
  const invite = await desktop.client.createInvite('phone-e2e')
  const invitePhone = await phoneOutcome(id, invite.inviteToken)
  const basisConnId = desktop.events.opens.at(-1)?.connId ?? ''
  const resumeToken = b64url(randomBytes(32))
  const installed = await desktop.client
    .installCredential({ reqId: 'install-e2e', relayDeviceId: 'phone-e2e', newResumeTokenHash: sha(resumeToken), authorization: { mode: 'relay-basis', basisConnId } })
    .catch((error: Error) => error)
  invitePhone.ws.close()
  record('pairing: invite phone admitted, resume credential installed', invitePhone.state.hello?.credentialKind === 'invite' && !(installed instanceof Error), installed instanceof Error ? installed.message : 'ok')

  const resolved = await post('/v1/resolve', { v: 1, relayHostId: id, resumeToken })
  record('/v1/resolve with the real resume token points back here', resolvesHere(resolved, epoch), JSON.stringify(resolved.json))
  const bogus = await post('/v1/resolve', { v: 1, relayHostId: id, resumeToken: b64url(randomBytes(32)) })
  record('/v1/resolve with an unknown token: 401', bogus.status === 401, `${bogus.status}`)
  const resumed = await phoneOutcome(id, resumeToken)
  record('phone reconnects with its resume token', resumed.state.hello?.credentialKind === 'resume', JSON.stringify(resumed.state.hello))
  resumed.ws.close()

  // Desktop restart: the control socket drops; a fresh process asks the director again.
  desktop.client.closeNow()
  await sleep(800)
  const again = await post('/v1/assign', { v: 1, relayHostId: id, reconnect: true }, await hostJwt(owner, id))
  record('after a desktop restart: /v1/assign keeps the same epoch', again.status === 200 && again.json?.assignmentEpoch === epoch, JSON.stringify(again.json))
  const restarted = control(host, await hostJwt(owner, id), epoch)
  const ack2 = await restarted.client.connect().catch((error: Error) => error)
  if (!(ack2 instanceof Error)) { restarted.attach(ack2.generation) }
  record('after a desktop restart: control hello accepted', !(ack2 instanceof Error), ack2 instanceof Error ? ack2.message : `generation=${ack2.generation}`)
  const resolvedAgain = await post('/v1/resolve', { v: 1, relayHostId: id, resumeToken })
  const phoneAgain = await phoneOutcome(id, resumeToken)
  record('after a desktop restart: the paired phone resolves and reconnects without re-pairing', resolvesHere(resolvedAgain, epoch) && phoneAgain.state.hello?.credentialKind === 'resume', JSON.stringify(phoneAgain.state.hello))
  phoneAgain.ws.close()

  // Leave nothing behind on a deployed Worker: revoke, disconnect, erase the test host.
  await restarted.client.revokeDevice('phone-e2e').catch(() => undefined)
  restarted.client.closeNow()
  await sleep(800)
  const erased = await adminCall('erase', { userId: USER, relayHostId: id })
  record('cleanup: test host erased', erased.json?.outcome === 'erased', `${erased.status}:${JSON.stringify(erased.json)}`)
}

async function main(): Promise<void> {
  if (REMOTE) {
    const file = process.env.E2E_HOST_KEY_FILE
    if (!file || !process.env.E2E_ADMIN_KEY_FILE) { throw new Error('E2E_HOST_KEY_FILE and E2E_ADMIN_KEY_FILE are required with E2E_URL') }
    await run(await hostKey(JSON.parse(readFileSync(file, 'utf8')) as JWK))
  } else {
    const owner = await hostKey()
    const appDir = new URL('..', import.meta.url).pathname
    writeFileSync(
      join(appDir, '.dev.vars'),
      [`ADMIN_SIGNING_KEY=${SIGNING_KEY}`, `RELAY_JWKS='${JSON.stringify({ keys: [{ ...owner.publicJwk, kid: owner.kid, alg: 'ES256', use: 'sig' }] })}'`].join('\n')
    )
    const stateDir = mkdtempSync(join(tmpdir(), 'zotz-mobile-relay-e2e-'))
    const dev: ChildProcess = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', stateDir], { cwd: appDir, stdio: ['ignore', 'pipe', 'pipe'] })
    let devLog = ''
    dev.stdout?.on('data', (chunk) => (devLog += chunk))
    dev.stderr?.on('data', (chunk) => (devLog += chunk))
    try {
      for (let i = 0; ; i++) {
        try {
          if ((await fetch(`${ORIGIN}/health`)).ok) { break }
        } catch {}
        if (i > 120) { throw new Error(`wrangler dev did not start:\n${devLog}`) }
        await sleep(500)
      }
      await run(owner)
    } catch (error) {
      console.error(error)
      console.error(devLog.split('\n').filter((line) => /error|exception/i.test(line)).slice(-20).join('\n'))
      process.exitCode = 1
    } finally {
      dev.kill('SIGINT')
      await sleep(500)
      rmSync(stateDir, { recursive: true, force: true })
      rmSync(join(appDir, '.dev.vars'), { force: true })
    }
  }
  const failed = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} passed (${ORIGIN})`)
  if (failed.length) { process.exitCode = 1 }
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => setTimeout(() => process.exit(), 100))
