import { afterEach, beforeEach, expect, setSystemTime, spyOn, test } from 'bun:test';
import { HOST, world } from './world.js';

const { handle, report } = await import('../src/app.js');
const { firstDay } = await import('../src/person-object.js');
const { Intake } = await import('../src/worker.js');

const NOW = Date.parse('2026-12-30T12:00:00Z');
const DAY = 86_400_000;
const MODEL = '@cf/google/gemma-4-26b-a4b-it'; // $0.10 and $0.30 per million tokens
const tokens = (id, amount = 1000, more = {}) => ({ id, person: 7, at: NOW, meter: 'tokens_in', amount, model: MODEL, pays: 'flisk', ...more });
const send = (w, reports, { app = 'chat', now = NOW } = {}) => report(w.env, { app }, reports, now);
async function call(w, path, { iss = 'platform', action = 'usage_read', method = 'GET', now = NOW, token, ...rest } = {}) {
  const jwt = token ?? await w.token(iss, action, { now, ...rest });
  const res = await handle(new Request(HOST + path, { method, headers: { authorization: `Bearer ${jwt}` } }), w.env, now);
  return { status: res.status, body: await res.json().catch(() => null) };
}
const read = async (w, o) => (await call(w, '/service/usage?days=30', o)).body;

const quiet = [];
beforeEach(() => { for (const k of ['warn', 'log', 'error']) quiet.push(spyOn(console, k).mockImplementation(() => {})); });
afterEach(() => { for (const s of quiet.splice(0)) s.mockRestore(); setSystemTime(); });

test('an answer in Chat is counted in tokens and in dollars', async () => {
  const w = world();
  expect(await send(w, [tokens('answer-0001', 2_000_000), tokens('answer-0001', 1_000_000, { meter: 'tokens_out' })])).toEqual({ ok: true, added: 2 });
  const { from, to, totals, days } = await read(w);
  expect([from, to]).toEqual(['2026-12-01', '2026-12-30']);
  expect(days.map((d) => [d.day, d.app, d.meter, d.amount, d.usd])).toEqual([['2026-12-30', 'chat', 'tokens_in', 2_000_000, 0.2], ['2026-12-30', 'chat', 'tokens_out', 1_000_000, 0.3]]);
  expect(totals.flisk.usd).toBeCloseTo(0.5, 9);
  expect(w.env.PEOPLE.asked.every((name) => name === 'eu/github:7')).toBe(true);
});

test('the same report twice counts once, and another product may use the same id', async () => {
  const w = world();
  expect((await send(w, tokens('answer-0001'))).added).toBe(1);
  expect((await send(w, tokens('answer-0001'))).added).toBe(0);
  expect((await send(w, tokens('answer-0002'))).added).toBe(1);
  expect((await send(w, tokens('answer-0001'), { app: 'inference' })).added).toBe(1);
  expect((await read(w)).days.map((d) => [d.app, d.amount])).toEqual([['chat', 2000], ['inference', 1000]]);
});

test('what Flisk pays, an own account and a plan are never added together', async () => {
  const w = world();
  await send(w, [
    tokens('one-answer', 1_000_000),
    tokens('own-key-01', 1_000_000, { pays: 'own_account' }),
    tokens('claude-code', 1_000_000, { pays: 'plan', model: 'claude-opus-5-6' }),
    tokens('search-call', 3, { meter: 'calls', model: undefined }),
  ]);
  const { totals } = await read(w);
  expect(totals.flisk).toEqual({ usd: 0.1, without_price: 1, amounts: { tokens_in: 1_000_000, calls: 3 } });
  expect(totals.own_account).toEqual({ usd: 0.1, without_price: 0, amounts: { tokens_in: 1_000_000 } });
  expect(totals.plan).toEqual({ usd: 0, without_price: 1, amounts: { tokens_in: 1_000_000 } });
});

test("a computer costs the provider's price for an hour", async () => {
  const w = world();
  await send(w, { id: 'computer-1', person: 7, at: NOW, meter: 'computer_seconds', amount: 5400, provider: 'runpod', price_hour: 0.34, pays: 'own_account', project: 'kite' }, { app: 'fleet' });
  const { days } = await read(w);
  expect(days[0].usd).toBeCloseTo(0.51, 6);
  expect(days[0]).toMatchObject({ project: 'kite', provider: 'runpod', amount: 5400 });
});

test('a model without a price says so, and is not counted as free', async () => {
  const w = world();
  await send(w, tokens('answer-0001', 1000, { model: '@cf/new/model' }));
  await send(w, tokens('answer-0002', 1000, { model: 'constructor' }));
  const { days, totals } = await read(w);
  expect(days.map((d) => d.usd)).toEqual([null, null]);
  expect(totals.flisk.without_price).toBe(2);
});

