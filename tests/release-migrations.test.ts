import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'

describe('release migrations on existing discussion data', () => {
  it('preserves historical messages, initializes the baseline and backfills eligible followers without notifications', async () => {
    const client = new PGlite()
    try {
      // Minimal pre-0062 schema isolates the actual upgrade SQL from ORM defaults.
      await client.exec(`
        CREATE TABLE app_settings (key text PRIMARY KEY, value text NOT NULL, updated_at text NOT NULL);
        CREATE TABLE team_members (id text PRIMARY KEY, type text, status text, role text);
        CREATE TABLE freelance_submissions (id text PRIMARY KEY, freelancer_profile_id text);
        CREATE TABLE freelance_submission_revisions (id text PRIMARY KEY);
        CREATE TABLE freelance_discussion_messages (id text PRIMARY KEY, submission_id text, source_revision_id text, staff_id text, author_kind text, review_event_id text, body text);
        CREATE TABLE freelance_review_events (submission_id text, reviewer_id text);
        CREATE TABLE freelance_import_attempts (id text PRIMARY KEY, status text);
        INSERT INTO team_members VALUES ('active','human','active','editor'), ('archived','human','archived','admin');
        INSERT INTO freelance_submissions VALUES ('submission','creator');
        INSERT INTO freelance_submission_revisions VALUES ('revision');
        INSERT INTO freelance_discussion_messages VALUES ('old-message','submission','revision','active','staff',NULL,'Historical comment');
        INSERT INTO freelance_review_events VALUES ('submission','active'), ('submission','archived');
        INSERT INTO freelance_import_attempts VALUES ('old-import','ready');
      `)
      const notifications: string[] = []
      const stop = await client.listen('creator_space_messages', payload => notifications.push(payload))
      try {
        for (const file of ['0062_red_mulholland_black', '0063_parallel_mister_fear', '0064_good_sugar_man', '0065_equal_vermin']) {
          await client.exec(readFileSync(new URL(`../drizzle/${file}.sql`, import.meta.url), 'utf8'))
        }
        expect((await client.query('SELECT value FROM app_settings WHERE key = $1', ['discussion_unread_baseline'])).rows).toEqual([{ value: '1' }])
        expect((await client.query('SELECT staff_id, after_ordinal::text FROM freelance_discussion_followers')).rows).toEqual([{ staff_id: 'active', after_ordinal: '1' }])
        expect((await client.query('SELECT id, body, submission_event FROM freelance_discussion_messages')).rows).toEqual([{ id: 'old-message', body: 'Historical comment', submission_event: null }])
        expect((await client.query('SELECT status, progress FROM freelance_import_attempts')).rows).toEqual([{ status: 'ready', progress: null }])
        expect(notifications).toEqual([])
        await client.exec(`INSERT INTO freelance_discussion_messages (id, submission_id, source_revision_id, author_kind, body, submission_event) VALUES ('new-message','submission','revision','freelancer','Need Review','revised')`)
        expect((await client.query('SELECT ordinal::text FROM freelance_discussion_messages WHERE id = $1', ['new-message'])).rows).toEqual([{ ordinal: '2' }])
        await expect(client.exec(`INSERT INTO freelance_discussion_messages (id, source_revision_id, author_kind, submission_event) VALUES ('duplicate','revision','freelancer','submitted')`)).rejects.toThrow()
      } finally { await stop() }
    } finally { await client.close() }
  })
})
