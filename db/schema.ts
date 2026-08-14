import { sqliteTable, text, integer, primaryKey } from 'drizzle-orm/sqlite-core'

const nowIso = () => new Date().toISOString()

export const collections = sqliteTable('collections', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  captionTemplate: text('caption_template').notNull(),
  affiliateLink: text('affiliate_link').notNull(),
  status: text('status').notNull().default('active'), // 'active' | 'paused'
  notes: text('notes'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
})

export const photos = sqliteTable('photos', {
  id: text('id').primaryKey(),
  // Transitional: legacy columns, nullable during gallery migration (dropped in a later migration)
  collectionId: text('collection_id').references(() => collections.id, { onDelete: 'cascade' }),
  position: integer('position'),
  filename: text('filename').notNull(),
  affiliateLink: text('affiliate_link').notNull().default(''),
  uploadedAt: text('uploaded_at').notNull().$defaultFn(nowIso),
})

export const collectionPhotos = sqliteTable(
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

export const accounts = sqliteTable('accounts', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  dailyLimit: integer('daily_limit').notNull().default(50),
  status: text('status').notNull().default('active'), // 'active' | 'paused'
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
})

export const hunts = sqliteTable('hunts', {
  id: text('id').primaryKey(),
  postUrl: text('post_url').notNull().unique(),
  authorUsername: text('author_username').notNull(),
  postText: text('post_text'),
  postedAt: text('posted_at'),
  huntedAt: text('hunted_at').notNull().$defaultFn(nowIso),
  status: text('status').notNull().default('new'), // 'new' | 'used' | 'skipped'
})

export const huntMetrics = sqliteTable('hunt_metrics', {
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

export const tasks = sqliteTable('tasks', {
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
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  assignedAt: text('assigned_at'),
  completedAt: text('completed_at'),
})

export const postings = sqliteTable('postings', {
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
})

export const activityLog = sqliteTable('activity_log', {
  id: text('id').primaryKey(),
  event: text('event').notNull(),
  detail: text('detail'), // JSON string
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
})
