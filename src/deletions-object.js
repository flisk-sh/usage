// Counts deletions and remembers used tokens, as person-data.js asks. It forgets everything an hour after the last one.
import { DurableObject } from 'cloudflare:workers';

const HOUR = 3_600_000;

export class Deletions extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.storage = ctx.storage;
  }
  rows(query, ...args) {
    this.storage.sql.exec('CREATE TABLE IF NOT EXISTS tokens (jti TEXT PRIMARY KEY, exp INTEGER NOT NULL)');
    this.storage.sql.exec('CREATE TABLE IF NOT EXISTS people (id INTEGER PRIMARY KEY, at INTEGER NOT NULL)');
    return this.storage.sql.exec(query, ...args).toArray();
  }
  async firstUse(jti, exp, now) {
    this.rows('DELETE FROM tokens WHERE exp <= ?', now / 1000);
    const first = this.rows('INSERT INTO tokens (jti, exp) VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING jti', jti, exp).length === 1;
    await this.storage.setAlarm(now + HOUR);
    return first;
  }
  recent(now) {
    this.rows('DELETE FROM people WHERE at <= ?', now - HOUR);
    return this.rows('SELECT COUNT(*) AS n FROM people')[0].n;
  }
  async count(person, now) {
    this.rows('INSERT INTO people (id, at) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET at = excluded.at', person, now);
    await this.storage.setAlarm(now + HOUR);
    return this.recent(now);
  }
  async alarm() { await this.storage.deleteAll(); }
}