const BAD = {
  'a prompt': { prompt: 'my secret words' }, 'an address': { ip: '1.1.1.1' }, 'a login': { person: 'ada' }, 'a short id': { id: 'x' }, 'no id': { id: undefined },
  'an unknown meter': { meter: 'thoughts' }, 'half a token': { amount: 1.5 }, 'less than nothing': { amount: -1 }, 'too much': { amount: 1e12 }, 'text as an amount': { amount: '5' },
  'nobody who pays': { pays: undefined }, 'a sentence as a project': { project: 'my secret words' }, 'an old report': { at: NOW - 3 * DAY }, 'tomorrow': { at: NOW + DAY },
  'no time': { at: undefined },
  'its own price for tokens': { price_hour: 1 }, 'an unknown way': { how: 'guessed' },
};
for (const [name, change] of Object.entries(BAD)) {
  test(`refuses ${name}, keeps nothing of the call, and does not repeat the words`, async () => {
    const w = world();
    const said = await send(w, [tokens('answer-0001'), { ...tokens('answer-0002'), ...change }]);
    expect(said.ok).toBe(false);
    expect(JSON.stringify([said, console.warn.mock.calls])).not.toContain('secret words');
    expect(w.env.PEOPLE.objects.size).toBe(0);
  });
}

test('one call is about one person, has 1 to 20 reports, and comes from a named app', async () => {
  const w = world();
  expect((await send(w, [tokens('answer-0001'), tokens('answer-0002', 5, { person: 8 })])).ok).toBe(false);
  expect((await send(w, [])).ok).toBe(false);
  expect((await send(w, Array.from({ length: 21 }, (_, i) => tokens(`answer-${1000 + i}`)))).ok).toBe(false);
  expect((await send(w, null)).ok).toBe(false);
  expect((await report(w.env, undefined, tokens('answer-0001'), NOW)).ok).toBe(false);
  expect(w.env.PEOPLE.objects.size).toBe(0);
});

test('the binding says which app it is', async () => {
  const w = world();
  setSystemTime(new Date(NOW));
  const intake = new Intake({ props: { app: 'gardener' } }, w.env);
  expect(await intake.report(tokens('answer-0001', 5, { person: undefined }))).toEqual({ ok: true, added: 1 });
  expect(w.of(null).object.read('2026-12-30', '2026-12-30')[0]).toMatchObject({ app: 'gardener', amount: 5 });
});

test('a person reads only their own, and looking stores nothing', async () => {
  const w = world();
  await send(w, tokens('answer-0001'));
  expect((await read(w, { id: 8 })).days).toEqual([]);
  expect(w.of(8).storage.raw.query('SELECT name FROM sqlite_master').all()).toEqual([]);
});

test('only Platform and Connectors read, each with its own reason and a good token', async () => {
  const w = world();
  const status = async (o) => (await call(w, '/service/usage', o)).status;
  expect(await status()).toBe(200);
  expect(await status({ iss: 'connectors', why: 'approved' })).toBe(200);
  expect(await status({ iss: 'connectors', why: 'person' })).toBe(401);
  expect(await status({ iss: 'chat' })).toBe(401);
  expect(await status({ iss: 'account' })).toBe(401);
  expect(await status({ action: 'key_list' })).toBe(401);
  expect(await status({ aud: 'https://search.flisk.si' })).toBe(401);
  expect(await status({ id: null })).toBe(403);
  expect(await status({ token: 'nothing' })).toBe(401);
  expect(await status({ token: await w.token('platform', 'usage_read', { now: NOW - 120_000 }) })).toBe(401);
});

test('days must be a sensible number', async () => {
  const w = world();
  for (const days of ['0', '401', '-1', '1.5', 'all', '', '1e2']) expect((await call(w, `/service/usage?days=${days}`)).status).toBe(400);
  expect((await call(w, '/service/usage?days=1')).body.from).toBe('2026-12-30');
  expect((await call(w, '/service/usage?days=400')).body.from).toBe('2025-11-30');
});

