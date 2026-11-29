import type { CommandHandler } from '../dispatch/dispatch'
import { RuntimeClientError } from '../runtime/connection/types'

type JwksResult = { jwks: { keys: JsonWebKey[] } | null }

export const ZOTZ_MOBILE_RELAY_HANDLERS: Record<string, CommandHandler> = {
  'mobile-relay jwks': async ({ client }) => {
    const response = await client.call<JwksResult>('zotz.mobileRelay.jwks', {})
    if (!response.result.jwks) {
      throw new RuntimeClientError(
        'runtime_error',
        "This system can't encrypt the relay key, so Zotz didn't create one."
      )
    }
    // Plain JSON either way: the output goes straight into `wrangler secret put RELAY_JWKS`.
    console.log(JSON.stringify(response.result.jwks))
  }
}
