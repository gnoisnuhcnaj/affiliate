import { sql } from 'drizzle-orm'
import {
  type AnyPgColumn,
  boolean,
  bigserial,
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  pgSchema,
  pgPolicy,
  foreignKey,
  primaryKey,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core'

const nowIso = () => new Date().toISOString()

export const TEAM_MEMBER_TYPES = ['human', 'agent'] as const
export type TeamMemberType = (typeof TEAM_MEMBER_TYPES)[number]

/** Permission axis for human members (distinct from `type`) — see ADR-0010. */
export const STAFF_ROLES = ['admin', 'editor', 'viewer'] as const
export type StaffRole = (typeof STAFF_ROLES)[number]

export const ACCOUNT_LEVELS = ['user', 'admin'] as const
export type OperationalAccountLevel = (typeof ACCOUNT_LEVELS)[number]
export function isOperationalAccountLevel(value: unknown): value is OperationalAccountLevel {
  return (ACCOUNT_LEVELS as readonly unknown[]).includes(value)
}

/**
 * People who run operations — humans execute content production & uploads;
 * agents are named automation identities (e.g. Hermes). Agents exist here so
 * "operated by agent" markings can point at a real name.
 */
export const teamMembers = pgTable('team_members', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  firstName: text('first_name'),
  lastName: text('last_name'),
  type: text('type').notNull().default('human'), // 'human' | 'agent' (was 'staff' — 2026-08-26 rename)
  status: text('status').notNull().default('active'), // 'active' | 'inactive'
  notes: text('notes'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  /** Login handle, normalized lowercase. NULL = no login (legacy rows, agents). */
  username: text('username').unique(),
  /** scrypt hash (lib/staff-auth.ts format). NULL = password login disabled. */
  passwordHash: text('password_hash'),
  role: text('role').notNull().default('viewer'), // STAFF_ROLES
  /** Operational page-access level; null derives from legacy role and permission data. */
  accountLevel: text('account_level').$type<OperationalAccountLevel>(),
  /** Dashboard pages this member may open (legacy compatibility; NULL = all pages). */
  allowedPages: jsonb('allowed_pages').$type<string[]>(),
  /** Explicit page-level access map; NULL keeps legacy role/allowedPages resolution. */
  pagePermissions: jsonb('page_permissions').$type<Record<string, 'hide' | 'view' | 'edit' | 'manage'>>(),
  /**
   * May fill in a product's affiliate links. Off by default so a new editor
   * cannot touch commission-bearing links until someone grants it — affiliate
   * links decide who gets paid, so they are stricter than normal editing.
   * Role alone is too coarse here: several people share `editor`, and only
   * some of them manage affiliate programs.
   */
  canManageAffiliateLinks: boolean('can_manage_affiliate_links').notNull().default(false),
  canManageDeviceConnections: boolean('can_manage_device_connections').notNull().default(false),
  creatorId: text('creator_id').unique().references((): AnyPgColumn => creators.id, { onDelete: 'restrict' }),
}, (table) => [check('team_members_account_level_check', sql`${table.accountLevel} is null or ${table.accountLevel} in ('user', 'admin')`)])

export const bufferConnections = pgTable('buffer_connections', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().unique(),
  organizationName: text('organization_name').notNull(),
  ownerAccountId: text('owner_account_id').notNull(),
  credentialEncrypted: text('credential_encrypted').notNull(),
  revision: integer('revision').notNull().default(1),
  archivedAt: text('archived_at'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
})

export const SOCIAL_PLATFORMS = ['threads', 'facebook', 'instagram', 'tiktok', 'shopee'] as const
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number]

/**
 * Global key/value settings edited from the dashboard (ADR-0012).
 * Row-level: one row per key. `caption_template` drives the agent's comment
 * caption — placeholders `{produk}` (product names) and `{link}` (primary
 * product's effective Shopee link). Read via lib/settings.ts, which falls
 * back to a code constant when the row is missing.
 */
export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
})

export const JENIS_TYPES = ['single_photo', 'carousel', 'reel'] as const
export type JenisType = (typeof JENIS_TYPES)[number]

/**
 * One library asset on /content — the single source of assets for the whole
 * app (unified from the former separate `contents` entity, see ADR-0007;
 * table renamed photos→contents 2026-08-28 to match the domain term):
 * - single_photo: one image in `filename`.
 * - (both single_photo and carousel are eligible for agent task payloads;
 *   reel is excluded until the agent can post video comments — ADR-0012.)
 * - carousel: ordered slides; `filename` is the cover (slide 1), slides 2..N
 *   live in content_slides (same split as products.photoFilename/productPhotos).
 * - reel: a video; `videoFilename` holds the storage key and `filename` is ''
 *   (kept NOT NULL to avoid touching every existing consumer).
 * `judul` is a legacy free-text name (pre-ID Content forms) — new items rely
 * on `contentCode` for identity. Products live in content_products (many
 * per asset, see ADR-0008) — position 1 is the primary product.
 */
export const creators = pgTable('creators', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  firstName: text('first_name'),
  lastName: text('last_name'),
  nameKey: text('name_key').notNull(),
  employmentStatus: text('employment_status'),
  dateJoin: text('date_join'),
  revision: integer('revision').notNull().default(1),
  archivedAt: text('archived_at'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
})

export const contents = pgTable('contents', {
  id: text('id').primaryKey(),
  /** NULL preserves unassigned legacy data; customer access never adopts it implicitly. */
  workspaceId: text('workspace_id').references((): AnyPgColumn => workspaces.id, { onDelete: 'restrict' }),
  creatorId: text('creator_id').references(() => creators.id, { onDelete: 'restrict' }),
  filename: text('filename').notNull(),
  jenis: text('jenis').notNull().default('single_photo'), // JENIS_TYPES
  judul: text('judul'), // legacy display name; new items leave it null
  /** ID Content — "NNN-S/C/R", global counter, suffix per jenis. Server-assigned. */
  contentCode: text('content_code').unique(),
  videoFilename: text('video_filename'), // reel media key
  picName: text('pic_name').notNull().default(''), // fallback name for legacy rows; live rows resolve via picMemberId
  // PIC as a real person (team member). Legacy rows keep FK null and display
  // picName; the name is joined live so team renames propagate. Members are
  // archived (status inactive), never deleted, so no onDelete rule is needed.
  picMemberId: text('pic_member_id').references(() => teamMembers.id),
  /**
   * How this asset was produced: 'ai_generate' | 're_edit_asset' |
   * 'self_shoot' (CREATION_METHODS in lib/photos.ts).
   *
   * NULLABLE on purpose, even though new assets are required to set it. Rows
   * created before this column existed have no knowable method, and backfilling
   * a guess would fabricate data — so "required" is enforced at the request
   * boundary (POST, and PATCH when the field is sent) rather than by a NOT NULL
   * constraint. A constraint also could not distinguish "legacy row" from
   * "forgot to pick", and readers need to see which rows are still incomplete.
   * Values are validated against CREATION_METHODS; see parseCreationMethod.
   */
  creationMethod: text('creation_method'),
  /**
   * The handle this Content posts as, on EVERY platform (2026-09-26).
   *
   * A NAME, not an account id: the registry is keyed (platform, username), so
   * one handle is legitimately four rows — TikTok, Shopee, Threads, Facebook —
   * and each platform is then asked whether it has an Akun under that name.
   *
   * This replaces the rule where the TikTok publication named the identity and
   * every other platform had to match it character for character. That never
   * held: platforms disagree on the `@`, so `@livougroup` and `livougroup` are
   * one account written two ways, and a Content could not reach its own
   * targets.
   *
   * Nullable: a Content that has not been assigned one yet reports every
   * platform as "Pilih akun dulu", which is a real state rather than a guess.
   * Read with `normalizeUsername`, never compared raw.
   */
  accountUsername: text('account_username'),
  /**
   * Free-form labels for grouping and filtering (2026-10-07).
   *
   * A jsonb string array rather than a join table: a tag has no identity of
   * its own — nothing renames one globally, nothing counts its members, and the
   * only operations are "which labels does this Content carry" and "which
   * labels exist". A relation table would add a join to answer both.
   *
   * NOT NULL with `[]` default, the `commentBlocks` shape (schema.ts:654):
   * unlike `creationMethod`, an empty list IS the honest value for a row that
   * predates the column — "no tags" is a fact, not an unknown — so legacy rows
   * need no backfill and readers never have to tell null from empty.
   *
   * Normalisation (trim, drop blanks, case-insensitive dedupe, length/count
   * caps) lives in `lib/tags.ts#normalizeTags` and runs at every write
   * boundary; this column stores whatever that returns.
   */
  tags: jsonb('tags').$type<string[]>().notNull().default([]),
  uploadedAt: text('uploaded_at').notNull().$defaultFn(nowIso),
}, (table) => [uniqueIndex('contents_workspace_id_unique').on(table.workspaceId, table.id)])

/**
 * Products featured by one library asset, in order (ADR-0008). Position 1 is
 * the PRIMARY product: its links feed `{link}` and top-level affiliateLink in
 * the agent payload. Each row snapshots identity + catalog links at link time
 * (ADR-0001 semantics, moved off the contents columns); productId goes NULL via
 * SET NULL when the product itself is deleted while the snapshot survives.
 */