test('a person downloads everything and deletes it, and a token works once', async () => {
  const w = world();
  await send(w, tokens('answer-0001'));
  await send(w, tokens('answer-0002', 9, { person: 8 }));
  const got = await call(w, '/person-data', { iss: 'account', action: 'person_read' });
  expect(got.body).toMatchObject({ service: 'usage', data: { days: [{ amount: 1000 }], counted: [{ app: 'chat', id: 'answer-0001', at: '2026-12-30T12:00:00.000Z' }] } });
  const token = await w.token('account', 'person_delete', { now: NOW });
  expect((await call(w, '/person-data', { method: 'DELETE', token })).body.status).toBe('completed');
  expect((await call(w, '/person-data', { method: 'DELETE', token })).status).toBe(401);
  expect((await read(w)).days).toEqual([]);
  expect(w.of(7).storage.alarm).toBe(null);
  expect((await read(w, { id: 8 })).days).toHaveLength(1);
  expect((await call(w, '/person-data', { iss: 'platform', action: 'usage_read' })).status).toBe(401);
});

test('it stops when too many people are deleted in an hour, and starts again after it', async () => {
  const w = world();
  const remove = async (id, now = NOW) => (await call(w, '/person-data', { iss: 'account', action: 'person_delete', method: 'DELETE', id, now })).status;
  for (let id = 1; id <= 20; id++) expect(await remove(id)).toBe(200);
  expect(await remove(21)).toBe(429);
  expect((await call(w, '/person-data?check=limit')).body).toEqual({ service: 'usage', many: true });
  expect(await remove(21, NOW + 61 * 60_000)).toBe(200);
});

test('ids go after two days, days after 13 months, and then the object is empty', async () => {
  const w = world();
  await send(w, tokens('answer-0001'));
  const { object, storage } = w.of(7);
  const left = () => ['ids', 'days'].map((t) => storage.raw.query(`SELECT * FROM ${t}`).all().length);
  const wake = async () => { setSystemTime(new Date(storage.alarm)); storage.alarm = null; await object.alarm(); };
  await wake();
  expect(left()).toEqual([1, 1]);
  await wake(); await wake();
  expect(left()).toEqual([0, 1]);
  let wakes = 0;
  while (storage.alarm) { expect(++wakes).toBeLessThan(60); await wake(); }
  expect(storage.raw.query('SELECT name FROM sqlite_master').all()).toEqual([]);
  const gone = Date.now();
  expect(firstDay(gone) > '2026-12-30').toBe(true);
  expect(gone - NOW).toBeLessThan(400 * DAY);
});

test('new ids do not wait a month after a quiet time', async () => {
  const w = world();
  await send(w, tokens('answer-0001'));
  const { object, storage } = w.of(7);
  for (let i = 0; i < 3; i++) { setSystemTime(new Date(storage.alarm)); storage.alarm = null; await object.alarm(); }
  const later = Date.now() + DAY;
  expect(storage.alarm).toBeGreaterThan(later + 20 * DAY);
  await send(w, tokens('answer-0002', 5, { at: later }), { now: later });
  expect(storage.alarm).toBe(later + DAY);
});

test('13 months back from the end of a month does not lose days', () => {
  expect(firstDay(Date.parse('2027-03-31T12:00:00Z'))).toBe('2026-02-28');
  expect(firstDay(Date.parse('2027-04-01T12:00:00Z'))).toBe('2026-03-01');
  expect(firstDay(Date.parse('2027-01-15T12:00:00Z'))).toBe('2025-12-15');
});

test('flisk-sh/secrets can test a new key of every caller', async () => {
  const w = world();
  const status = async (iss, o) => (await call(w, '/fs1/check', { iss, action: 'check', why: 'cleanup', ...o })).status;
  for (const iss of ['platform', 'connectors', 'account']) expect(await status(iss)).toBe(204);
  expect(await status('chat')).toBe(401);
  expect(await status('platform', { action: 'usage_read' })).toBe(401);
});

test('the open addresses, and nothing else', async () => {
  const w = world();
  const get = (path, method = 'GET') => handle(new Request(HOST + path, { method }), w.env, NOW);
  expect((await get('/healthz')).status).toBe(200);
  expect((await get('/')).headers.get('location')).toBe('https://platform.flisk.si/usage');
  const api = await (await get('/openapi.json')).json();
  for (const path of Object.keys(api.paths)) expect((await get(path)).status).not.toBe(404);
  expect((await (await get('/prices')).json()).models[MODEL]).toEqual({ tokens_in: 100_000, tokens_out: 300_000 });
  expect((await get('/constructor')).status).toBe(404);
  expect((await get('/healthz', 'POST')).status).toBe(405);
});

test('the front page sends visitors to the screen for good, as a search engine reads it', async () => {
  const res = await handle(new Request(`${HOST}/`), world().env, NOW);
  expect([res.status, res.headers.get('location')]).toEqual([301, 'https://platform.flisk.si/usage']);
});
