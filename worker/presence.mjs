import { DurableObject } from 'cloudflare:workers';
import { ACTIVE_MS, SESSION_MS } from './kiosk.mjs';

const MIN_HEARTBEAT_MS = 10_000;
const MAX_VENUE_WRITES = 600;

export class KioskPresence extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.context = ctx;
    this.storage = ctx.storage;
    this.sql = this.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS enrollment (id TEXT PRIMARY KEY, token TEXT NOT NULL, expires INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS heartbeat (id TEXT PRIMARY KEY, seen INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS venue_limit (slot INTEGER PRIMARY KEY CHECK (slot = 1), minute INTEGER NOT NULL, writes INTEGER NOT NULL)');
  }

  revoke(id) {
    this.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM heartbeat WHERE id = ?', id);
      this.sql.exec('DELETE FROM enrollment WHERE id = ?', id);
    });
  }

  async enroll(id, hash) {
    const expires = Date.now() + SESSION_MS;
    this.storage.transactionSync(() => {
      this.sql.exec('INSERT OR REPLACE INTO enrollment VALUES (?, ?, ?)', id, hash, expires);
      this.sql.exec('DELETE FROM heartbeat WHERE id = ?', id);
    });
    await this.ensureAlarm(expires);
  }

  async heartbeat(id, hash) {
    const now = Date.now();
    const result = this.storage.transactionSync(() => {
      const entry = this.sql.exec('SELECT id FROM enrollment WHERE id = ? AND token = ? AND expires > ?', id, hash, now).toArray()[0];
      if (!entry) return 401;
      const prior = this.sql.exec('SELECT seen FROM heartbeat WHERE id = ?', id).toArray()[0];
      if (prior && now - prior.seen < MIN_HEARTBEAT_MS) return 204;
      const minute = Math.floor(now / 60_000);
      const bucket = this.sql.exec('SELECT writes FROM venue_limit WHERE slot = 1 AND minute = ?', minute).toArray()[0];
      if (bucket && bucket.writes >= MAX_VENUE_WRITES) return 429;
      this.sql.exec('INSERT OR REPLACE INTO venue_limit VALUES (1, ?, ?)', minute, (bucket?.writes ?? 0) + 1);
      this.sql.exec('INSERT OR REPLACE INTO heartbeat VALUES (?, ?)', id, now);
      return 204;
    });
    if (result === 204) await this.ensureAlarm(now + ACTIVE_MS);
    return result;
  }

  stats() {
    const now = Date.now();
    const { active } = this.sql.exec(
      'SELECT COUNT(*) AS active FROM heartbeat JOIN enrollment USING (id) WHERE seen > ? AND expires > ?',
      now - ACTIVE_MS, now,
    ).one();
    return { active, updatedAt: new Date(now).toISOString() };
  }

  async ensureAlarm(time) {
    await this.context.blockConcurrencyWhile(async () => {
      const alarm = await this.storage.getAlarm();
      if (alarm === null || time < alarm) await this.storage.setAlarm(time);
    });
  }

  async alarm() {
    const now = Date.now();
    const next = this.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM heartbeat WHERE seen <= ?', now - ACTIVE_MS);
      this.sql.exec('DELETE FROM heartbeat WHERE id IN (SELECT id FROM enrollment WHERE expires <= ?)', now);
      this.sql.exec('DELETE FROM enrollment WHERE expires <= ?', now);
      const { seen } = this.sql.exec('SELECT MIN(seen) AS seen FROM heartbeat').one();
      const { expires } = this.sql.exec('SELECT MIN(expires) AS expires FROM enrollment').one();
      return Math.min(seen === null ? Infinity : seen + ACTIVE_MS, expires ?? Infinity);
    });
    if (Number.isFinite(next)) await this.ensureAlarm(next);
  }
}