export const creatorPortalProfiles = pgTable('freelancer_profiles', {
  id: text('id').primaryKey(),
  creatorId: text('creator_id').notNull().unique().references(() => creators.id, { onDelete: 'restrict' }),
  creatorNumber: integer('freelancer_number').notNull().unique().default(sql`nextval('freelancer_number_seq')`),
  submissionCounter: integer('submission_counter').notNull().default(0),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  sessionVersion: integer('session_version').notNull().default(1),
  revision: integer('revision').notNull().default(1),
  archivedAt: text('archived_at'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
})

export const creatorSpaceSubmissions = pgTable('freelance_submissions', {
  id: text('id').primaryKey(),
  submissionNumber: integer('submission_number').notNull(),
  submissionCode: text('submission_code').notNull().unique(),
  creatorProfileId: text('freelancer_profile_id').notNull().references(() => creatorPortalProfiles.id, { onDelete: 'restrict' }),
  creatorId: text('creator_id').notNull().references(() => creators.id, { onDelete: 'restrict' }),
  title: text('title').notNull(),
  brand: text('brand').notNull(),
  completedOn: text('completed_on'),
  status: text('status').notNull().default('need_review'),
  revision: integer('revision').notNull().default(1),
  latestSequence: integer('latest_sequence').notNull().default(1),
  paidAt: text('paid_at'),
  paidByMemberId: text('paid_by_member_id').references(() => teamMembers.id, { onDelete: 'restrict' }),
  paidByName: text('paid_by_name'),
  linkedContentId: text('linked_content_id').unique().references(() => contents.id, { onDelete: 'restrict' }),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
}, (table) => [uniqueIndex('freelance_owner_submission_number_unique').on(table.creatorProfileId, table.submissionNumber)])

export const creatorSpaceSubmissionRevisions = pgTable('freelance_submission_revisions', {
  id: text('id').primaryKey(),
  submissionId: text('submission_id').notNull().references(() => creatorSpaceSubmissions.id, { onDelete: 'restrict' }),
  sequence: integer('sequence').notNull(),
  driveUrl: text('drive_url').notNull(),
  mediaSnapshot: jsonb('media_snapshot').$type<import('@/lib/creator-space-types').CreatorSpaceMediaSnapshot | null>(),
  title: text('title').notNull(),
  brand: text('brand').notNull(),
  completedOn: text('completed_on'),
  submittedAt: text('submitted_at').notNull().$defaultFn(nowIso),
}, (table) => [uniqueIndex('freelance_revision_sequence_unique').on(table.submissionId, table.sequence)])

export const creatorSpaceReviewEvents = pgTable('freelance_review_events', {
  id: text('id').primaryKey(),
  submissionId: text('submission_id').notNull().references(() => creatorSpaceSubmissions.id, { onDelete: 'restrict' }),
  revisionId: text('revision_id').notNull().references(() => creatorSpaceSubmissionRevisions.id, { onDelete: 'restrict' }),
  decision: text('decision').notNull(),
  reason: text('reason'),
  reviewerId: text('reviewer_id').references(() => teamMembers.id, { onDelete: 'restrict' }),
  reviewerName: text('reviewer_name').notNull(),
  occurredAt: text('occurred_at').notNull().$defaultFn(nowIso),
  expectedRevision: integer('expected_revision'),
})

export const creatorSpaceDiscussionMessages = pgTable('freelance_discussion_messages', {
  id: text('id').primaryKey(),
  ordinal: bigserial('ordinal', { mode: 'number' }).notNull(),
  submissionId: text('submission_id').notNull().references(() => creatorSpaceSubmissions.id, { onDelete: 'restrict' }),
  sourceRevisionId: text('source_revision_id').notNull().references(() => creatorSpaceSubmissionRevisions.id, { onDelete: 'restrict' }),
  authorKind: text('author_kind').notNull(),
  staffId: text('staff_id').references(() => teamMembers.id, { onDelete: 'restrict' }),
  creatorProfileId: text('freelancer_id').references(() => creatorPortalProfiles.id, { onDelete: 'restrict' }),
  submissionEvent: text('submission_event'),
  reviewEventId: text('review_event_id').unique().references(() => creatorSpaceReviewEvents.id, { onDelete: 'restrict' }),
  replyToMessageId: text('reply_to_message_id').references((): AnyPgColumn => creatorSpaceDiscussionMessages.id, { onDelete: 'restrict' }),
  authorKey: text('author_key').notNull(),
  authorName: text('author_name').notNull(),
  requestId: text('request_id').notNull(),
  body: text('body').notNull(),
  attachment: jsonb('attachment').$type<import('@/lib/creator-space-types').DiscussionFrameAttachment | null>(),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
}, (table) => [
  uniqueIndex('freelance_message_request_unique').on(table.submissionId, table.authorKey, table.requestId),
  index('freelance_message_timeline_idx').on(table.submissionId, table.createdAt, table.id),
  index('freelance_message_unread_idx').on(table.sourceRevisionId, table.ordinal),
  uniqueIndex('freelance_submission_event_unique').on(table.sourceRevisionId).where(sql`${table.submissionEvent} IS NOT NULL`),
  check('freelance_submission_event_check', sql`${table.submissionEvent} IS NULL OR (${table.submissionEvent} IN ('submitted', 'revised') AND ${table.authorKind} = 'freelancer' AND ${table.reviewEventId} IS NULL)`),
  check('freelance_message_author_check', sql`(${table.authorKind} = 'staff' AND ${table.staffId} IS NOT NULL AND ${table.creatorProfileId} IS NULL) OR (${table.authorKind} = 'freelancer' AND ${table.creatorProfileId} IS NOT NULL AND ${table.staffId} IS NULL)`),
])

export const creatorSpaceDiscussionReads = pgTable('freelance_discussion_reads', {
  revisionId: text('revision_id').notNull().references(() => creatorSpaceSubmissionRevisions.id, { onDelete: 'restrict' }),
  viewerKey: text('viewer_key').notNull(),
  lastReadOrdinal: bigint('last_read_ordinal', { mode: 'number' }).notNull(),
  updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
}, (table) => [primaryKey({ columns: [table.revisionId, table.viewerKey] })])

export const creatorSpaceDiscussionFollowers = pgTable('freelance_discussion_followers', {
  submissionId: text('submission_id').notNull().references(() => creatorSpaceSubmissions.id, { onDelete: 'restrict' }),
  staffId: text('staff_id').notNull().references(() => teamMembers.id, { onDelete: 'restrict' }),
  afterOrdinal: bigint('after_ordinal', { mode: 'number' }).notNull(),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
}, (table) => [primaryKey({ columns: [table.submissionId, table.staffId] })])

export const mediaRegistrationOperations = pgTable('media_registration_operations', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  contentId: text('content_id').notNull().unique(),
  contentCode: text('content_code').notNull().unique(),
  status: text('status').notNull(),
  snapshot: jsonb('snapshot').notNull(),
  error: text('error'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
})

export const stagedMediaUploads = pgTable('staged_media_uploads', {
  key: text('key').primaryKey(),
  ownerId: text('owner_id').notNull(),
  uploadId: text('upload_id'),
  status: text('status').notNull(),
  operationId: text('operation_id'),
  metadata: jsonb('metadata').notNull(),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
})

export const creatorSpaceImportAttempts = pgTable('freelance_import_attempts', {
  progress: jsonb('progress').$type<import('@/lib/creator-space-import-types').ImportProgress>(),
  id: text('id').primaryKey(),
  submissionId: text('submission_id').notNull().references(() => creatorSpaceSubmissions.id, { onDelete: 'restrict' }),
  status: text('status').notNull(),
  snapshot: jsonb('snapshot').notNull(),
  objectKey: text('object_key'),
  contentId: text('content_id').references(() => contents.id, { onDelete: 'restrict' }),
  error: text('error'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
})

export const tagRegistry = pgTable('tag_registry', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull().unique(),
  color: text('color').notNull(),
  revision: integer('revision').notNull().default(1),
  archivedAt: text('archived_at'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
})

export const contentTags = pgTable('content_tags', {
  contentId: text('content_id').notNull().references(() => contents.id, { onDelete: 'cascade' }),
  tagId: text('tag_id').notNull().references(() => tagRegistry.id, { onDelete: 'restrict' }),
  position: integer('position').notNull(),
}, (table) => [primaryKey({ columns: [table.contentId, table.tagId] })])

export const contentProducts = pgTable(
  'content_products',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').references((): AnyPgColumn => workspaces.id, { onDelete: 'restrict' }),
    contentId: text('content_id')
      .notNull()
      .references(() => contents.id, { onDelete: 'cascade' }),
    productId: text('product_id').references(() => products.id, { onDelete: 'set null' }),
    position: integer('position').notNull().default(1),
    productName: text('product_name').notNull(),
    brand: text('brand').notNull(),
    shopeeLink: text('shopee_link').notNull(),
    tiktokLink: text('tiktok_link'),
    affiliateLink: text('affiliate_link').notNull(), // mirror of shopeeLink (legacy helper compat)
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    index('content_products_content_position_idx').on(table.contentId, table.position),
    foreignKey({ name: 'content_products_workspace_content_fk', columns: [table.workspaceId, table.contentId], foreignColumns: [contents.workspaceId, contents.id] }).onDelete('cascade'),
    foreignKey({ name: 'content_products_workspace_product_fk', columns: [table.workspaceId, table.productId], foreignColumns: [products.workspaceId, products.id] }),
  ],
)

/** Carousel slides 2..N by position; single photos & reels never have rows here. */
export const contentSlides = pgTable(
  'content_slides',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').references((): AnyPgColumn => workspaces.id, { onDelete: 'restrict' }),
    contentId: text('content_id')
      .notNull()
      .references(() => contents.id, { onDelete: 'cascade' }),
    filename: text('filename').notNull(), // object storage key, nanoid.ext
    position: integer('position').notNull(), // 2..N (cover = contents.filename)
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    index('content_slides_content_position_idx').on(table.contentId, table.position),
    foreignKey({ name: 'content_slides_workspace_content_fk', columns: [table.workspaceId, table.contentId], foreignColumns: [contents.workspaceId, contents.id] }).onDelete('cascade'),
  ],
)

/**
 * The unified account registry (ADR-0009): one row = one login the team owns,
 * with credentials. Old role tables were merged in — an account with
 * `dailyLimit` is used by the agent to comment (Akun Threads), otherwise it
 * serves organic publishing or affiliate-link ownership. Deleting = archiving
 * via `archivedAt`; login uniqueness applies only to non-archived rows.
 */
export const accounts = pgTable(
  'accounts',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').references((): AnyPgColumn => workspaces.id, { onDelete: 'restrict' }),
    platform: text('platform').notNull().default('threads'), // free text, suggestions in UI
    username: text('username').notNull(),
    email: text('email'),
    passwordEncrypted: text('password_encrypted'), // AES-256-GCM, see lib/crypto
    persona: text('persona'), // character played on the platform
    pic: text('pic'), // fallback name for legacy rows; live rows resolve via picMemberId
    // PIC as a real person (team member). Same convention as contents: name is
    // joined live from team_members, legacy rows fall back to `pic`.
    picMemberId: text('pic_member_id').references(() => teamMembers.id),
    dailyLimit: integer('daily_limit'), // null = NOT an agent-commenting account (ADR-0009)
    handledBy: text('handled_by').notNull().default('human'), // Team Type (ADR-0009): 'agent' = Hermes bot, 'human' = orang
    status: text('status').notNull().default('active'), // 'active' | 'paused'
    archivedAt: text('archived_at'), // set = archived (soft delete)
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    // ---- Auto Schedule (ADR-0021) -------------------------------------
    /**
     * Which publishing engine issued the id below.
     *
     * Without it, `postnifyIntegrationId` is a bare string with no owner: the
     * moment a second engine exists, a row linked to that engine would be
     * dispatched through the PostNify client and post to the wrong place —
     * silently, with no error to trace (ADR-0035).
     *
     * Defaults to 'postnify' because every row linked before this column
     * existed was linked to PostNify. Treating those as "no engine" would
     * unpublish work that is currently in flight, so the default is the safe
     * reading rather than the null one.
     *
     * Renaming the `postnify_*` columns to match is deliberately NOT done here:
     * Drizzle turns a rename into DROP + ADD, `lib/migration-safety.ts` blocks
     * DROP COLUMN as destructive, and migrations run automatically at app start
     * in production — so the rename would cost staff link data and buy nothing
     * they can see. The names are internal; the read path has been
     * `automateToolStatus` / `automateToolAccountId` since ADR-0022.
     */
    automateTool: text('engine_provider').notNull().default('postnify'),
    bufferConnectionId: text('buffer_connection_id').references(() => bufferConnections.id, { onDelete: 'restrict' }),
    /**
     * Mapping to the publishing engine's own account.
     *
     * Stored EXPLICITLY rather than matched from `username` on every use:
     * the engine's `profile` can differ from the dashboard username, and two
     * Akun may share a username across platforms (in test data, the TikTok and
     * Shopee rows were both `LivouGroup Default`) — so a username can never
     * identify a target on its own.
     */
    postnifyIntegrationId: text('postnify_integration_id'),
    automateToolNativeAccountId: text('engine_native_account_id'),
    automateToolIdentityConfirmed: boolean('engine_identity_confirmed').notNull().default(false),
    /**
     * Whether that mapping is still usable: 'unknown' | 'connected' | 'broken'.
     *
     * 'unknown' rather than a boolean because "not connected" and "never
     * checked" are different states and the UI must not present them the same
     * way. It is filled from a real call to the engine — the engine's own
     * `disabled` flag only means the integration was not switched off, and an
     * expired token does not change it.
     */
    postnifyStatus: text('postnify_status').notNull().default('unknown'),
    /** When that status was last verified. Null = never checked. */
    postnifyCheckedAt: text('postnify_checked_at'),
    // ---- Klafikasi komisi (2026-10-01) ----------------------------------
    /**
     * Whether the platform has verified this account as eligible to cash out
     * its affiliate commission.
     *
     * Tri-state rather than a boolean, for the reason `postnifyStatus` above
     * already sets: "not verified" and "never checked" are different facts
     * with different fixes — one needs the platform's KYC flow, the other just
     * needs someone to look.
     */
    commissionVerified: text('commission_verified').notNull().default('unknown'), // 'verified' | 'unverified' | 'unknown'
    /**
     * The KTP identity behind the account: holder's full legal name and the
     * identity number the platform's payout is registered to.
     *
     * PII, and treated as such — ADMIN-ONLY at both ends (the edit form and the
     * API). It is stored in PLAINTEXT rather than encrypted like
     * `passwordEncrypted`, deliberately: unlike a password nobody ever needs to
     * read back, this is read constantly (a payout form is filled from it), and
     * encryption here would buy secrecy nobody asked for at the cost of every
     * routine use. The gate is the control, not the cipher.
     *
     * Null = not recorded. Distinct from an empty string, which is what an
     * erased value stores.
     */
    ktpName: text('ktp_name'),
    ktpNumber: text('ktp_number'),
    /** Review readiness for attaching TikTok Shop yellow cart: 'unreviewed' | 'not_ready' | 'ready'. */
    tiktokCartStatus: text('tiktok_cart_status').notNull().default('unreviewed'),
    tiktokCartReviewedAt: text('tiktok_cart_reviewed_at'),
    /**
     * Optional shared account group / brand identity uniting platform rows whose
     * handles differ (e.g. `@livou.daily` on IG, `@livoudaily.id` on TikTok,
     * `Livou Daily` on Facebook). Null falls back to `username` for legacy rows.
     */
    groupName: text('group_name'),
  },
  (table) => [
    uniqueIndex('accounts_workspace_id_unique').on(table.workspaceId, table.id),
    uniqueIndex('accounts_platform_username_active_idx')
      .on(table.platform, table.username)
      .where(sql`archived_at IS NULL`),
  ],
)

