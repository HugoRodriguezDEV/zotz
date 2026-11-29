// Zotz mobile relay Worker: relay-edge unchanged (cell routes, admin routes, Durable Objects) with
// the one-user director in front of it.
import edge, { HostRelay, SpliceRelay } from '../../relay-edge/src/index'
import type { Env } from '../../relay-edge/src/env'
import { handleDirector } from './director'

export { HostRelay, SpliceRelay }

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const director = await handleDirector(request, env, (admin) => edge.fetch(admin, env))
    return director ?? (await edge.fetch(request, env))
  }
} satisfies ExportedHandler<Env>
