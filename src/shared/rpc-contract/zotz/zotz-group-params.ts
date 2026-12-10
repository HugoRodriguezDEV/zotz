import { z } from 'zod'

export const ZotzGroupsListParams = z.object({})

const ZotzHostGroupMember = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('self'), path: z.string().min(1).max(4096) }),
  z.object({
    kind: z.literal('external'),
    deviceId: z.string().min(1).max(128),
    path: z.string().min(1).max(4096),
    machine: z.string().max(256),
    shortName: z.string().max(64),
    title: z.string().max(512)
  })
])

export const ZotzHostGroupSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().max(200).optional(),
  order: z.number().int().optional(),
  leader: ZotzHostGroupMember.optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
  members: z.array(ZotzHostGroupMember).max(64)
})

const ZotzHostGroupTombstoneSchema = z.object({
  id: z.string().min(1).max(128),
  deletedAt: z.number()
})

export const ZotzGroupsSaveParams = z.object({
  groups: z.array(ZotzHostGroupSchema).max(200),
  deleted: z.array(ZotzHostGroupTombstoneSchema).max(500)
})

// Lenient file read: an entry that no longer parses is dropped, never the whole file.
export const ZotzHostGroupTombstoneFileSchema = ZotzHostGroupTombstoneSchema
