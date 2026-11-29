// One-user director for Zotz's own relay: the `/v1/assign` (desktop) and `/v1/resolve` (phone)
// contract of cloud/apps/relay, answered from relay-edge's own objects. There is one cell (this
// Worker), so a host always lands here; the director only pushes the signed assignment the edge
// requires and checks phone credentials through the edge's `/__admin/verify`.
import { SignJWT } from 'jose'
import { ASSIGNMENT_LIMITS } from '../../../packages/relay-contract/src/assignment-invariants'
import { AssignmentRequestSchema, ResolveRequestSchema } from '../../../packages/relay-contract/src/director-messages'
import { ADMIN_AUDIENCE, ADMIN_PURPOSE, type AdminOp } from '../../relay-edge/src/admin'
import { edgeConfig, type Env } from '../../relay-edge/src/env'
import { readBearer, verifyRelayJwt } from '../../relay-edge/src/jwt'

// Epochs move only when the edge refuses ours (another account on this host's object).
const FIRST_EPOCH = 1
const ASSIGN_ATTEMPTS = 3
const MAX_BODY_BYTES = 4 * 1024
const RETRY_AFTER_S = '5'
const LEASE_AUDIENCE = 'zotz-mobile-relay-lease'

/** The edge Worker's own handler: admin calls never leave the isolate. */
export type EdgeFetch = (request: Request) => Promise<Response>

type EdgeAnswer = { outcome?: unknown; assignmentEpoch?: unknown; userId?: unknown }

function json(body: unknown, status = 200, retryAfter?: string): Response {
  return Response.json(body, { status, headers: retryAfter ? { 'retry-after': retryAfter } : undefined })
}

async function sha256B64url(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))
  let binary = ''
  for (const byte of digest) { binary += String.fromCharCode(byte) }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function signingKey(env: Env): Uint8Array {
  return new TextEncoder().encode(env.ADMIN_SIGNING_KEY ?? '')
}

// Same token relay-edge's admin.ts verifies: op, exact body hash and a single-use jti.
async function adminCall(env: Env, edge: EdgeFetch, origin: string, op: AdminOp, body: unknown): Promise<{ status: number; answer: EdgeAnswer }> {
  const raw = JSON.stringify(body)
  const token = await new SignJWT({ purpose: ADMIN_PURPOSE, op, bodySha256: await sha256B64url(raw), jti: crypto.randomUUID() })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(env.ADMIN_ISSUER ?? '')
    .setAudience(ADMIN_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime('60s')
    .sign(signingKey(env))
  const response = await edge(
    new Request(`${origin}/__admin/${op}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'content-length': String(new TextEncoder().encode(raw).byteLength)
      },
      body: raw
    })
  )
  return { status: response.status, answer: ((await response.json().catch(() => ({}))) ?? {}) as EdgeAnswer }
}

async function readJson(request: Request): Promise<unknown> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) { return undefined }
  const raw = await request.text()
  if (raw.length > MAX_BODY_BYTES) { return undefined }
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return null
  }
}

async function assign(request: Request, env: Env, edge: EdgeFetch, origin: string): Promise<Response> {
  const bearer = readBearer(request.headers.get('authorization'))
  if (!bearer) { return json({ error: 'invalid_token' }, 401) }
  const verified = await verifyRelayJwt(env, bearer)
  if (!verified.ok) {
    return verified.reason === 'keys_unavailable'
      ? json({ error: 'assignment_temporarily_unavailable' }, 503, RETRY_AFTER_S)
      : json({ error: 'invalid_token' }, 401)
  }
  const raw = await readJson(request)
  if (raw === undefined) { return json({ error: 'request_too_large' }, 413) }
  // Region fields are accepted and ignored: there is one cell.
  const body = AssignmentRequestSchema.safeParse(raw)
  if (!body.success) { return json({ error: 'invalid_request' }, 400) }
  const { claims } = verified
  if (body.data.relayHostId !== claims.relayHostId) { return json({ error: 'host_identity_mismatch' }, 403) }
  const cellId = edgeConfig(env).cellId
  let epoch = FIRST_EPOCH
  for (let attempt = 0; attempt < ASSIGN_ATTEMPTS; attempt++) {
    const { status, answer } = await adminCall(env, edge, origin, 'assign', {
      userId: claims.userId,
      relayHostId: claims.relayHostId,
      cellId,
      assignmentEpoch: epoch
    })
    const current = typeof answer.assignmentEpoch === 'number' ? answer.assignmentEpoch : null
    if (status === 200 && current !== null) {
      const lease = await new SignJWT({ purpose: 'cell-assignment', cellId, cellUrl: origin, assignmentEpoch: current, relayHostId: claims.relayHostId })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuer(env.ADMIN_ISSUER ?? '')
        .setAudience(LEASE_AUDIENCE)
        .setSubject(claims.userId)
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(signingKey(env))
      return json({ v: 1, cellUrl: origin, assignmentEpoch: current, lease })
    }
    if (status !== 409 || current === null) { break }
    // stale: the edge holds a newer epoch for this account; conflict: another account holds it.
    epoch = answer.outcome === 'stale' ? current : current + 1
  }
  return json({ error: 'assignment_temporarily_unavailable' }, 503, RETRY_AFTER_S)
}

async function resolve(request: Request, env: Env, edge: EdgeFetch, origin: string): Promise<Response> {
  const raw = await readJson(request)
  if (raw === undefined) { return json({ error: 'request_too_large' }, 413) }
  const body = ResolveRequestSchema.safeParse(raw)
  if (!body.success) { return json({ error: 'invalid_request' }, 400) }
  const { status, answer } = await adminCall(env, edge, origin, 'verify', {
    relayHostId: body.data.relayHostId,
    kind: 'resume',
    tokenHash: await sha256B64url(body.data.resumeToken)
  })
  if (status !== 200) { return json({ error: 'resolve_temporarily_unavailable' }, 503, RETRY_AFTER_S) }
  if (answer.outcome !== 'verified' || typeof answer.assignmentEpoch !== 'number') {
    return json({ error: 'invalid_credential' }, 401)
  }
  return json({
    v: 1,
    cellUrl: origin,
    assignmentEpoch: answer.assignmentEpoch,
    leaseExpiresAt: Date.now() + ASSIGNMENT_LIMITS.activityLeaseMs
  })
}

/** Answers the director routes; null for every other path (the edge's). */
export async function handleDirector(request: Request, env: Env, edge: EdgeFetch): Promise<Response | null> {
  const url = new URL(request.url)
  const route = url.pathname === '/v1/assign' ? assign : url.pathname === '/v1/resolve' ? resolve : null
  if (!route) { return null }
  if (request.method !== 'POST') { return json({ error: 'method_not_allowed' }, 405) }
  if (url.search) { return json({ error: 'invalid_request' }, 400) }
  // The cell is this Worker, so its URL is the origin the client dialled.
  return await route(request, env, edge, url.origin)
}