/**
 * Riwayat Akun (ADR-0009): one row per changed field — old value → new value.
 * Password changes store BOTH values encrypted (same protection level as the
 * live column); every other field stores plaintext. `changedBy` records the
 * staff display name who performed the change (nullable for legacy rows).
 */
export const accountHistory = pgTable(
  'account_history',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    field: text('field').notNull(), // column name, e.g. 'email', 'password', 'archivedAt'
    oldValue: text('old_value'),
    newValue: text('new_value'),
    changedBy: text('changed_by'),
    changedAt: text('changed_at').notNull().$defaultFn(nowIso),
  },
  (table) => [index('account_history_account_changed_idx').on(table.accountId, table.changedAt)],
)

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
  /**
   * The Content this task will spread (ADR-0012): payload photos come from
   * the asset itself (single_photo = 1 photo; carousel = cover + slides).
   * NULL only on legacy rows created before the collection removal — such
   * tasks can't build a payload and are never assigned (fetchAndAssignTasks
   * inner-joins contents).
   */
  contentId: text('content_id').references(() => contents.id, { onDelete: 'cascade' }),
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

export const AFFILIATE_PLATFORMS = ['shopee', 'tiktok'] as const
export type AffiliatePlatform = (typeof AFFILIATE_PLATFORMS)[number]

/**
 * The single active affiliate link for one product on one platform, owned by
 * a registry Akun (ADR-0009 — the link owner is whoever receives commission).
 * Replacing a link overwrites this row — no history.
 */
