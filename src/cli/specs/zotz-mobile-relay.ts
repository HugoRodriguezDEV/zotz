import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli-argument-boundary'

export const ZOTZ_MOBILE_RELAY_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['mobile-relay', 'jwks'],
    summary: "Print this computer's public key for the own mobile relay (RELAY_JWKS)",
    usage: 'orca mobile-relay jwks [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: [
      'Prints only the public half; the private key stays sealed in the OS keychain.',
      'Creates the key on first use. Pipe it to wrangler secret put RELAY_JWKS (docs/zotz/guias/RELAY-MOVIL.md).'
    ],
    examples: ['orca mobile-relay jwks | npx wrangler secret put RELAY_JWKS']
  }
]
