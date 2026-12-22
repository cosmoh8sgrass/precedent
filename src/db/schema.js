import { migrationRunner } from '@forge/sql';
import { kvs } from '@forge/kvs';
import { installation } from '../util/installation.js';

const SCHEMA_VERSION = 3;
const VERSION_KEY = 'schema:version';

// ISO-8601 strings are stored instead of DATETIME: Forge SQL returns dates as strings anyway,
// and ISO strings sort correctly without time-zone conversion surprises.
const migrations = migrationRunner
  .enqueue(
    'v001_create_decisions',
    `CREATE TABLE IF NOT EXISTS decisions (
      id INT PRIMARY KEY AUTO_INCREMENT,
      title VARCHAR(255) NOT NULL,
      statement TEXT NOT NULL,
      rationale TEXT,
      alternatives TEXT,
      consequences TEXT,
      status VARCHAR(20) NOT NULL,
      watch_terms TEXT,
      tags TEXT,
      deciders TEXT,
      decided_at VARCHAR(32),
      review_by VARCHAR(32),
      source_type VARCHAR(30) NOT NULL,
      source_ref VARCHAR(255),
      source_url VARCHAR(1024),
      superseded_by INT,
      created_by VARCHAR(128),
      created_at VARCHAR(32) NOT NULL,
      updated_at VARCHAR(32) NOT NULL,
      seq INT NOT NULL DEFAULT 1,
      is_sample TINYINT NOT NULL DEFAULT 0,
      INDEX idx_decisions_status (status)
    )`
  )
  .enqueue(
    'v002_create_anchors',
    `CREATE TABLE IF NOT EXISTS anchors (
      id INT PRIMARY KEY AUTO_INCREMENT,
      decision_id INT NOT NULL,
      kind VARCHAR(20) NOT NULL,
      ref VARCHAR(255) NOT NULL,
      label VARCHAR(255),
      INDEX idx_anchors_lookup (kind, ref),
      INDEX idx_anchors_decision (decision_id)
    )`
  )
  .enqueue(
    'v003_create_checks',
    `CREATE TABLE IF NOT EXISTS checks (
      id INT PRIMARY KEY AUTO_INCREMENT,
      decision_id INT NOT NULL,
      issue_id VARCHAR(32) NOT NULL,
      issue_key VARCHAR(64) NOT NULL,
      issue_summary VARCHAR(512),
      verdict VARCHAR(20) NOT NULL,
      source VARCHAR(20) NOT NULL,
      explanation TEXT,
      matched_terms TEXT,
      actor VARCHAR(128),
      created_at VARCHAR(32) NOT NULL,
      INDEX idx_checks_issue (issue_id),
      INDEX idx_checks_decision (decision_id)
    )`
  )
  .enqueue(
    'v004_create_candidates',
    `CREATE TABLE IF NOT EXISTS candidates (
      id INT PRIMARY KEY AUTO_INCREMENT,
      source_type VARCHAR(30) NOT NULL,
      source_ref VARCHAR(191) NOT NULL,
      source_url VARCHAR(1024),
      issue_id VARCHAR(32),
      issue_key VARCHAR(64),
      issue_summary VARCHAR(512),
      excerpt TEXT NOT NULL,
      suggested_title VARCHAR(255),
      author VARCHAR(128),
      status VARCHAR(20) NOT NULL,
      decision_id INT,
      created_at VARCHAR(32) NOT NULL,
      UNIQUE KEY uq_candidates_source (source_type, source_ref),
      INDEX idx_candidates_status (status)
    )`
  )
  .enqueue(
    'v005_create_events',
    `CREATE TABLE IF NOT EXISTS events (
      id INT PRIMARY KEY AUTO_INCREMENT,
      decision_id INT NOT NULL,
      type VARCHAR(30) NOT NULL,
      actor VARCHAR(128),
      detail TEXT,
      created_at VARCHAR(32) NOT NULL,
      INDEX idx_events_decision (decision_id)
    )`
  )
  // Jira sends "created" and "updated" for the same new work item within milliseconds. A unique
  // key on automatic flags lets the database, not timing, decide which run raises the flag.
  .enqueue('v006_checks_dedupe_column', 'ALTER TABLE checks ADD COLUMN IF NOT EXISTS dedupe_key VARCHAR(96) NULL')
  .enqueue('v007_checks_dedupe_index', 'CREATE UNIQUE INDEX IF NOT EXISTS uq_checks_dedupe ON checks (dedupe_key)')
  .enqueue(
    'v008_create_plan_checks',
    `CREATE TABLE IF NOT EXISTS plan_checks (
      id INT PRIMARY KEY AUTO_INCREMENT,
      caller VARCHAR(20) NOT NULL,
      stopped_by TEXT,
      created_at VARCHAR(32) NOT NULL
    )`
  );

const checked = new Map();

/**
 * Applies pending migrations once per site and running container. Resolves to true when there was something
 * to apply. Called from the install trigger, beside every request (a user can open the app before
 * the install event has been processed), and by a query that failed, which may have run too early.
 */
export function ensureSchema() {
  const site = installation();
  if (!checked.has(site)) {
    checked.set(
      site,
      bringUpToDate().catch((error) => {
        checked.delete(site);
        throw error;
      })
    );
  }
  return checked.get(site);
}

async function bringUpToDate() {
  if ((await kvs.get(VERSION_KEY)) === SCHEMA_VERSION) return false;
  await migrations.run();
  await kvs.set(VERSION_KEY, SCHEMA_VERSION);
  return true;
}
