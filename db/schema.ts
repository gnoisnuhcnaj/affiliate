import { pgTable, text, integer, primaryKey, jsonb } from 'drizzle-orm/pg-core'

const nowIso = () => new Date().toISOString()

export const collections = pgTable('collections', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  captionTemplate: text('caption_template').notNull(),
  status: text('status').notNull().default('active'), // 'active' | 'paused'
  notes: text('notes'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
})

export const photos = pgTable('photos', {
  id: text('id').primaryKey(),
  filename: text('filename').notNull(),
  affiliateLink: text('affiliate_link').notNull(), // legacy link; kept as fallback for photos without a product
  productName: text('product_name').notNull().default(''),
  brand: text('brand').notNull().default(''),
  picName: text('pic_name').notNull().default(''),
  productId: text('product_id').references(() => products.id),
  shopeeLink: text('shopee_link'), // snapshot of products.shopee_link at link time
  tiktokLink: text('tiktok_link'), // snapshot of products.tiktok_link at link time
  comment: text('comment'), // free-form note for the creative team; nullable
  uploadedAt: text('uploaded_at').notNull().$defaultFn(nowIso),
})

export const collectionPhotos = pgTable(
  'collection_photos',
  {
    collectionId: text('collection_id')
      .notNull()
      .references(() => collections.id, { onDelete: 'cascade' }),
    photoId: text('photo_id')
      .notNull()
      .references(() => photos.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
  },
  (table) => [primaryKey({ columns: [table.collectionId, table.photoId] })],
)

export const accounts = pgTable('accounts', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  dailyLimit: integer('daily_limit').notNull().default(50),
  status: text('status').notNull().default('active'), // 'active' | 'paused'
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
})

export const hunts = pgTable('hunts', {
  id: text('id').primaryKey(),
  postUrl: text('post_url').notNull().unique(),
  authorUsername: text('author_username').notNull(),
  postText: text('post_text'),
  postedAt: text('posted_at'),
  huntedAt: text('hunted_at').notNull().$defaultFn(nowIso),
  status: text('status').notNull().default('new'), // 'new' | 'used' | 'skipped'
})

export const huntMetrics = pgTable('hunt_metrics', {
  id: text('id').primaryKey(),
  huntId: text('hunt_id')
    .notNull()
    .references(() => hunts.id, { onDelete: 'cascade' }),
  likes: integer('likes').notNull().default(0),
  replies: integer('replies').notNull().default(0),
  reposts: integer('reposts').notNull().default(0),
  quotes: integer('quotes').notNull().default(0),
  measuredAt: text('measured_at').notNull().$defaultFn(nowIso),
})

export const tasks = pgTable('tasks', {
  id: text('id').primaryKey(),
  type: text('type').notNull().default('post_comment'),
  collectionId: text('collection_id')
    .notNull()
    .references(() => collections.id),
  huntId: text('hunt_id')
    .notNull()
    .unique()
    .references(() => hunts.id),
  accountId: text('account_id').references(() => accounts.id),
  status: text('status').notNull().default('pending'), // 'pending' | 'assigned' | 'done' | 'failed'
  failureReason: text('failure_reason'),
  failureScreenshot: text('failure_screenshot'), // object storage filename of the blocker screenshot
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  assignedAt: text('assigned_at'),
  completedAt: text('completed_at'),
})

export const METRIC_KEYS = ['likes', 'replies', 'reposts', 'quotes'] as const

/**
 * Snapshot of the target post, captured by the agent in the browser at the
 * moment it commented (Threads has no public API for this data). Metrics are
 * the numbers visible at that instant — intentionally not updated afterwards.
 * Null on rows reported before this field existed.
 */
export interface TargetSnapshot {
  authorUsername?: string
  postText?: string
  /** Partial by design: the agent sends whichever metrics it could read. */
  metrics?: { likes?: number; replies?: number; reposts?: number; quotes?: number }
}

export const postings = pgTable('postings', {
  id: text('id').primaryKey(),
  taskId: text('task_id')
    .notNull()
    .unique()
    .references(() => tasks.id),
  collectionId: text('collection_id')
    .notNull()
    .references(() => collections.id),
  accountId: text('account_id')
    .notNull()
    .references(() => accounts.id),
  targetPostUrl: text('target_post_url').notNull(),
  commentPermalink: text('comment_permalink').notNull(),
  captionUsed: text('caption_used').notNull(),
  postedAt: text('posted_at').notNull(),
  targetSnapshot: jsonb('target_snapshot').$type<TargetSnapshot>(),
})

export const activityLog = pgTable('activity_log', {
  id: text('id').primaryKey(),
  event: text('event').notNull(),
  detail: text('detail'), // JSON string
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
})

export const products = pgTable('products', {
  id: text('id').primaryKey(),
  brand: text('brand').notNull(),
  name: text('name').notNull(),
  photoFilename: text('photo_filename').notNull(),
  shopeeLink: text('shopee_link').notNull(),
  tiktokLink: text('tiktok_link'),
  picName: text('pic_name').notNull(),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
})
