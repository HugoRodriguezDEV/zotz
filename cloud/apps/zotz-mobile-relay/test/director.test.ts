import { createHash, randomBytes } from 'node:crypto'
import { SignJWT, exportJWK, generateKeyPair } from 'jose'
import { describe, expect, it } from 'vitest'
import { AssignmentResponseSchema } from '../../../packages/relay-contract/src/director-messages'
import { verifyAdminRequest, type AdminOp } from '../../relay-edge/src/admin'
import type { Env } from '../../relay-edge/src/env'
import { handleDirector } from '../src/director'

const ORIGIN = 'https://relay.zotz.test'
const HOST = 'AbCdEfGhIjKlMnOp'
const owner = await generateKeyPair('ES256')
const stranger = await generateKeyPair('ES256')

const env = {
  EDGE_BACKEND: 'object',
  EDGE_CELL_ID: 'edge',
  ADMIN_SIGNING_KEY: randomBytes(36).toString('base64url'),
  ADMIN_ISSUER: 'zotz-test-director',
  ADMIN_REQUIRE_JTI: '1',
  RELAY_JWKS: JSON.stringify({ keys: [{ ...(await exportJWK(owner.publicKey)), kid: 'owner', alg: 'ES256' }] }),
  RELAY_JWT_AUDIENCE: 'orca-relay',
  PING_INTERVAL_MS: '30000',
  SILENCE_TIMEOUT_MS: '75000',
  ORPHAN_GRACE_MS: '30000'
} as unknown as Env

async function hostJwt(key: CryptoKey, relayHostId = HOST): Promise<string> {
  return new SignJWT({ prof: 'zotz', relayHostId, purpose: 'host-control' })
    .setProtectedHeader({ alg: 'ES256', kid: 'owner' })
    .setSubject('zotz-owner')
    .setAudience('orca-relay')
    .setExpirationTime('10m')
    .sign(key)
}

// Stands in for relay-edge's handler: the real admin verifier, then scripted answers.
function fakeEdge(answers: Array<{ status: number; body: unknown }>) {
  const calls: Array<{ op: AdminOp; body: unknown }> = []
  const edge = async (request: Request) => {
    const op = new URL(request.url).pathname.split('/').pop() as AdminOp
    const verified = await verifyAdminRequest(env, request, op)
    if (!verified) { return new Response(null, { status: 401 }) }
    calls.push({ op, body: verified.body })
    const next = answers.shift() ?? { status: 500, body: {} }
    return Response.json(next.body, { status: next.status })
  }
  return { edge, calls }
}

function post(path: string, body: unknown, token?: string): Request {
  return new Request(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body)
  })
}

describe('zotz mobile relay director', () => {
  it('assigns a JWKS host to this cell through a signed edge push', async () => {
    const { edge, calls } = fakeEdge([{ status: 200, body: { outcome: 'applied', assignmentEpoch: 1 } }])
    const response = await handleDirector(post('/v1/assign', { v: 1, relayHostId: HOST, reconnect: true }, await hostJwt(owner.privateKey)), env, edge)
    expect(response?.status).toBe(200)
    const body = AssignmentResponseSchema.parse(await response!.json())
    expect(body).toMatchObject({ cellUrl: ORIGIN, assignmentEpoch: 1 })
    expect(calls).toEqual([{ op: 'assign', body: { userId: 'zotz-owner', relayHostId: HOST, cellId: 'edge', assignmentEpoch: 1 } }])
  })

  it('refuses hosts outside the JWKS and tokens for another host', async () => {
    const { edge, calls } = fakeEdge([])
    const unknown = await handleDirector(post('/v1/assign', { v: 1, relayHostId: HOST }, await hostJwt(stranger.privateKey)), env, edge)
    expect(unknown?.status).toBe(401)
    const missing = await handleDirector(post('/v1/assign', { v: 1, relayHostId: HOST }), env, edge)
    expect(missing?.status).toBe(401)
    const otherHost = await handleDirector(post('/v1/assign', { v: 1, relayHostId: 'zzzzzzzzzzzzzzzz' }, await hostJwt(owner.privateKey)), env, edge)
    expect(otherHost?.status).toBe(403)
    expect(calls).toEqual([])
  })

  it('mints above an epoch held by another account', async () => {
    const { edge, calls } = fakeEdge([
      { status: 409, body: { outcome: 'conflict', assignmentEpoch: 1 } },
      { status: 200, body: { outcome: 'applied', assignmentEpoch: 2 } }
    ])
    const response = await handleDirector(post('/v1/assign', { v: 1, relayHostId: HOST }, await hostJwt(owner.privateKey)), env, edge)
    expect(await response?.json()).toMatchObject({ assignmentEpoch: 2 })
    expect(calls.map((call) => (call.body as { assignmentEpoch: number }).assignmentEpoch)).toEqual([1, 2])
  })

  it('resolves a phone resume token by its hash on the edge', async () => {
    const resumeToken = 'r'.repeat(43)
    const { edge, calls } = fakeEdge([
      { status: 200, body: { outcome: 'verified', userId: 'zotz-owner', relayDeviceId: 'phone', assignmentEpoch: 1 } },
      { status: 200, body: { outcome: 'none' } }
    ])
    const ok = await handleDirector(post('/v1/resolve', { v: 1, relayHostId: HOST, resumeToken }), env, edge)
    expect(await ok?.json()).toMatchObject({ v: 1, cellUrl: ORIGIN, assignmentEpoch: 1 })
    expect(calls[0]).toEqual({
      op: 'verify',
      body: { relayHostId: HOST, kind: 'resume', tokenHash: createHash('sha256').update(resumeToken).digest('base64url') }
    })
    const refused = await handleDirector(post('/v1/resolve', { v: 1, relayHostId: HOST, resumeToken }), env, edge)
    expect(refused?.status).toBe(401)
  })
})
