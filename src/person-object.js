// What one person used: totals for each day, in an object of their own (docs/adr/0001). It keeps no single report.
import { DurableObject } from 'cloudflare:workers';
import { NO_PRICE, PICO, priceOf } from './prices.js';
import { OLDEST, PAYS } from './report.js';

const DAY = 86_400_000;
const ID_DAYS = OLDEST + DAY / 24; // an hour longer than a report may be old, so that none is counted twice
export const KEEP_MONTHS = 13;
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS days (
    day TEXT NOT NULL, app TEXT NOT NULL, team TEXT NOT NULL, project TEXT NOT NULL, meter TEXT NOT NULL, model TEXT NOT NULL,
    provider TEXT NOT NULL, pays TEXT NOT NULL, how TEXT NOT NULL, price INTEGER NOT NULL, amount INTEGER NOT NULL,
    PRIMARY KEY (day, app, team, project, meter, model, provider, pays, how, price)) WITHOUT ROWID`,
  'CREATE TABLE IF NOT EXISTS ids (app TEXT NOT NULL, id TEXT NOT NULL, meter TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (app, id, meter)) WITHOUT ROWID',
];
/** The first day that is still kept. */
export function firstDay(now) {
  const d = new Date(now);
  const [year, month] = [d.getUTCFullYear(), d.getUTCMonth() - KEEP_MONTHS];
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate(); // 13 months before 31 March is the last day of February
  return new Date(Date.UTC(year, month, Math.min(d.getUTCDate(), last))).toISOString().slice(0, 10);
}

export class Person extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.storage = ctx.storage;
  }
  rows(query, ...args) { return this.storage.sql.exec(query, ...args).toArray(); }
  // Not in the constructor: only looking at somebody's page must not store anything for them.
  exists() { return this.rows("SELECT 1 FROM sqlite_master WHERE name = 'days'").length === 1; }

  /** Adds reports of one product. Returns how many are new: the same id and meter counts once. */
  async add(app, reports, now) {
    const added = this.storage.transactionSync(() => {
      for (const table of SCHEMA) this.rows(table);
      let count = 0;
      for (const r of reports) {
        if (!this.rows('INSERT INTO ids (app, id, meter, at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id', app, r.id, r.meter, now).length) continue;
        this.rows(`INSERT INTO days (day, app, team, project, meter, model, provider, pays, how, price, amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT DO UPDATE SET amount = amount + excluded.amount`, r.day, app, r.team, r.project, r.meter, r.model, r.provider, r.pays, r.how, priceOf(r), r.amount);
        count++;
      }
      return count;
    });
    // After a quiet time the alarm can be a month away, and the new ids must not wait for that.
    const alarm = await this.storage.getAlarm();
    if (alarm === null || alarm > now + DAY) await this.storage.setAlarm(now + DAY);
    return added;
  }

  /** The days from `from` to `to`, both included. `usd` is null when a thing has no price. */
  read(from, to) {
    if (!this.exists()) return [];
    return this.rows('SELECT * FROM days WHERE day BETWEEN ? AND ? ORDER BY day, app, team, project, meter, model, provider, pays, how, price', from, to)
      .map(({ price, ...row }) => ({ ...row, usd: price === NO_PRICE ? null : (row.amount * price) / PICO }));
  }

  /** Everything that is stored, for the person's own copy: also what waits for the next clean-up. */
  everything() {
    return { days: this.read('', '9999-12-31'), counted: this.exists() ? this.rows('SELECT app, id, meter, at FROM ids ORDER BY at, app, id, meter').map((r) => ({ ...r, at: new Date(r.at).toISOString() })) : [] };
  }

  async remove() {
    await this.storage.deleteAlarm();
    await this.storage.deleteAll();
  }

  // Cleans up by itself. An object with nothing left is gone.
  async alarm() {
    const now = Date.now();
    if (!this.exists()) return;
    this.rows('DELETE FROM ids WHERE at <= ?', now - ID_DAYS);
    this.rows('DELETE FROM days WHERE day < ?', firstDay(now));
    const ids = this.rows('SELECT 1 FROM ids LIMIT 1').length;
    const oldest = this.rows('SELECT MIN(day) AS day FROM days')[0].day;
    if (ids) await this.storage.setAlarm(now + DAY);
    // Nobody is reporting: the next thing to do is on the day after the oldest day ends. A month is the longest it waits.
    else if (oldest) await this.storage.setAlarm(now + (oldest <= firstDay(now + 30 * DAY) ? DAY : 30 * DAY));
    else await this.storage.deleteAll();
  }
}

/** What the days are worth, one sum for each way to pay. They are never added together. */
export function totalsOf(days) {
  const totals = Object.fromEntries(PAYS.map((pays) => [pays, { usd: 0, without_price: 0, amounts: {} }]));
  for (const d of days) {
    const t = totals[d.pays];
    if (d.usd === null) t.without_price++;
    else t.usd += d.usd;
    t.amounts[d.meter] = (t.amounts[d.meter] ?? 0) + d.amount;
  }
  return totals;
}
