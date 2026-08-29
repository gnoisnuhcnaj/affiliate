import { eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { appSettings } from '@/db/schema'

/**
 * Key for the agent's comment caption template in `app_settings` (ADR-0012).
 * Placeholders: `{produk}` = product names joined ", ", `{link}` = the primary
 * product's effective Shopee link (resolved live per ADR-0003).
 */
export const CAPTION_TEMPLATE_KEY = 'caption_template'

/** Used when the row is missing (fresh DB, or a delete). Mirrors the migration seed. */
export const DEFAULT_CAPTION_TEMPLATE = 'Cek {produk} di sini: {link}'

/** Reads the template; falls back to the constant so the agent is never blocked. */
export async function getCaptionTemplate(db: DbConnection): Promise<string> {
  const row = (await db.select().from(appSettings).where(eq(appSettings.key, CAPTION_TEMPLATE_KEY)))[0]
  return row?.value ?? DEFAULT_CAPTION_TEMPLATE
}

/** Upserts the template (keeps one row per key). */
export async function setCaptionTemplate(db: DbConnection, value: string): Promise<void> {
  await db
    .insert(appSettings)
    .values({ key: CAPTION_TEMPLATE_KEY, value })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value },
    })
}

/** Renders the template for one Content: product names + primary link. */
export function renderCaption(template: string, productNames: string[], primaryLink: string): string {
  return template.replaceAll('{produk}', productNames.join(', ')).replaceAll('{link}', primaryLink)
}
