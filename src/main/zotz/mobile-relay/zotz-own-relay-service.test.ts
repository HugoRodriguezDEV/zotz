import { createPublicKey, verify } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { zotzOwnRelayServiceOptions } from './zotz-own-relay-service'
import { loadOrCreateZotzOwnRelayHostKey } from './zotz-own-relay-host-key'

const ORIGIN = 'https://zotz-mobile-relay.example.workers.dev'
const dirs: string[] = []

function userData(): string {
  const dir = mkdtempSync(join(tmpdir(), 'zotz-own-relay-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('Zotz own mobile relay', () => {
  it('stays off without an own origin and never targets Orca hosts', () => {
    expect(zotzOwnRelayServiceOptions(userData(), {})).toBeNull()
    expect(
      zotzOwnRelayServiceOptions(userData(), { ZOTZ_OWN_RELAY_URL: 'https://relay.onorca.dev' })
    ).toBeNull()
    expect(
      zotzOwnRelayServiceOptions(userData(), { ZOTZ_OWN_RELAY_URL: 'http://relay.example.com' })
    ).toBeNull()
  })

  it('signs the host token locally and refuses other origins', async () => {
    const dir = userData()
    const options = zotzOwnRelayServiceOptions(dir, { ZOTZ_OWN_RELAY_URL: ORIGIN })!
    expect(options.authConfig.relayDirectorUrl).toBe(ORIGIN)

    const response = await options.fetch(options.authConfig.relayTokenEndpoint, {
      method: 'POST',
      body: JSON.stringify({ relayHostId: 'AbCdEfGhIjKlMnOp' })
    })
    const { relayToken } = (await response.json()) as { relayToken: string }
    const [header, payload, signature] = relayToken.split('.')
    expect(JSON.parse(Buffer.from(payload, 'base64url').toString())).toMatchObject({
      relayHostId: 'AbCdEfGhIjKlMnOp',
      purpose: 'host-control',
      aud: 'orca-relay',
      prof: 'zotz-own-relay'
    })
    const key = loadOrCreateZotzOwnRelayHostKey(join(dir, 'zotz-own-relay', 'host-key.json'))
    expect(
      verify(
        'sha256',
        Buffer.from(`${header}.${payload}`),
        { key: createPublicKey({ key: key.publicJwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' },
        Buffer.from(signature, 'base64url')
      )
    ).toBe(true)

    await expect(
      options.fetch('https://login.onorca.dev/v1/desktop/auth/relay-token')
    ).rejects.toThrow('zotz_own_relay_origin_refused')
  })
})