export const productAffiliateLinks = pgTable(
  'product_affiliate_links',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    affiliateAccountId: text('affiliate_account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    platform: text('platform').notNull(), // 'shopee' | 'tiktok'
    link: text('link').notNull(),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [uniqueIndex('product_affiliate_links_product_platform_idx').on(table.productId, table.platform)],
)

/**
 * One publication of one library asset to one platform by one registry Akun
 * (ADR-0009). ONE row per Content × platform — a second pair is refused
 * (2026-09-30, CONTEXT.md Unggahan); a repost is a NEW Content, and a
 * correction is a PATCH of this row. Deleting a referenced library item or Akun is
 * refused (restrict).
 */
export const unggahans = pgTable(
  'unggahans',
  {
    id: text('id').primaryKey(),
    contentId: text('content_id')
      .notNull()
      .references(() => contents.id, { onDelete: 'restrict' }),
    platform: text('platform').notNull(), // SOCIAL_PLATFORMS
    socialAccountId: text('social_account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    linkUpload: text('link_upload').notNull(), // public URL of the post
    uploadedAt: text('uploaded_at').notNull(), // ISO date, default today
    caption: text('caption'), // caption actually posted on this publication
    music: text('music'), // sound/music used on this publication (title or link)
    notes: text('notes'),
    // Cart attestation, TikTok only: an assertion by staff that every featured
    // product went into the TikTok cart, recorded at backfill time. Nullable —
    // publications recorded before this column existed have no attestation,
    // and claiming one for them would invent history. (Shopee's equivalent
    // lives on auto_schedule_stages, whose queue rows TikTok never gets.)
    //
    // Per-product ticks live in `unggahan_cart_products` (2026-09-29). This
    // column is KEPT because it is what every already-confirmed row carries:
    // dropping it would report them as un-carted and send the "Belum keranjang"
    // filter at work that is already done. Read it as "all of them", not as
    // "which of them" — `productIsCarted` (lib/cart-status.ts) merges the two.
    cartConfirmed: boolean('cart_confirmed'),
    // PIC as a real person (team member). Nullable: legacy rows keep the
    // Agent/Staff badge fallback; members are deactivated, never deleted, so
    // attribution history stays resolvable without an onDelete rule.
    picMemberId: text('pic_member_id').references(() => teamMembers.id),
    /**
     * How the publication actually went out: 'auto' | 'manual' (POST_METHODS).
     *
     * NOT NULL with a 'manual' default because that is the truth for the
     * overwhelming majority of rows: Quick Report, Lapor Manual, and the TikTok
     * backfill are all a person at the keyboard. Only the engine path writes
     * 'auto', and it writes it on the Unggahan itself — NOT by reading the
     * queue stage later. A join would have been the obvious cheaper option, but
     * a queue row is a work item that can be deleted, archived, or re-pointed
     * while the publication it produced is permanent, so the answer has to
     * live where the publication lives.
     */
    method: text('method').notNull().default('manual'),
    /**
     * The Komentar Sendiri text that actually went out, captured when the
     * comment stage is recorded.
     *
     * Nullable rather than empty-string: null means "this publication has no
     * comment" (every TikTok and Shopee row, plus every legacy row), which is a
     * real fact about the publication — an empty string could not tell that
     * apart from "recorded but blank". The shared draft is deliberately NOT
     * frozen (2026-09-24), so it may be edited long after a post went out; this
     * column is the only record of what was really sent.
     */
    commentText: text('comment_text'),
    providerId: text('provider_id'),
    providerPostId: text('provider_post_id'),
    providerAccountId: text('provider_account_id'),
    providerOrganizationId: text('provider_organization_id'),
    bufferConnectionId: text('buffer_connection_id').references(() => bufferConnections.id, { onDelete: 'restrict' }),
    nativePostId: text('native_post_id'),
    // Latest measurement, denormalized for the tracking table. Delta is
    // computed server-side against the previous snapshot.
    latestMetrics: jsonb('latest_metrics'), // { views?, likes?, comments?, shares?, sales?, klikEtalase?, revenue? }
    latestDelta: jsonb('latest_delta'), // same keys, change vs previous snapshot
    latestMeasuredAt: text('latest_measured_at'),
    refreshStatus: text('refresh_status').notNull().default('idle'), // 'idle' | 'queued'
    lastSyncStatus: text('last_sync_status'),
    lastSyncAttemptAt: text('last_sync_attempt_at'),
    lastSyncCompletedAt: text('last_sync_completed_at'),
    lastSyncError: text('last_sync_error'),
    syncToken: text('sync_token'),
    latestProviderMetrics: jsonb('latest_provider_metrics'),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    index('unggahans_uploaded_at_idx').on(table.uploadedAt),
    uniqueIndex('unggahans_content_platform_unique').on(table.contentId, table.platform),
  ],
)

/**
 * Which of an Unggahan's products staff confirmed went into the TikTok cart.
 *
 * PER PRODUCT, not one flag, because a cart is filled over days and a name
 * is ticked off as it goes in (request 2026-09-29). A single boolean could
 * only say "everything or nothing", which is the same all-or-nothing gate
 * the recording form had and the reason it needed removing.
 *
 * A SUBSET of `unggahans_products` — never a product the publication does
 * not market, which is enforced at the API. A row here is a staff assertion,
 * never a platform fact, the same way `cartConfirmed` is.
 *
 * `unggahans.cartConfirmed` above is KEPT and still means "all of them". It
 * is what rows recorded before this table existed carry, so dropping it would
 * report already-confirmed rows as un-carted — the safety net would point at
 * exactly the work that was already done.
 */
export const unggahanCartProducts = pgTable(
  'unggahan_cart_products',
  {
    id: text('id').primaryKey(),
    unggahanId: text('unggahan_id')
      .notNull()
      .references(() => unggahans.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
  },
  (table) => [index('unggahan_cart_products_unggahan_idx').on(table.unggahanId)],
)

/**
 * Antrean Auto Schedule (ADR-0021, CONTEXT.md) — work a Content still owes to
 * another platform. Deliberately NOT an Unggahan: a row here is a *promise*,
 * and the Unggahan is created only once the engine reports the post is out AND
 * hands back its public URL.
 *
 * That split is what keeps `unggahans.link_upload` NOT NULL. Recording on
 * approval instead would force the column to become nullable — or worse, put
 * a row in /uploaded for a post that never happened.
 *
 * Rows are DELETED once completed (agreed 2026-09-04): the Unggahan they
 * produced is the history, and keeping both would be two records of one
 * publication that can drift apart.
 */
export const autoScheduleQueue = pgTable(
  'auto_schedule_queue',
  {
    id: text('id').primaryKey(),
    contentId: text('content_id')
      .notNull()
      .references(() => contents.id, { onDelete: 'restrict' }),
    /** Target platform — one of AUTO_SCHEDULE_PLATFORMS; never the source. */
    platform: text('platform').notNull(),
    /** Target Akun. Stored explicitly; usernames change, history must not. */
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    /** Caption rendered from the global template at build time; editable. */
    caption: text('caption').notNull(),
    /**
     * Product ids the cross-post markets, JSON array in feature order.
     *
     * Carries ALL of the Content's products — unlike the source TikTok
     * Unggahan, which is limited to one brand. Platforms free of that rule can
     * market everything, and that is the point of copying there.
     *
     * Stored as JSON rather than a join table: the list is written once when
     * the row is built and read once when the Unggahan is created. It is never
     * queried by product, so a relation table would add a join without adding
     * a capability.
     */
    productIds: text('product_ids').notNull().default('[]'),
    /** Business date (YYYY-MM-DD) — defaults to today, editable before approval. */
    scheduledFor: text('scheduled_for').notNull(),
    /** 'pending' | 'progress' | 'completed' | 'failed' (QUEUE_STATUSES). */
    status: text('status').notNull().default('pending'),
    /** Engine-side post id, set when submitted. */
    externalPostId: text('external_post_id'),
    /** Public URL, set only when the engine confirms the post is out. */
    publishedUrl: text('published_url'),
    /** Why the last attempt failed. Stays visible so failures don't vanish. */
    failureReason: text('failure_reason'),
    /** Unggahan created from this row — the hand-off, and its dedupe key. */
    unggahanId: text('unggahan_id').references(() => unggahans.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    index('auto_schedule_queue_status_idx').on(table.status),
    index('auto_schedule_queue_content_idx').on(table.contentId),
  ],
)

/**
 * The frozen copy and link list captured when a draft is locked.
 *
 * Product names and links are stored AS STRINGS, not ids-only joins: the point
 * of the snapshot is to remember what was said and which link went with it, so
 * a later rename or unlink in the registry must not rewrite history. Media is a
 * list of object-storage keys — URLs are derived at send time because provider
 * URLs expire.
 */
/**
 * One piece of the self-comment, in order.
 *
 * `text` is what the operator typed. `links` is a marker standing for product
 * links at that spot: with no `productId` it means every link, and with one it
 * means that product's line — which is what lets free text sit BETWEEN links.
 *
 * URLs are never stored here, only references: they are resolved from the
 * registry at send time. That is what makes the links undeletable — the
 * operator arranges text around them, and a link fixed in the registry is what
 * goes out.
 */
export type CommentBlock =
  | { kind: 'text'; value: string }
  | { kind: 'links'; productId?: string | null }

export interface PublicationSnapshot {
  caption: string
  commentText: string
  products: Array<{
    productId: string | null
    productName: string
    affiliatePlatform: AffiliatePlatform
    affiliateAccountId: string | null
    affiliateUrl: string
  }>
  /** Storage keys in feature order — never a rendered URL. */
  mediaKeys: string[]
  /** The draft revision this snapshot was taken from. */
  revision: number
}

/**
 * Materi Publikasi Bersama — one shared draft per Content (CONTEXT.md).
 *
 * The caption and the comment free text are authored ONCE and reused by every
 * target platform, which is why this table is keyed by Content alone and not by
 * Content × platform. `revision` is the optimistic-concurrency token the save
 * endpoint compares against: without it, two staff editing the same Content
 * would silently overwrite each other.
 *
 * `lockedAt` is set on the first accepted publication (auto or manual) and is
 * never cleared through any shipped path: later platforms must publish the same
 * copy, so the record stays honest about what actually went out.
 */
export const autoSchedulePublications = pgTable(
  'auto_schedule_publications',
  {
    id: text('id').primaryKey(),
    contentId: text('content_id')
      .notNull()
      .references(() => contents.id, { onDelete: 'restrict' })
      .unique(),
    /** Shared caption. No affiliate link is injected automatically. */
    caption: text('caption').notNull().default(''),
    /**
     * Free text of the self-comment, kept for rows predating the block model.
     * Superseded by `commentBlocks` whenever that is non-empty.
     */
    commentText: text('comment_text').notNull().default(''),
    /**
     * The comment as an ordered list of blocks, so free text can sit BEFORE,
     * BETWEEN, and AFTER the affiliate links.
     *
     * A `links` block is only a marker — the URLs themselves are never stored
     * here but resolved from the registry at send time. That is what makes them
     * undeletable: the operator arranges text around them, and a link fixed in
     * the registry is what goes out.
     */
    commentBlocks: jsonb('comment_blocks').$type<CommentBlock[]>().notNull().default([]),
    /** Optimistic concurrency token — bumped on every accepted save. */
    revision: integer('revision').notNull().default(1),
    /** Set once publication starts; immutable afterwards. */
    lockedAt: text('locked_at'),
    lockedByMemberId: text('locked_by_member_id').references(() => teamMembers.id),
    /**
     * Frozen product/link/media list captured when the draft was locked. Null
     * while the draft is still editable, because the live registry is the truth
     * until then.
     */
    snapshot: jsonb('snapshot').$type<PublicationSnapshot>(),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
  },
  (table) => [index('auto_schedule_publications_content_idx').on(table.contentId)],
)

/**
 * One stage of one Antrean Auto Schedule target (CONTEXT.md, Komentar Sendiri).
 *
 * A queue row used to be one all-or-nothing flag, which could not express
 * "the main post is out but its comment is not". Stages make that state
 * representable and give each stage its own URL and time.
 */
export const autoScheduleStages = pgTable(
  'auto_schedule_stages',
  {
    id: text('id').primaryKey(),
    queueId: text('queue_id')
      .notNull()
      .references(() => autoScheduleQueue.id, { onDelete: 'cascade' }),
    /** 'main' | 'comment' | 'cart' — cart is Shopee's stand-in for a comment. */
    kind: text('kind').notNull(),
    status: text('status').notNull().default('pending'),
    /** 'auto' | 'manual' — how the stage was completed. */
    method: text('method'),
    /** Public URL of the post or comment. */
    resultUrl: text('result_url'),
    /** Instant it went out; ISO 8601 with an explicit offset. */
    resultAt: text('result_at'),
    /**
     * 'instant' | 'date' | 'unknown'. Old rows only ever knew the day, and
     * claiming a time for them would invent data — so precision is recorded
     * next to the value rather than assumed.
     */
    timePrecision: text('time_precision').default('unknown'),
    /** Engine-side handle, when the stage was dispatched automatically. */
    externalId: text('external_id'),
    /** Requested publication instant for the current attempt. */
    scheduledAt: text('scheduled_at'),
    // Immutable target for this attempt; null legacy entries belong to PostNify.
    providerId: text('provider_id'),
    providerAccountId: text('provider_account_id'),
    providerOrganizationId: text('provider_organization_id'),
    bufferConnectionId: text('buffer_connection_id').references(() => bufferConnections.id, { onDelete: 'restrict' }),
    submittedAt: text('submitted_at'),
    submissionSnapshot: jsonb('submission_snapshot').$type<import('@/lib/buffer-recovery-types').SubmissionSnapshot>(),
    /** Guards against a late response or a retry overwriting a newer result. */
    attemptToken: text('attempt_token'),
    attemptNumber: integer('attempt_number').notNull().default(0),
    failureCode: text('failure_code'),
    failureMessage: text('failure_message'),
    /** Shopee cart attestation only — an assertion by staff, not a platform fact. */
    cartConfirmed: boolean('cart_confirmed'),
    recordedByMemberId: text('recorded_by_member_id').references(() => teamMembers.id),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    uniqueIndex('auto_schedule_stages_queue_kind_idx').on(table.queueId, table.kind),
    index('auto_schedule_stages_status_idx').on(table.status),
  ],
)

/**
 * One FAILED attempt at one stage of one queue row — the append-only log
 * `autoScheduleStages` cannot be.
 *
 * The stage row holds only the LAST attempt: `claimStage` bumps
 * `attemptNumber` and overwrites `failureCode`/`failureMessage` in place, so a
 * dispatch that failed twice and then succeeded leaves an attemptNumber of 3
 * with empty failure columns — the two failures are gone. This table is what
 * makes "gagal 2× sebelum berhasil" answerable after the fact.
 *
 * Deliberately keyed to the QUEUE ROW, not the Unggahan: a stage can fail long
 * before any Unggahan exists (the post has not gone out yet), and a stage can
 * fail on a target that never produces one. Cascade on the queue row is right
 * for both — a row that is deleted has no publication left to explain, and
 * `auto_schedule_queue.unggahan_id` is `set null`, so the Unggahan itself still
 * survives its queue row.
 */
export const publicationAttempts = pgTable(
  'publication_attempts',
  {
    id: text('id').primaryKey(),
    queueId: text('queue_id')
      .notNull()
      .references(() => autoScheduleQueue.id, { onDelete: 'cascade' }),
    /** Which stage failed — 'main' | 'comment' | 'cart'. */
    kind: text('kind').notNull(),
    /** Which try this was, matching the stage's attemptNumber at failure time. */
    attemptNumber: integer('attempt_number').notNull(),
    failureCode: text('failure_code'),
    failureMessage: text('failure_message'),
    failedAt: text('failed_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    index('publication_attempts_queue_idx').on(table.queueId, table.failedAt),
  ],
)

/**
 * Products marketed by one Unggahan — many-to-many, stored in selection order
 * (position). Every Unggahan carries at least one product; TikTok publications
 * may only carry one brand — a rule enforced in the picker UI (client-side),
 * not by the database (see CONTEXT.md, Unggahan). Deleting a product that is
 * still referenced is refused (no ON DELETE on productId).
 */
export const unggahanProducts = pgTable(
  'unggahan_products',
  {
    id: text('id').primaryKey(),
    unggahanId: text('unggahan_id')
      .notNull()
      .references(() => unggahans.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    position: integer('position').notNull().default(0),
  },
  (table) => [index('unggahan_products_unggahan_position_idx').on(table.unggahanId, table.position)],
)

/**
 * Immutable metric snapshots per Unggahan — engagement (agent-scraped) and
 * commerce (manual input) share one flexible jsonb shape so new platform
 * metrics never need a migration. Latest + delta live denormalized above.
 */
export const unggahanMetrics = pgTable(
  'unggahan_metrics',
  {
    id: text('id').primaryKey(),
    unggahanId: text('unggahan_id')
      .notNull()
      .references(() => unggahans.id, { onDelete: 'cascade' }),
    metrics: jsonb('metrics').$type<Record<string, number>>().notNull(),
    source: text('source').notNull().default('agent'), // 'agent' | 'manual' | 'buffer'
    providerMetrics: jsonb('provider_metrics'),
    measuredAt: text('measured_at').notNull(),
  },
  (table) => [index('unggahan_metrics_unggahan_measured_idx').on(table.unggahanId, table.measuredAt)],
)

export const products = pgTable('products', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').references((): AnyPgColumn => workspaces.id, { onDelete: 'restrict' }),
  brand: text('brand').notNull(),
  name: text('name').notNull(),
  photoFilename: text('photo_filename').notNull(),
  // Direct catalog links (no affiliate tracking). shopeeLink required,
  // tiktokLink optional. Affiliate links live in product_affiliate_links.
  shopeeLink: text('shopee_link').notNull(),
  tiktokLink: text('tiktok_link'),
  picName: text('pic_name').notNull(), // fallback name for legacy rows; live rows resolve via picMemberId
  // PIC as a real person (team member). Same convention as contents/unggahans.
  picMemberId: text('pic_member_id').references(() => teamMembers.id),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
}, (table) => [uniqueIndex('products_workspace_id_unique').on(table.workspaceId, table.id)])

/**
 * Extra product photos registered alongside the cover (products.photoFilename
 * = slide 1; these are slides 2..N by position). Product-ONLY assets — unlike
 * contents.productId rows they never appear in the Content gallery. Order is
 * curated at registration time via the dialog's drag-and-drop strip.
 */
export const productPhotos = pgTable(
  'product_photos',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    filename: text('filename').notNull(), // object storage key, nanoid.ext
    position: integer('position').notNull(), // 1..N; 1 = first slide after the cover
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [index('product_photos_product_position_idx').on(table.productId, table.position)],
)

/** Private company identity registry, never an exposed PostgREST schema. */
export const iam = pgSchema('iam')

export const iamOrganizations = iam.table('organizations', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  active: boolean('active').notNull().default(true),
})

export const iamApplications = iam.table('applications', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  active: boolean('active').notNull().default(true),
})

export const iamIdentities = iam.table('identities', {
  id: text('id').primaryKey(),
  issuer: text('issuer').notNull(),
  subject: text('subject'),
  realm: text('realm').notNull(),
  username: text('username').notNull(),
  email: text('email').notNull(),
  state: text('state').notNull().default('pending'),
  active: boolean('active').notNull().default(true),
  revision: integer('revision').notNull().default(1),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
}, (table) => [
  uniqueIndex('iam_identity_subject_unique').on(table.issuer, table.subject),
  uniqueIndex('iam_identity_email_unique').on(table.issuer, table.email),
  uniqueIndex('iam_identity_username_unique').on(table.issuer, table.realm, table.username),
  uniqueIndex('iam_identity_realm_unique').on(table.id, table.realm),
  check('iam_identity_realm_check', sql`${table.realm} in ('staff', 'creator')`),
  check('iam_identity_state_check', sql`${table.state} in ('pending', 'provisioned', 'uncertain', 'failed')`),
  check('iam_identity_subject_check', sql`${table.state} <> 'provisioned' or (${table.subject} is not null and ${table.subject} ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')`),
  check('iam_identity_username_check', sql`${table.username} = lower(trim(${table.username})) and length(${table.username}) between 3 and 20`),
  check('iam_identity_email_check', sql`${table.email} = lower(trim(${table.email})) and ${table.email} like '%_@_%._%'`),
])

export const iamMemberships = iam.table('memberships', {
  organizationId: text('organization_id').notNull().references(() => iamOrganizations.id, { onDelete: 'restrict' }),
  identityId: text('identity_id').notNull().references(() => iamIdentities.id, { onDelete: 'restrict' }),
  role: text('role').notNull().default('member'),
  active: boolean('active').notNull().default(true),
}, (table) => [
  primaryKey({ columns: [table.organizationId, table.identityId] }),
  check('iam_membership_role_check', sql`${table.role} in ('owner', 'member')`),
])

export const iamGrants = iam.table('application_grants', {
  organizationId: text('organization_id').notNull(),
  identityId: text('identity_id').notNull(),
  applicationId: text('application_id').notNull().references(() => iamApplications.id, { onDelete: 'restrict' }),
  active: boolean('active').notNull().default(true),
}, (table) => [
  primaryKey({ columns: [table.organizationId, table.applicationId, table.identityId] }),
  foreignKey({ columns: [table.organizationId, table.identityId], foreignColumns: [iamMemberships.organizationId, iamMemberships.identityId] }),
])

export const iamPrincipalMappings = iam.table('principal_mappings', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => iamOrganizations.id, { onDelete: 'restrict' }),
  applicationId: text('application_id').notNull().references(() => iamApplications.id, { onDelete: 'restrict' }),
  identityId: text('identity_id').notNull(),
  realm: text('realm').notNull(),
  staffId: text('staff_id').references(() => teamMembers.id, { onDelete: 'restrict' }),
  creatorProfileId: text('creator_profile_id').references(() => creatorPortalProfiles.id, { onDelete: 'restrict' }),
  active: boolean('active').notNull().default(true),
}, (table) => [
  uniqueIndex('iam_principal_context_unique').on(table.organizationId, table.applicationId, table.identityId),
  uniqueIndex('iam_staff_principal_unique').on(table.applicationId, table.staffId),
  uniqueIndex('iam_creator_principal_unique').on(table.applicationId, table.creatorProfileId),
  foreignKey({ columns: [table.identityId, table.realm], foreignColumns: [iamIdentities.id, iamIdentities.realm] }),
  check('iam_principal_realm_check', sql`(${table.realm} = 'staff' and ${table.staffId} is not null and ${table.creatorProfileId} is null) or (${table.realm} = 'creator' and ${table.creatorProfileId} is not null and ${table.staffId} is null)`),
])

export const iamSessions = iam.table('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  mappingId: text('mapping_id').notNull().references(() => iamPrincipalMappings.id, { onDelete: 'restrict' }),
  identityRevision: integer('identity_revision').notNull(),
  tokensEncrypted: text('tokens_encrypted').notNull(),
  expiresAt: text('expires_at').notNull(),
  accessExpiresAt: text('access_expires_at').notNull(),
  revokedAt: text('revoked_at'),
  refreshLease: text('refresh_lease'),
  refreshLeaseExpiresAt: text('refresh_lease_expires_at'),
  version: integer('version').notNull().default(1),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
}, (table) => [index('iam_session_mapping_idx').on(table.mappingId)])

