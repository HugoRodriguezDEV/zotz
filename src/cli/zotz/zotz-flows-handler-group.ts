import type { HandlerGroup } from '../dispatch/handler-group-manifest'

export const ZOTZ_FLOWS_HANDLER_GROUP: HandlerGroup = {
  name: 'zotz-flows',
  keys: [
    'flows list',
    'flows run',
    'flows runs',
    'flows export',
    'flows import',
    'flows validate',
    'flows schema',
    'flows enable',
    'flows disable',
    'flows backup',
    'flows sync',
    'flows restore'
  ],
  load: async () => (await import('./zotz-flows.js')).ZOTZ_FLOWS_HANDLERS
}
