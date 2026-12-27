import 'server-only'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { desc, ilike, inArray, or } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { contentProducts, contents, products } from '@/db/schema'
import { listWebsiteAccess } from '@/lib/agent-website-access'
import { listAccounts } from '@/lib/api-accounts'
import { affiliateLinksByProduct } from '@/lib/api-products'
import { listUnggahans } from '@/lib/api-unggahan'
import { dispatchTool, MCP_TOOLS } from '@/lib/mcp-tools'
import type { NativeLocalToolHandler } from './native-server'

const listSchema = z.strictObject({
  search: z.string().trim().max(100).optional(),
  limit: z.number().int().min(1).max(100).default(30),
})
type ListInput = z.infer<typeof listSchema>

const LIST_INPUT: Tool['inputSchema'] = {
  type: 'object',
  properties: {
    search: { type: 'string', maxLength: 100, description: 'Optional text to look for.' },
    limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Default 30, newest first.' },
  },
  additionalProperties: false,
}
/** `%` and `_` are ordinary characters in a product name. */
const like = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`
const includes = (search: string | undefined, ...values: (string | null | undefined)[]) =>
  !search || values.some((value) => value?.toLowerCase().includes(search.toLowerCase()))

const READERS: Record<string, { description: string; read(db: DbConnection, input: ListInput): Promise<unknown[]> }> = {
  livou_list_content: {
    description: 'Read the content library: code, type, account and linked products. Search by content code or account.',
    async read(db, { search, limit }) {
      const rows = await db
        .select({
          id: contents.id,
          contentCode: contents.contentCode,
          type: contents.jenis,
          account: contents.accountUsername,
          uploadedAt: contents.uploadedAt,
        })
        .from(contents)
        .where(search ? or(ilike(contents.contentCode, like(search)), ilike(contents.accountUsername, like(search))) : undefined)
        .orderBy(desc(contents.uploadedAt))
        .limit(limit)
      if (rows.length === 0) return []
      const linked = await db
        .select({ contentId: contentProducts.contentId, name: contentProducts.productName, brand: contentProducts.brand })
        .from(contentProducts)
        .where(inArray(contentProducts.contentId, rows.map((row) => row.id)))
      return rows.map(({ id, ...row }) => ({
        ...row,
        products: linked.filter((item) => item.contentId === id).map(({ name, brand }) => ({ name, brand })),
      }))
    },
  },
  livou_list_products: {
    description: 'Read the product catalog with direct and affiliate links. Search by brand or product name.',
    async read(db, { search, limit }) {
      const rows = await db
        .select({
          id: products.id,
          brand: products.brand,
          name: products.name,
          shopeeLink: products.shopeeLink,
          tiktokLink: products.tiktokLink,
        })
        .from(products)
        .where(search ? or(ilike(products.brand, like(search)), ilike(products.name, like(search))) : undefined)
        .orderBy(desc(products.createdAt))
        .limit(limit)
      const affiliate = await affiliateLinksByProduct(db, rows.map((row) => row.id))
      return rows.map((row) => ({ ...row, affiliateLinks: affiliate.get(row.id) ?? {} }))
    },
  },
  livou_list_accounts: {
    description: 'Read the registered social media accounts and whether each is ready to publish. Never contains passwords.',
    async read(db, { search, limit }) {
      return (await listAccounts(db))
        .filter((account) => !account.archivedAt && includes(search, account.username, account.platform, account.groupName))
        .slice(0, limit)
        .map((account) => ({
          platform: account.platform,
          username: account.username,
          group: account.groupName ?? null,
          status: account.status,
          pic: account.pic,
          tiktokCart: account.tiktokCartStatus,
          phone: account.deviceSlot ?? null,
        }))
    },
  },
  livou_list_uploads: {
    description: 'Read published posts with their link and latest numbers. Search by content code, account or platform.',
    async read(db, { search, limit }) {
      return (await listUnggahans(db))
        .filter((upload) => includes(search, upload.contentCode, upload.accountName, upload.platform))
        .slice(0, limit)
        .map((upload) => ({
          contentCode: upload.contentCode,
          platform: upload.platform,
          account: upload.accountName,
          link: upload.linkUpload,
          uploadedAt: upload.uploadedAt,
          products: upload.products.map((product) => product.name),
          metrics: upload.latestMetrics,
          measuredAt: upload.latestMeasuredAt,
        }))
    },
  },
}

/** Tools that already exist for the office agent and do the same here. */
const SHARED_TOOLS = MCP_TOOLS.filter((tool) => ['listUnggahanMetricsQueue', 'reportUnggahanMetrics'].includes(tool.name))

const text = (value: string, isError = false): CallToolResult => ({
  content: [{ type: 'text', text: value }],
  ...(isError ? { isError: true } : {}),
})

/** Website data on the same connection that moves the phones (ADR-0105). */
export function createNativeWebsiteMcpTools(options: {
  appDb: DbConnection
}): NativeLocalToolHandler<{ delegationId: string }> {
  return {
    definitions: [
      ...Object.entries(READERS).map(([name, { description }]): Tool => ({
        name,
        description,
        inputSchema: LIST_INPUT,
        annotations: { readOnlyHint: true },
      })),
      ...(SHARED_TOOLS as unknown as Tool[]),
    ],
    async call(name, args, principal) {
      const reader = Object.hasOwn(READERS, name) ? READERS[name] : null
      if (!reader && !SHARED_TOOLS.some((tool) => tool.name === name)) return null
      if (!(await listWebsiteAccess(options.appDb)).has(principal.delegationId)) {
        return text(
          'Website data is switched off for this connection. The owner can switch on "Data website" under Account > Agent AI.',
          true,
        )
      }
      if (!reader) {
        const result = await dispatchTool(options.appDb, name, args)
        return text(result.text, result.isError)
      }
      const input = listSchema.safeParse(args)
      if (!input.success) return text('Use only search (text) and limit (1-100).', true)
      return text(JSON.stringify(await reader.read(options.appDb, input.data)))
    },
  }
}
