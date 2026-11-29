import { createPublicKey, verify } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { setZotzOwnRelayOrigin } from '../../../shared/zotz/zotz-network-policy'
import type { ZotzTaskSecretFile } from '../tasks/zotz-task-secret-file'
import { loadOrCreateZotzOwnRelayHostKey } from './zotz-own-relay-host-key'
import { zotzOwnRelayServiceOptions } from './zotz-own-relay-service'

const ORIGIN = 'https://zotz-mobile-relay.example.workers.dev'

function secretFile(
  sealed: string | null,
  readable = true
): Pick<ZotzTaskSecretFile, 'has' | 'read' | 'set'> {
  let stored = sealed
  return {
    has: async () => stored !== null,
    read: async () => (readable ? stored : null),
    set: async (_id: string, value: string | null) => {
      stored = value
      return true
    }
  }
}

async function relay() {
  const key = (await loadOrCreateZotzOwnRelayHostKey(secretFile(null)))!
  const report = vi.fn()
  setZotzOwnRelayOrigin(ORIGIN)
  return { key, report, options: zotzOwnRelayServiceOptions(ORIGIN, key, report) }
}

afterEach(() => {
  setZotzOwnRelayOrigin(null)
  vi.unstubAllGlobals()
})

describe('Zotz own mobile relay', () => {
  it('signs the host token locally with the sealed key', async () => {
    const { key, options } = await relay()
    expect(options.authConfig.relayDirectorUrl).toBe(ORIGIN)
    const response = await options.fetch(options.authConfig.relayTokenEndpoint, {
      method: 'POST',
      body: JSON.stringify({ relayHostId: 'AbCdEfGhIjKlMnOp' })
    })
    const { relayToken } = z.object({ relayToken: z.string() }).parse(await response.json())
    const [header, payload, signature] = relayToken.split('.')
    expect(JSON.parse(Buffer.from(payload, 'base64url').toString())).toMatchObject({
      sub: 'zotz',
      relayHostId: 'AbCdEfGhIjKlMnOp',
      purpose: 'host-control',
      aud: 'orca-relay'
    })
    expect(
      verify(
        'sha256',
        Buffer.from(`${header}.${payload}`),
        { key: createPublicKey({ key: key.publicJwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' },
        Buffer.from(signature, 'base64url')
      )
    ).toBe(true)
  })

  it('keeps a sealed key it cannot open instead of minting a new one', async () => {
    const sealed = secretFile('{"sealed":true}', false)
    expect(await loadOrCreateZotzOwnRelayHostKey(sealed)).toBeNull()
    expect(await sealed.has('host-key')).toBe(true)
  })

  it('reaches only the configured origin, and nothing once the setting is off', async () => {
    const { options } = await relay()
    const upstream = vi.fn(async () => new Response(null, { status: 404 }))
    vi.stubGlobal('fetch', upstream)
    await expect(
      options.fetch('https://login.onorca.dev/v1/desktop/auth/relay-token')
    ).rejects.toThrow('zotz_own_relay_origin_refused')
    await expect(options.fetch('https://relay.example.com/v1/assign')).rejects.toThrow(
      'zotz_own_relay_origin_refused'
    )
    expect((await options.fetch(`${ORIGIN}/v1/regions`)).status).toBe(404)
    setZotzOwnRelayOrigin(null)
    await expect(options.fetch(`${ORIGIN}/v1/regions`)).rejects.toThrow(
      'zotz_own_relay_origin_refused'
    )
    expect(upstream).toHaveBeenCalledTimes(1)
  })

  it('refuses an assignment to a cell on another origin and reports a refused key', async () => {
    const { options, report } = await relay()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ v: 1, cellUrl: 'https://evil.example.com', assignmentEpoch: 1 })
      )
    )
    expect((await options.fetch(`${ORIGIN}/v1/assign`, { method: 'POST' })).status).toBe(502)
    expect(report).toHaveBeenLastCalledWith('cell_origin_mismatch')

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 401 }))
    )
    expect((await options.fetch(`${ORIGIN}/v1/assign`, { method: 'POST' })).status).toBe(401)
    expect(report).toHaveBeenLastCalledWith('key_refused')

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ v: 1, cellUrl: ORIGIN, assignmentEpoch: 1 }))
    )
    expect((await options.fetch(`${ORIGIN}/v1/assign`, { method: 'POST' })).status).toBe(200)
    expect(report).toHaveBeenLastCalledWith(null)
  })
})