export const iamLoginChallenges = iam.table('login_challenges', {
  tokenHash: text('token_hash').primaryKey(),
  mappingId: text('mapping_id').notNull().references(() => iamPrincipalMappings.id, { onDelete: 'restrict' }),
  identityRevision: integer('identity_revision').notNull(),
  tokensEncrypted: text('tokens_encrypted').notNull(),
  factorId: text('factor_id').notNull(),
  challengeId: text('challenge_id').notNull(),
  expiresAt: text('expires_at').notNull(),
  consumedAt: text('consumed_at'),
  attempts: integer('attempts').notNull().default(0),
})

export const iamProvisionOperations = iam.table('provision_operations', {
  id: text('id').primaryKey(),
  identityId: text('identity_id').notNull().unique().references(() => iamIdentities.id, { onDelete: 'restrict' }),
  state: text('state').notNull().default('pending'),
  remoteSubject: text('remote_subject'),
  emailOwnershipConfirmed: boolean('email_ownership_confirmed').notNull().default(false),
  createdByStaffId: text('created_by_staff_id').notNull().references(() => teamMembers.id, { onDelete: 'restrict' }),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
}, (table) => [check('iam_provision_state_check', sql`${table.state} in ('pending', 'provisioned', 'uncertain', 'failed')`)])

export const iamLoginLimits = iam.table('login_limits', {
  key: text('key').primaryKey(),
  count: integer('count').notNull().default(1),
  expiresAt: text('expires_at').notNull(),
})

export const iamAudit = iam.table('audit', {
  id: text('id').primaryKey(),
  identityId: text('identity_id').notNull().references(() => iamIdentities.id, { onDelete: 'restrict' }),
  actorStaffId: text('actor_staff_id').references(() => teamMembers.id, { onDelete: 'restrict' }),
  action: text('action').notNull(),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
})

export const iamInvitations = iam.table('invitations', {
  id: text('id').primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  issuer: text('issuer').notNull(),
  organizationId: text('organization_id').notNull().references(() => iamOrganizations.id, { onDelete: 'restrict' }),
  applicationId: text('application_id').notNull().references(() => iamApplications.id, { onDelete: 'restrict' }),
  realm: text('realm').notNull(),
  inviterStaffId: text('inviter_staff_id').notNull().references(() => teamMembers.id, { onDelete: 'restrict' }),
  firstName: text('first_name'),
  lastName: text('last_name'),
  email: text('email'),
  state: text('state').notNull().default('open'),
  expiresAt: text('expires_at').notNull(),
  revokedAt: text('revoked_at'),
  claimedAt: text('claimed_at'),
  completedAt: text('completed_at'),
  identityId: text('identity_id').references(() => iamIdentities.id, { onDelete: 'restrict' }),
  operationId: text('operation_id').references(() => iamProvisionOperations.id, { onDelete: 'restrict' }),
  claimedSessionHash: text('claimed_session_hash'),
  principalRevision: integer('principal_revision'),
  profileRevision: integer('profile_revision'),
  principalSnapshot: text('principal_snapshot'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
}, (table) => [
  index('iam_invitation_scope_created_idx').on(table.organizationId, table.applicationId, table.createdAt),
  check('iam_invitation_realm_check', sql`${table.realm} in ('staff', 'creator')`),
  check('iam_invitation_state_check', sql`${table.state} in ('open', 'claimed', 'uncertain', 'completed', 'revoked')`),
  check('iam_invitation_binding_check', sql`(${table.identityId} is null and ${table.operationId} is null and ${table.state} in ('open', 'revoked')) or (${table.identityId} is not null and ${table.operationId} is not null and ${table.state} in ('claimed', 'uncertain', 'completed', 'revoked'))`),
])

export const iamInvitationClaimSessions = iam.table('invitation_claim_sessions', {
  tokenHash: text('token_hash').primaryKey(),
  invitationId: text('invitation_id').notNull().references(() => iamInvitations.id, { onDelete: 'cascade' }),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  attempts: integer('attempts').notNull().default(0),
}, (table) => [index('iam_invitation_claim_invitation_idx').on(table.invitationId)])

export const iamRecoveryAttempts = iam.table('recovery_attempts', {
  tokenHash: text('token_hash').primaryKey(),
  attemptId: text('attempt_id').notNull().unique(),
  issuer: text('issuer'),
  realm: text('realm').notNull(),
  identityId: text('identity_id').references(() => iamIdentities.id, { onDelete: 'restrict' }),
  subject: text('subject'),
  email: text('email'),
  identityRevision: integer('identity_revision'),
  state: text('state').notNull().default('unknown'),
  recoverableState: text('recoverable_state'),
  providerTokensEncrypted: text('provider_tokens_encrypted'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  expiresAt: text('expires_at').notNull(),
  verifiedAt: text('verified_at'),
  completedAt: text('completed_at'),
  attempts: integer('attempts').notNull().default(0),
}, (table) => [
  index('iam_recovery_identity_created_idx').on(table.identityId, table.createdAt),
  check('iam_recovery_realm_check', sql`${table.realm} in ('staff', 'creator')`),
  check('iam_recovery_state_check', sql`${table.state} in ('unknown', 'pending', 'verified', 'uncertain', 'completed', 'failed')`),
  check('iam_recovery_proof_check', sql`(${table.state} not in ('verified', 'uncertain') or (${table.providerTokensEncrypted} is not null and ${table.verifiedAt} is not null and ${table.identityId} is not null and ${table.subject} is not null and ${table.identityRevision} is not null))`),
])

/** Commercial workspace scaffold. No existing business data is assigned automatically. */
export const workspaces = pgTable('workspaces', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => iamOrganizations.id, { onDelete: 'restrict' }),
  applicationId: text('application_id').notNull().references(() => iamApplications.id, { onDelete: 'restrict' }),
  name: text('name').notNull(),
  active: boolean('active').notNull().default(true),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
}, (table) => [
  uniqueIndex('workspaces_org_app_unique').on(table.organizationId, table.applicationId),
  uniqueIndex('workspaces_scope_unique').on(table.id, table.organizationId, table.applicationId),
  check('workspaces_name_check', sql`length(trim(${table.name})) between 1 and 100`),
])

export const workspaceMembers = pgTable('workspace_members', {
  workspaceId: text('workspace_id').notNull(),
  organizationId: text('organization_id').notNull(),
  applicationId: text('application_id').notNull(),
  identityId: text('identity_id').notNull(),
  mappingId: text('mapping_id').notNull().references(() => iamPrincipalMappings.id, { onDelete: 'restrict' }),
  active: boolean('active').notNull().default(true),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
}, (table) => [
  primaryKey({ columns: [table.workspaceId, table.identityId] }),
  foreignKey({ columns: [table.workspaceId, table.organizationId, table.applicationId], foreignColumns: [workspaces.id, workspaces.organizationId, workspaces.applicationId] }),
  foreignKey({ columns: [table.organizationId, table.applicationId, table.identityId], foreignColumns: [iamGrants.organizationId, iamGrants.applicationId, iamGrants.identityId] }),
  uniqueIndex('workspace_members_mapping_unique').on(table.workspaceId, table.mappingId),
])

