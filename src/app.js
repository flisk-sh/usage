// usage.flisk.si:
//   Intake.report(reports)   a Flisk product, over its Cloudflare binding, says what it did (worker.js)
//   GET /service/usage       Platform and Connectors, for a person: ?days=30
//   GET, DELETE /person-data Flisk Account: a person downloads or deletes what is kept about them
//   GET /fs1/check           flisk-sh/secrets tests a new key here before the caller gets it
//   GET /prices, /openapi.json, /healthz   for anyone
import openapi from './openapi.json' with { type: 'json' };
import { CALLERS } from './callers.js';
import { firstDay, KEEP_MONTHS, totalsOf } from './person-object.js';
import { CALLERS as PERSON_CALLERS, personData } from './person-data.js';
import { PRICES } from './prices.js';
import { MAX_REPORTS, validate } from './report.js';
import * as jwt from './service-jwt.js';

const DAY = 86_400_000;
const MAX_DAYS = 400;
const BACKUP_DAYS = 30;
const SCREEN = 'https://platform.flisk.si/usage';

const answer = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const refuse = (status, code, message) => answer({ error: { code, message } }, status);
// In the EU, and one for each person. Work of Flisk itself, such as Gardener's, has no person and is kept apart.
const objectOf = (env, person) => env.PEOPLE.jurisdiction('eu').getByName(person === null ? 'flisk' : `github:${person}`);
const deletionsOf = (env) => env.DELETIONS.jurisdiction('eu').getByName('all');

/** One product's reports about one piece of work. `app` comes from the binding, so a product can only write its own rows. */
export async function report(env, props, given, now = Date.now()) {
  const app = props?.app;
  if (typeof app !== 'string' || !/^[a-z0-9-]{1,40}$/.test(app)) return { ok: false, error: 'this binding does not name its app' };
  const list = Array.isArray(given) ? given : [given];
  if (!list.length || list.length > MAX_REPORTS) return { ok: false, error: `send 1 to ${MAX_REPORTS} reports` };
  const reports = [];
  for (const one of list) {
    const { report: good, error } = validate(one, now);
    if (error) {
      console.warn(JSON.stringify({ report: 'refused', app, error }));
      return { ok: false, error };
    }
    reports.push(good);
  }
  if (new Set(reports.map((r) => r.person)).size > 1) return { ok: false, error: 'the reports of one call are about one person' };
  return { ok: true, added: await objectOf(env, reports[0].person).add(app, reports, now) };
}

async function readUsage(request, env, now) {
  let who;
  try {
    const token = jwt.serviceJwtOf(request);
    if (!token) return refuse(401, 'no_token', `Only other Flisk services can ask this. Your own usage is on ${SCREEN}`);
    who = await jwt.verifyServiceJwt(token, { callers: jwt.callersWithKeys(CALLERS, env), aud: env.PUBLIC_ORIGIN, action: 'usage_read', now: Math.floor(now / 1000) });
  } catch (e) {
    if (!(e instanceof jwt.ServiceJwtError)) throw e;
    console.warn(JSON.stringify({ service: 'refused', action: 'usage_read', reason: e.reason }));
    return refuse(401, 'token', 'This token is not accepted here.');
  }
  // A name can pass to somebody else, so the number says whose rows these are.
  if (!who.githubId) return refuse(403, 'no_github_id', 'The token does not say the GitHub id.');
  const asked = new URL(request.url).searchParams.get('days') ?? '30';
  const count = /^\d{1,3}$/.test(asked) ? Number(asked) : 0;
  if (count < 1 || count > MAX_DAYS) return refuse(400, 'bad_days', `days must be a whole number from 1 to ${MAX_DAYS}.`);
  const day = (t) => new Date(t).toISOString().slice(0, 10);
  const from = [day(now - (count - 1) * DAY), firstDay(now)].sort((a, b) => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0))[1];
  const to = day(now);
  const days = await objectOf(env, who.githubId).read(from, to);
  return answer({ from, to, currency: 'USD', totals: totalsOf(days), days });
}

async function checkKey(request, env, now) {
  const testers = Object.fromEntries(Object.keys({ ...CALLERS, ...PERSON_CALLERS }).map((iss) => [iss, { actions: ['check'], why: ['cleanup'] }]));
  try {
    const token = jwt.serviceJwtOf(request);
    return Boolean(token && await jwt.verifyServiceJwt(token, { callers: jwt.callersWithKeys(testers, env), aud: env.PUBLIC_ORIGIN, action: 'check', now: Math.floor(now / 1000) }));
  } catch (e) {
    if (e instanceof jwt.ServiceJwtError) return false;
    throw e;
  }
}

const person = (request, env, now) => personData(request, {
  jwt, env, now, service: 'usage', origin: env.PUBLIC_ORIGIN,
  read: ({ githubId }) => objectOf(env, githubId).everything(),
  async remove({ githubId }) {
    await objectOf(env, githubId).remove();
    const until = new Date(now + BACKUP_DAYS * DAY).toISOString().slice(0, 10);
    return { status: 'completed', stays: [{ what: "Copies in our provider's backups", why: 'They cannot be deleted one by one. They expire by themselves.', until }] };
  },
  firstUse: ({ jti, exp }) => deletionsOf(env).firstUse(jti, exp, now),
  countDelete: ({ githubId }) => deletionsOf(env).count(githubId, now),
  recent: () => deletionsOf(env).recent(now),
});

const OPEN = {
  '/healthz': () => answer({ ok: true }),
  '/prices': () => answer({ ...PRICES, kept_months: KEEP_MONTHS }),
  '/openapi.json': () => answer(openapi),
  '/': () => Response.redirect(SCREEN, 302),
};

export async function handle(request, env, now = Date.now()) {
  const { pathname } = new URL(request.url);
  const asked = await person(request, env, now);
  if (asked) return asked;
  if (request.method !== 'GET' && request.method !== 'HEAD') return refuse(405, 'method', 'Use GET.');
  if (pathname === '/fs1/check') return new Response(null, { status: (await checkKey(request, env, now)) ? 204 : 401, headers: { 'cache-control': 'no-store' } });
  if (pathname === '/service/usage') return readUsage(request, env, now);
  return Object.hasOwn(OPEN, pathname) ? OPEN[pathname]() : refuse(404, 'not_found', 'There is no such address.');
}
