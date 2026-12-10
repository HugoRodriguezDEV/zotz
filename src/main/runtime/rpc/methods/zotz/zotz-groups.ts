import { hostname } from 'node:os'
import { defineMethod } from '../../core'
import {
  ZotzGroupsListParams,
  ZotzGroupsSaveParams
} from '../../../../../shared/rpc-contract/zotz/zotz-group-params'
import type { ZotzGroupsListResult } from '../../../../../shared/zotz/groups/zotz-group-sync-contract'
import { getZotzGroupStore } from '../../../../zotz/groups/zotz-group-store'

export const ZOTZ_GROUPS_LIST_METHOD = defineMethod({
  name: 'zotz.groups.list',
  permission: 'workspace',
  params: ZotzGroupsListParams,
  handler: async (): Promise<ZotzGroupsListResult> => ({
    ...(await getZotzGroupStore().list()),
    hostName: hostname()
  })
})

export const ZOTZ_GROUPS_SAVE_METHOD = defineMethod({
  name: 'zotz.groups.save',
  permission: 'workspace',
  params: ZotzGroupsSaveParams,
  handler: async (params): Promise<ZotzGroupsListResult> => ({
    ...(await getZotzGroupStore().save(params)),
    hostName: hostname()
  })
})

export const ZOTZ_GROUP_METHODS = [ZOTZ_GROUPS_LIST_METHOD, ZOTZ_GROUPS_SAVE_METHOD]