/** Workspace-local settings; never falls back to legacy global app_settings. */
export const workspaceSettings = pgTable('workspace_settings', {
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
  key: text('key').notNull(),
  value: text('value').notNull(),
  updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
}, (table) => [
  primaryKey({ columns: [table.workspaceId, table.key] }),
  pgPolicy('workspace_settings_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

/** Private-media ownership registry. Prefixes are identifiers, never authorization. */
export const workspaceMedia = pgTable('workspace_media', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
  objectKey: text('object_key').notNull().unique(),
  kind: text('kind').notNull(),
  mime: text('mime').notNull(),
  size: bigint('size', { mode: 'number' }).notNull(),
  state: text('state').notNull().default('staging'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
}, (table) => [
  uniqueIndex('workspace_media_scope_unique').on(table.workspaceId, table.id),
  check('workspace_media_kind_check', sql`${table.kind} in ('photo', 'video')`),
  check('workspace_media_state_check', sql`${table.state} in ('staging', 'ready', 'unknown', 'archived')`),
  check('workspace_media_size_check', sql`${table.size} > 0 and ${table.size} <= 524288000`),
  pgPolicy('workspace_media_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

/** Delegated agent access foundation. No public OAuth issuer is enabled by these records. */
export const agentClients = pgTable('agent_clients', {
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
  id: text('id').notNull(),
  name: text('name').notNull(),
  redirectUris: jsonb('redirect_uris').$type<string[]>().notNull(),
  active: boolean('active').notNull().default(true),
}, table => [
  primaryKey({ columns: [table.workspaceId, table.id] }),
  pgPolicy('agent_clients_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

// Before login there is no workspace authority. Scope is the hash of a one-use browser handle.
export const agentPendingAuthorizations = pgTable('agent_pending_authorizations', {
  handleHash: text('handle_hash').primaryKey(),
  payloadEncrypted: text('payload_encrypted').notNull(),
  expiresAt: text('expires_at').notNull(),
}, table => [
  index('agent_pending_expiry_idx').on(table.expiresAt),
  check('agent_pending_hash_check', sql`${table.handleHash} ~ '^[a-f0-9]{64}$'`),
  pgPolicy('agent_pending_handle_scope', { for: 'all', using: sql`${table.handleHash} = nullif(current_setting('app.agent_pending_hash', true), '')`, withCheck: sql`${table.handleHash} = nullif(current_setting('app.agent_pending_hash', true), '')` }),
]).enableRLS()

export const agentConsentRequests = pgTable('agent_consent_requests', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull(),
  clientId: text('client_id').notNull(),
  identityId: text('identity_id').notNull(),
  mappingId: text('mapping_id').notNull(),
  payloadEncrypted: text('payload_encrypted').notNull(),
  confirmationHash: text('confirmation_hash').notNull(),
  expiresAt: text('expires_at').notNull(),
  decidedAt: text('decided_at'),
  decision: text('decision'),
}, table => [
  foreignKey({ name: 'agent_consent_client_fk', columns: [table.workspaceId, table.clientId], foreignColumns: [agentClients.workspaceId, agentClients.id] }),
  foreignKey({ name: 'agent_consent_member_fk', columns: [table.workspaceId, table.identityId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.identityId] }),
  foreignKey({ name: 'agent_consent_mapping_fk', columns: [table.workspaceId, table.mappingId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.mappingId] }),
  check('agent_consent_decision_check', sql`(${table.decision} is null and ${table.decidedAt} is null) or (${table.decision} in ('approved','denied') and ${table.decidedAt} is not null)`),
  pgPolicy('agent_consent_requests_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

export const agentDelegations = pgTable('agent_delegations', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
  identityId: text('identity_id').notNull(),
  mappingId: text('mapping_id').notNull(),
  clientId: text('client_id').notNull(),
  resource: text('resource').notNull(),
  scope: text('scope').notNull(),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  expiresAt: text('expires_at').notNull(),
  revokedAt: text('revoked_at'),
}, table => [
  uniqueIndex('agent_delegations_scope_unique').on(table.workspaceId, table.id),
  foreignKey({ name: 'agent_delegation_member_fk', columns: [table.workspaceId, table.identityId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.identityId] }),
  foreignKey({ name: 'agent_delegation_mapping_fk', columns: [table.workspaceId, table.mappingId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.mappingId] }),
  check('agent_delegation_scope_check', sql`${table.scope} in ('devices:read', 'devices:control')`),
  pgPolicy('agent_delegations_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

export const agentAuthorizationCodes = pgTable('agent_authorization_codes', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull(),
  delegationId: text('delegation_id').notNull(),
  codeHash: text('code_hash').notNull(),
  clientId: text('client_id').notNull(),
  redirectUri: text('redirect_uri').notNull(),
  resource: text('resource').notNull(),
  codeChallenge: text('code_challenge').notNull(),
  expiresAt: text('expires_at').notNull(),
  consumedAt: text('consumed_at'),
}, table => [
  uniqueIndex('agent_authorization_code_hash_unique').on(table.codeHash),
  foreignKey({ name: 'agent_code_delegation_fk', columns: [table.workspaceId, table.delegationId], foreignColumns: [agentDelegations.workspaceId, agentDelegations.id] }),
  check('agent_code_hash_check', sql`${table.codeHash} ~ '^[a-f0-9]{64}$'`),
  pgPolicy('agent_authorization_codes_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

export const agentTokenFamilies = pgTable('agent_token_families', {
  id: text('id').primaryKey(), workspaceId: text('workspace_id').notNull(), delegationId: text('delegation_id').notNull(),
  expiresAt: text('expires_at').notNull(), revokedAt: text('revoked_at'),
}, table => [
  uniqueIndex('agent_family_scope_unique').on(table.workspaceId, table.id),
  foreignKey({ name: 'agent_family_grant_fk', columns: [table.workspaceId, table.delegationId], foreignColumns: [agentDelegations.workspaceId, agentDelegations.id] }),
  pgPolicy('agent_token_families_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

export const agentRefreshTokens = pgTable('agent_refresh_tokens', {
  id: text('id').primaryKey(), workspaceId: text('workspace_id').notNull(), familyId: text('family_id').notNull(),
  tokenHash: text('token_hash').notNull(), consumedAt: text('consumed_at'),
}, table => [
  uniqueIndex('agent_refresh_hash_unique').on(table.tokenHash),
  foreignKey({ name: 'agent_refresh_family_fk', columns: [table.workspaceId, table.familyId], foreignColumns: [agentTokenFamilies.workspaceId, agentTokenFamilies.id] }),
  pgPolicy('agent_refresh_tokens_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

export const agentAccessTokens = pgTable('agent_access_tokens', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull(),
  delegationId: text('delegation_id').notNull(),
  tokenHash: text('token_hash').notNull(),
  familyId: text('family_id'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  expiresAt: text('expires_at').notNull(),
  revokedAt: text('revoked_at'),
}, table => [
  uniqueIndex('agent_access_token_hash_unique').on(table.tokenHash),
  foreignKey({ name: 'agent_access_delegation_fk', columns: [table.workspaceId, table.delegationId], foreignColumns: [agentDelegations.workspaceId, agentDelegations.id] }),
  foreignKey({ name: 'agent_access_family_fk', columns: [table.workspaceId, table.familyId], foreignColumns: [agentTokenFamilies.workspaceId, agentTokenFamilies.id] }),
  check('agent_access_hash_check', sql`${table.tokenHash} ~ '^[a-f0-9]{64}$'`),
  pgPolicy('agent_access_tokens_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

export const agentDelegationDevices = pgTable('agent_delegation_devices', {
  workspaceId: text('workspace_id').notNull(),
  delegationId: text('delegation_id').notNull(),
  deviceId: text('device_id').notNull(),
}, table => [
  primaryKey({ columns: [table.workspaceId, table.delegationId, table.deviceId] }),
  foreignKey({ name: 'agent_granted_device_delegation_fk', columns: [table.workspaceId, table.delegationId], foreignColumns: [agentDelegations.workspaceId, agentDelegations.id] }),
  foreignKey({ name: 'agent_granted_device_target_fk', columns: [table.workspaceId, table.deviceId], foreignColumns: [workspaceDevices.workspaceId, workspaceDevices.id] }),
  pgPolicy('agent_delegation_devices_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

/** New workspace bridge protocol. Legacy JSON pilot state is not adopted automatically. */
export const workspaceBridges = pgTable('workspace_bridges', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' }),
  name: text('name').notNull(),
  hostId: text('host_id').notNull(),
  credentialHash: text('credential_hash'),
  pairingHash: text('pairing_hash'),
  pairingExpiresAt: text('pairing_expires_at'),
  generation: integer('generation').notNull().default(1),
  revokedAt: text('revoked_at'),
  lastSeenAt: text('last_seen_at'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
}, table => [
  uniqueIndex('workspace_bridges_scope_unique').on(table.workspaceId, table.id),
  uniqueIndex('workspace_bridges_host_unique').on(table.hostId),
  pgPolicy('workspace_bridges_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

export const workspaceDevices = pgTable('workspace_devices', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull(),
  bridgeId: text('bridge_id').notNull(),
  serial: text('serial').notNull(),
  name: text('name').notNull(),
  state: text('state').notNull().default('offline'),
  lastSeenAt: text('last_seen_at'),
  fence: integer('fence').notNull().default(0),
  activeJobId: text('active_job_id'),
  leaseExpiresAt: text('lease_expires_at'),
  batteryPercent: integer('battery_percent'),
  freeStorageMb: integer('free_storage_mb'),
  screenLocked: boolean('screen_locked'),
  telemetryUpdatedAt: text('telemetry_updated_at'),
  accountsCheckQueuedAt: text('accounts_check_queued_at'),
  accountsCheckedAt: text('accounts_checked_at'),
}, table => [
  uniqueIndex('workspace_devices_scope_unique').on(table.workspaceId, table.id),
  uniqueIndex('workspace_devices_bridge_serial_unique').on(table.bridgeId, table.serial),
  foreignKey({ name: 'workspace_devices_bridge_fk', columns: [table.workspaceId, table.bridgeId], foreignColumns: [workspaceBridges.workspaceId, workspaceBridges.id] }),
  check('workspace_devices_state_check', sql`${table.state} in ('device', 'offline', 'unauthorized')`),
  pgPolicy('workspace_devices_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

export const workspaceDeviceBindings = pgTable('workspace_device_bindings', {
  workspaceId: text('workspace_id').notNull(),
  accountId: text('account_id').notNull(),
  deviceId: text('device_id').notNull(),
  revision: integer('revision').notNull().default(1),
}, table => [
  primaryKey({ columns: [table.workspaceId, table.accountId] }),
  foreignKey({ name: 'workspace_binding_device_fk', columns: [table.workspaceId, table.deviceId], foreignColumns: [workspaceDevices.workspaceId, workspaceDevices.id] }),
  foreignKey({ name: 'workspace_binding_account_fk', columns: [table.workspaceId, table.accountId], foreignColumns: [accounts.workspaceId, accounts.id] }),
  pgPolicy('workspace_device_bindings_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

/**
 * Akun Konten identity slots bound to a physical mobile device (max 2 per device).
 * One cross-platform identity (e.g. sliceoflivou across TikTok/IG/FB/Shopee) occupies 1 slot.
 */
export const workspaceDeviceAccountSlots = pgTable('workspace_device_account_slots', {
  workspaceId: text('workspace_id').notNull(),
  deviceId: text('device_id').notNull(),
  identityUsername: text('identity_username').notNull(),
  slotNumber: integer('slot_number').notNull(),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
}, table => [
  primaryKey({ columns: [table.workspaceId, table.identityUsername] }),
  uniqueIndex('workspace_device_account_slots_device_slot_unique').on(table.workspaceId, table.deviceId, table.slotNumber),
  foreignKey({ name: 'workspace_device_slots_device_fk', columns: [table.workspaceId, table.deviceId], foreignColumns: [workspaceDevices.workspaceId, workspaceDevices.id] }),
  check('workspace_device_account_slots_slot_check', sql`${table.slotNumber} in (1, 2)`),
  check('workspace_device_account_slots_identity_check', sql`length(btrim(${table.identityUsername})) > 0`),
  pgPolicy('workspace_device_account_slots_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

/**
 * Latest per-platform app installation and live login inspection state on each physical Android device.
 * Protected by workspace RLS for non-owner roles (table owner operational queries scope explicitly by `workspace_id`).
 */
export const devicePlatformStates = pgTable(
  'device_platform_states',
  {
    workspaceId: text('workspace_id').notNull(),
    deviceId: text('device_id').notNull(),
    /** 'tiktok' | 'instagram' | 'facebook' | 'shopee' */
    platform: text('platform').notNull(),
    appInstalled: boolean('app_installed'),
    /** 'unknown' | 'logged_in' | 'logged_out' | 'app_missing' | 'check_failed' */
    loginState: text('login_state').notNull().default('unknown'),
    activeHandle: text('active_handle'),
    statusMessage: text('status_message'),
    checkedAt: text('checked_at'),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.deviceId, table.platform] }),
    index('device_platform_states_device_idx').on(table.deviceId),
    foreignKey({
      name: 'device_platform_states_device_fk',
      columns: [table.workspaceId, table.deviceId],
      foreignColumns: [workspaceDevices.workspaceId, workspaceDevices.id],
    }),
    check('device_platform_states_platform_check', sql`${table.platform} in ('tiktok', 'instagram', 'facebook', 'shopee')`),
    check(
      'device_platform_states_login_state_check',
      sql`${table.loginState} in ('unknown', 'logged_in', 'logged_out', 'app_missing', 'check_failed')`,
    ),
    pgPolicy('device_platform_states_scope', {
      for: 'all',
      using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`,
      withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`,
    }),
  ],
).enableRLS()

/**
 * Specific per-platform account bindings (Slot 1 or 2) on a physical Android device.
 * Allows different usernames across TikTok/Shopee/Instagram/Facebook on the same HP.
 * Protected by workspace RLS for non-owner roles (table owner operational queries scope explicitly by `workspace_id`).
 */
export const devicePlatformAccountSlots = pgTable(
  'device_platform_account_slots',
  {
    workspaceId: text('workspace_id').notNull(),
    deviceId: text('device_id').notNull(),
    /** 'tiktok' | 'instagram' | 'facebook' | 'shopee' */
    platform: text('platform').notNull(),
    slotNumber: integer('slot_number').notNull(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    /** 'unchecked' | 'verified' | 'logged_out' | 'mismatch' | 'app_missing' | 'error' */
    sessionStatus: text('session_status').notNull().default('unchecked'),
    detectedHandle: text('detected_handle'),
    statusMessage: text('status_message'),
    verifiedAt: text('verified_at'),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.accountId] }),
    uniqueIndex('device_platform_account_slots_slot_unique').on(
      table.workspaceId,
      table.deviceId,
      table.platform,
      table.slotNumber,
    ),
    index('device_platform_account_slots_device_idx').on(table.workspaceId, table.deviceId),
    foreignKey({
      name: 'device_platform_account_slots_device_fk',
      columns: [table.workspaceId, table.deviceId],
      foreignColumns: [workspaceDevices.workspaceId, workspaceDevices.id],
    }),
    check(
      'device_platform_account_slots_platform_check',
      sql`${table.platform} in ('tiktok', 'instagram', 'facebook', 'shopee')`,
    ),
    check('device_platform_account_slots_slot_check', sql`${table.slotNumber} in (1, 2)`),
    check(
      'device_platform_account_slots_status_check',
      sql`${table.sessionStatus} in ('unchecked', 'verified', 'logged_out', 'mismatch', 'app_missing', 'error')`,
    ),
    pgPolicy('device_platform_account_slots_scope', {
      for: 'all',
      using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`,
      withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`,
    }),
  ],
).enableRLS()

/**
 * Delayed TikTok shopping cart attachment jobs scheduled onto a bound physical Android device.
 * Kept separate from `auto_schedule_stages` to preserve ADR-0026 (cart is never a publication stage).
 */
export const tiktokCartJobs = pgTable(
  'tiktok_cart_jobs',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').references((): AnyPgColumn => workspaces.id, { onDelete: 'restrict' }),
    unggahanId: text('unggahan_id')
      .notNull()
      .references(() => unggahans.id, { onDelete: 'cascade' }),
    contentId: text('content_id')
      .notNull()
      .references(() => contents.id, { onDelete: 'cascade' }),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    deviceId: text('device_id').notNull(),
    scheduledAt: text('scheduled_at').notNull(),
    /** 'scheduled' | 'running' | 'completed' | 'failed' | 'unknown' | 'missed' | 'canceled' */
    status: text('status').notNull().default('scheduled'),
    attemptNumber: integer('attempt_number').notNull().default(1),
    claimHash: text('claim_hash'),
    fence: integer('fence'),
    /** 'claimed' | 'running' | null */
    executionState: text('execution_state'),
    leaseExpiresAt: text('lease_expires_at'),
    failureCode: text('failure_code'),
    failureMessage: text('failure_message'),
    failureScreenshotKey: text('failure_screenshot_key'),
    startedAt: text('started_at'),
    completedAt: text('completed_at'),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    index('tiktok_cart_jobs_device_schedule_idx').on(table.deviceId, table.status, table.scheduledAt),
    index('tiktok_cart_jobs_unggahan_idx').on(table.unggahanId),
    uniqueIndex('tiktok_cart_jobs_active_unggahan_unique')
      .on(table.unggahanId)
      .where(sql`${table.status} in ('scheduled', 'running', 'unknown')`),
    foreignKey({
      name: 'tiktok_cart_jobs_device_fk',
      columns: [table.workspaceId, table.deviceId],
      foreignColumns: [workspaceDevices.workspaceId, workspaceDevices.id],
    }),
    check(
      'tiktok_cart_jobs_status_check',
      sql`${table.status} in ('scheduled', 'running', 'completed', 'failed', 'unknown', 'missed', 'canceled')`,
    ),
    check(
      'tiktok_cart_jobs_execution_state_check',
      sql`${table.executionState} is null or ${table.executionState} in ('claimed', 'running')`,
    ),
    pgPolicy('tiktok_cart_jobs_scope', {
      for: 'all',
      using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`,
      withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`,
    }),
  ],
).enableRLS()

/**
 * Append-only execution audit trail for Mobile MCP uploads and delayed TikTok cart jobs.
 */
export const mobileDeviceExecutionLogs = pgTable(
  'mobile_device_execution_logs',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id'),
    deviceId: text('device_id').notNull(),
    deviceName: text('device_name').notNull(),
    slotNumber: integer('slot_number'),
    /** 'content_upload' | 'tiktok_cart' */
    jobKind: text('job_kind').notNull().default('content_upload'),
    targetId: text('target_id').notNull(),
    contentId: text('content_id'),
    contentCode: text('content_code'),
    platform: text('platform').notNull(),
    accountUsername: text('account_username').notNull(),
    scheduledAt: text('scheduled_at'),
    startedAt: text('started_at'),
    finishedAt: text('finished_at').notNull(),
    durationMs: integer('duration_ms'),
    /** 'published' | 'cart_attached' | 'failed' | 'uncertain' | 'missed' */
    outcome: text('outcome').notNull(),
    resultUrl: text('result_url'),
    failureCode: text('failure_code'),
    failureMessage: text('failure_message'),
    failureScreenshotKey: text('failure_screenshot_key'),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    index('mobile_exec_logs_device_idx').on(table.deviceId, table.createdAt),
    index('mobile_exec_logs_created_idx').on(table.createdAt),
    index('mobile_exec_logs_workspace_outcome_finished_idx').on(
      table.workspaceId,
      table.outcome,
      table.finishedAt,
    ),
    pgPolicy('mobile_device_execution_logs_scope', {
      for: 'all',
      using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`,
      withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`,
    }),
  ],
).enableRLS()

/** One saved version of a calibrated phone flow (ADR-0097). Belongs to exactly one phone. */
export const mobileFlows = pgTable(
  'mobile_flows',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull(),
    deviceId: text('device_id').notNull(),
    platform: text('platform').notNull(),
    kind: text('kind').notNull(),
    version: integer('version').notNull(),
    /** 'draft' = never switched on, 'active' = used for scheduled runs, 'archived' = replaced. */
    status: text('status').notNull().default('draft'),
    steps: jsonb('steps').$type<import('@/connector/protocol/mobile-flow').MobileFlowStep[]>().notNull(),
    note: text('note'),
    createdBy: text('created_by').notNull(),
    /** Last time the connector replayed this version end to end; only tested versions may go live. */
    testedAt: text('tested_at'),
    activatedAt: text('activated_at'),
    activatedBy: text('activated_by'),
    lastSuccessAt: text('last_success_at'),
    failStreak: integer('fail_streak').notNull().default(0),
    brokenStepId: text('broken_step_id'),
    brokenMessage: text('broken_message'),
    /** Set once the same screen mismatch repeats: scheduled runs stop until recalibrated. */
    brokenAt: text('broken_at'),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
  },
  (table) => [
    uniqueIndex('mobile_flows_version_unique').on(
      table.workspaceId,
      table.deviceId,
      table.platform,
      table.kind,
      table.version,
    ),
    uniqueIndex('mobile_flows_active_unique')
      .on(table.workspaceId, table.deviceId, table.platform, table.kind)
      .where(sql`${table.status} = 'active'`),
    foreignKey({
      name: 'mobile_flows_device_fk',
      columns: [table.workspaceId, table.deviceId],
      foreignColumns: [workspaceDevices.workspaceId, workspaceDevices.id],
    }),
    check('mobile_flows_status_check', sql`${table.status} in ('draft', 'active', 'archived')`),
    pgPolicy('mobile_flows_scope', {
      for: 'all',
      using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`,
      withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`,
    }),
  ],
).enableRLS()

/** One pass over a phone flow: the agent learning it, the connector testing it, or a live reading. */
export const mobileFlowRuns = pgTable(
  'mobile_flow_runs',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull(),
    deviceId: text('device_id').notNull(),
    platform: text('platform').notNull(),
    kind: text('kind').notNull(),
    flowId: text('flow_id').references(() => mobileFlows.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull(),
    status: text('status').notNull(),
    steps: jsonb('steps').$type<import('@/lib/mobile-flow-types').FlowRunStep[]>().notNull(),
    unggahanId: text('unggahan_id').references(() => unggahans.id, { onDelete: 'set null' }),
    /** Content whose video, caption and products an upload flow practises with. */
    contentId: text('content_id').references(() => contents.id, { onDelete: 'set null' }),
    /** Account the upload flow opens; the phone must be signed in with it. */
    accountId: text('account_id'),
    /** Set while the example video of a learning session is on the phone. */
    mediaReadyAt: text('media_ready_at'),
    metrics: jsonb('metrics').$type<import('@/connector/protocol/mobile-flow').FlowMetrics>(),
    message: text('message'),
    screenshotKey: text('screenshot_key'),
    /** What was on the phone when a step no longer matched, for whoever repairs that step. */
    failureScreen: text('failure_screen'),
    claimTokenHash: text('claim_token_hash'),
    actor: text('actor').notNull(),
    createdAt: text('created_at').notNull().$defaultFn(nowIso),
    updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
    finishedAt: text('finished_at'),
  },
  (table) => [
    index('mobile_flow_runs_device_idx').on(table.workspaceId, table.deviceId, table.createdAt),
    foreignKey({
      name: 'mobile_flow_runs_device_fk',
      columns: [table.workspaceId, table.deviceId],
      foreignColumns: [workspaceDevices.workspaceId, workspaceDevices.id],
    }),
    check('mobile_flow_runs_mode_check', sql`${table.mode} in ('learn', 'test', 'live')`),
    check(
      'mobile_flow_runs_status_check',
      sql`${table.status} in ('queued', 'running', 'passed', 'failed', 'cancelled')`,
    ),
    pgPolicy('mobile_flow_runs_scope', {
      for: 'all',
      using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`,
      withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`,
    }),
  ],
).enableRLS()

export const workspaceDeviceJobs = pgTable('workspace_device_jobs', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull(),
  deviceId: text('device_id').notNull(),
  accountId: text('account_id').notNull(),
  bindingRevision: integer('binding_revision').notNull(),
  bridgeGeneration: integer('bridge_generation').notNull(),
  expectedUsername: text('expected_username').notNull(),
  platform: text('platform').notNull(),
  status: text('status').notNull().default('queued'),
  fence: integer('fence'),
  claimHash: text('claim_hash'),
  resultHash: text('result_hash'),
  observedUsername: text('observed_username'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  finishedAt: text('finished_at'),
}, table => [
  foreignKey({ name: 'workspace_jobs_device_fk', columns: [table.workspaceId, table.deviceId], foreignColumns: [workspaceDevices.workspaceId, workspaceDevices.id] }),
  foreignKey({ name: 'workspace_jobs_account_fk', columns: [table.workspaceId, table.accountId], foreignColumns: [accounts.workspaceId, accounts.id] }),
  check('workspace_jobs_status_check', sql`${table.status} in ('queued', 'running', 'matched', 'mismatch', 'needs_action', 'unknown', 'cancelled')`),
  pgPolicy('workspace_device_jobs_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

/** Fixed-package staging launch, separate from account verification jobs. */
export const workspaceLaunchJobs = pgTable('workspace_launch_jobs', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull(),
  delegationId: text('delegation_id').notNull(),
  deviceId: text('device_id').notNull(),
  operationId: text('operation_id').notNull(),
  bridgeGeneration: integer('bridge_generation').notNull(),
  status: text('status').notNull().default('queued'),
  fence: integer('fence'),
  claimHash: text('claim_hash'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
}, table => [
  // Different operation IDs must not reset the one-launch budget.
  uniqueIndex('workspace_launch_one_per_grant').on(table.workspaceId, table.delegationId),
  foreignKey({ name: 'workspace_launch_approved_device_fk', columns: [table.workspaceId, table.delegationId, table.deviceId], foreignColumns: [agentDelegationDevices.workspaceId, agentDelegationDevices.delegationId, agentDelegationDevices.deviceId] }),
  check('workspace_launch_status_check', sql`${table.status} in ('queued', 'claimed', 'dispatch_authorized', 'foreground_verified', 'foreground_unverified', 'cancelled', 'unknown')`),
  check('workspace_launch_claim_check', sql`(${table.claimHash} is null and ${table.fence} is null and ${table.status} in ('queued', 'cancelled')) or (${table.claimHash} is not null and ${table.claimHash} ~ '^[a-f0-9]{64}$' and ${table.fence} is not null and ${table.fence} > 0 and ${table.status} <> 'queued')`),
  check('workspace_launch_operation_check', sql`${table.operationId} ~ '^[A-Za-z0-9_-]{1,100}$' and ${table.bridgeGeneration} > 0`),
  pgPolicy('workspace_launch_jobs_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

/** Native discovery and operations stay bound to one authenticated bridge generation. */
export const nativeMobileSessions = pgTable('native_mobile_sessions', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull(),
  bridgeId: text('bridge_id').notNull(),
  generation: integer('generation').notNull(),
  catalogDigest: text('catalog_digest').notNull(),
  catalogEncrypted: text('catalog_encrypted').notNull(),
  expiresAt: text('expires_at').notNull(),
  revokedAt: text('revoked_at'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
}, table => [
  uniqueIndex('native_mobile_session_scope_unique').on(table.workspaceId, table.id),
  foreignKey({ name: 'native_mobile_session_bridge_fk', columns: [table.workspaceId, table.bridgeId], foreignColumns: [workspaceBridges.workspaceId, workspaceBridges.id] }),
  check('native_mobile_session_binding_check', sql`${table.generation} > 0 and ${table.catalogDigest} ~ '^[a-f0-9]{64}$'`),
  pgPolicy('native_mobile_session_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

/** Opaque MCP client sessions prevent JSON-RPC IDs from colliding across client restarts. */
export const nativeMcpClientSessions = pgTable('native_mcp_client_sessions', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull(),
  connectorSessionId: text('connector_session_id').notNull(),
  delegationId: text('delegation_id').notNull(),
  identityId: text('identity_id').notNull(),
  accessTokenHash: text('access_token_hash').notNull(),
  handleHash: text('handle_hash').notNull(),
  expiresAt: text('expires_at').notNull(),
  revokedAt: text('revoked_at'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
}, table => [
  uniqueIndex('native_mcp_client_handle_unique').on(table.handleHash),
  uniqueIndex('native_mcp_client_scope_unique').on(table.workspaceId, table.id),
  foreignKey({ name: 'native_mcp_client_connector_fk', columns: [table.workspaceId, table.connectorSessionId], foreignColumns: [nativeMobileSessions.workspaceId, nativeMobileSessions.id] }),
  foreignKey({ name: 'native_mcp_client_grant_fk', columns: [table.workspaceId, table.delegationId], foreignColumns: [agentDelegations.workspaceId, agentDelegations.id] }),
  check('native_mcp_client_hash_check', sql`${table.accessTokenHash} ~ '^[a-f0-9]{64}$' and ${table.handleHash} ~ '^[a-f0-9]{64}$'`),
  pgPolicy('native_mcp_client_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

/** Exact native-operation approval; never an unrestricted host or filesystem grant. */
export const nativeOperationConsents = pgTable('native_operation_consents', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull(),
  connectorSessionId: text('connector_session_id').notNull(),
  clientSessionId: text('client_session_id').notNull(),
  operationId: text('operation_id').notNull(),
  identityId: text('identity_id').notNull(),
  commandDigest: text('command_digest').notNull(),
  authorityDigest: text('authority_digest').notNull(),
  expiresAt: text('expires_at').notNull(),
  revokedAt: text('revoked_at'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
}, table => [
  uniqueIndex('native_operation_consent_unique').on(table.workspaceId, table.clientSessionId, table.operationId),
  foreignKey({ name: 'native_operation_consent_connector_fk', columns: [table.workspaceId, table.connectorSessionId], foreignColumns: [nativeMobileSessions.workspaceId, nativeMobileSessions.id] }),
  foreignKey({ name: 'native_operation_consent_client_fk', columns: [table.workspaceId, table.clientSessionId], foreignColumns: [nativeMcpClientSessions.workspaceId, nativeMcpClientSessions.id] }),
  check('native_operation_consent_digest_check', sql`${table.commandDigest} ~ '^[a-f0-9]{64}$' and ${table.authorityDigest} ~ '^[a-f0-9]{64}$'`),
  pgPolicy('native_operation_consent_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

/** Immutable native command proposals, reviewed only by the delegated human browser session. */
export const nativeOperationRequests = pgTable('native_operation_requests', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull(),
  clientSessionId: text('client_session_id').notNull(),
  operationId: text('operation_id').notNull(),
  identityId: text('identity_id').notNull(),
  admissionDigest: text('admission_digest').notNull(),
  admissionEncrypted: text('admission_encrypted').notNull(),
  status: text('status').notNull().default('pending'),
  consentId: text('consent_id').references(() => nativeOperationConsents.id, { onDelete: 'restrict' }),
  expiresAt: text('expires_at').notNull(),
  decidedAt: text('decided_at'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
}, table => [
  uniqueIndex('native_operation_request_unique').on(table.workspaceId, table.clientSessionId, table.operationId),
  foreignKey({ name: 'native_operation_request_client_fk', columns: [table.workspaceId, table.clientSessionId], foreignColumns: [nativeMcpClientSessions.workspaceId, nativeMcpClientSessions.id] }),
  check('native_operation_request_digest_check', sql`${table.admissionDigest} ~ '^[a-f0-9]{64}$'`),
  check('native_operation_request_state_check', sql`${table.status} in ('pending','approved','denied','revoked')`),
  pgPolicy('native_operation_request_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

/** Operator-owned resource permissions, scoped to one authenticated client/connector session. */
export const nativeResourceOwnerships = pgTable('native_resource_ownerships', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull(),
  connectorSessionId: text('connector_session_id').notNull(),
  clientSessionId: text('client_session_id').notNull(),
  identityId: text('identity_id').notNull(),
  authorityDigest: text('authority_digest').notNull(),
  ownershipDigest: text('ownership_digest').notNull(),
  ownershipEncrypted: text('ownership_encrypted').notNull(),
  expiresAt: text('expires_at').notNull(),
  revokedAt: text('revoked_at'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
}, table => [
  uniqueIndex('native_resource_ownership_client_unique').on(table.workspaceId, table.clientSessionId),
  foreignKey({ name: 'native_resource_ownership_connector_fk', columns: [table.workspaceId, table.connectorSessionId], foreignColumns: [nativeMobileSessions.workspaceId, nativeMobileSessions.id] }),
  foreignKey({ name: 'native_resource_ownership_client_fk', columns: [table.workspaceId, table.clientSessionId], foreignColumns: [nativeMcpClientSessions.workspaceId, nativeMcpClientSessions.id] }),
  check('native_resource_ownership_digest_check', sql`${table.authorityDigest} ~ '^[a-f0-9]{64}$' and ${table.ownershipDigest} ~ '^[a-f0-9]{64}$'`),
  pgPolicy('native_resource_ownership_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

export const nativeMobileJobs = pgTable('native_mobile_jobs', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull(),
  sessionId: text('session_id').notNull(),
  operationId: text('operation_id').notNull(),
  digest: text('digest').notNull(),
  commandEncrypted: text('command_encrypted').notNull(),
  authorityEncrypted: text('authority_encrypted').notNull(),
  status: text('status').notNull().default('queued'),
  claimHash: text('claim_hash'),
  leaseExpiresAt: text('lease_expires_at'),
  resultDigest: text('result_digest'),
  resultEncrypted: text('result_encrypted'),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
}, table => [
  foreignKey({ name: 'native_mobile_job_session_fk', columns: [table.workspaceId, table.sessionId], foreignColumns: [nativeMobileSessions.workspaceId, nativeMobileSessions.id] }),
  uniqueIndex('native_mobile_operation_unique').on(table.workspaceId, table.sessionId, table.operationId),
  check('native_mobile_job_digest_check', sql`${table.digest} ~ '^[a-f0-9]{64}$'`),
  check('native_mobile_job_state_check', sql`${table.status} in ('queued','claimed','dispatch_authorized','completed','failed','cancelled','unknown')`),
  check('native_mobile_job_claim_check', sql`(${table.claimHash} is null and ${table.leaseExpiresAt} is null and ${table.status} in ('queued','cancelled')) or (${table.claimHash} is not null and ${table.claimHash} ~ '^[a-f0-9]{64}$' and ${table.leaseExpiresAt} is not null and ${table.status} <> 'queued')`),
  pgPolicy('native_mobile_job_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()

/** Staging catalog commands must not consume or extend the legacy one-launch grant. */
export const workspaceMobileCommands = pgTable('workspace_mobile_commands', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull(),
  delegationId: text('delegation_id').notNull(),
  deviceId: text('device_id').notNull(),
  operationId: text('operation_id').notNull(),
  bridgeGeneration: integer('bridge_generation').notNull(),
  tool: text('tool').notNull(),
  digest: text('digest').notNull(),
  argumentsEncrypted: text('arguments_encrypted').notNull(),
  resultEncrypted: text('result_encrypted'),
  resultDigest: text('result_digest'),
  expiresAt: text('expires_at').notNull(),
  status: text('status').notNull().default('queued'),
  fence: integer('fence'),
  claimHash: text('claim_hash'),
}, table => [
  check('workspace_mobile_status_check', sql`${table.status} in ('queued', 'claimed', 'dispatch_authorized', 'completed', 'failed', 'cancelled', 'unknown')`),
  check('workspace_mobile_claim_check', sql`(${table.fence} is null and ${table.claimHash} is null and ${table.status} in ('queued', 'cancelled')) or (${table.fence} is not null and ${table.fence} > 0 and ${table.claimHash} is not null and ${table.claimHash} ~ '^[a-f0-9]{64}$' and ${table.status} <> 'queued')`),
  uniqueIndex('workspace_mobile_operation_unique').on(table.workspaceId, table.delegationId, table.operationId),
  foreignKey({ name: 'workspace_mobile_approved_device_fk', columns: [table.workspaceId, table.delegationId, table.deviceId], foreignColumns: [agentDelegationDevices.workspaceId, agentDelegationDevices.delegationId, agentDelegationDevices.deviceId] }),
  check('workspace_mobile_operation_check', sql`${table.operationId} ~ '^[A-Za-z0-9_-]{1,100}$' and ${table.digest} ~ '^[a-f0-9]{64}$' and ${table.bridgeGeneration} > 0`),
  pgPolicy('workspace_mobile_commands_scope', { for: 'all', using: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')`, withCheck: sql`${table.workspaceId} = nullif(current_setting('app.workspace_id', true), '')` }),
]).enableRLS()
