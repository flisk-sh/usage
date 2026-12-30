// Test-only: the real objects on bun's SQLite, with just enough of a Durable Object around them.
import { Database } from 'bun:sqlite';
import { mock } from 'bun:test';

mock.module('cloudflare:workers', () => ({
  DurableObject: class { constructor(ctx, env) { this.ctx = ctx; this.env = env; } },
  WorkerEntrypoint: class { constructor(ctx, env) { this.ctx = ctx; this.env = env; } },
}));
const { Person } = await import('../src/person-object.js');
const { Deletions } = await import('../src/deletions-object.js');
const { signServiceJwt } = await import('../src/service-jwt.js');

const KID = '202612300000';
export const HOST = 'https://usage.flisk.si';
const b64 = (buffer) => Buffer.from(buffer).toString('base64url');
const pair = async () => {
  const k = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  return { key: b64(await crypto.subtle.exportKey('pkcs8', k.privateKey)), pub: b64(await crypto.subtle.exportKey('raw', k.publicKey)) };
};
const KEYS = { platform: await pair(), connectors: await pair(), account: await pair(), chat: await pair() };

function storage() {
  const s = { raw: new Database(':memory:'), alarm: null };
  s.sql = { exec: (query, ...args) => { const rows = s.raw.query(query).all(...args); return { toArray: () => rows }; } };
  s.transactionSync = (run) => s.raw.transaction(run)();
  s.getAlarm = async () => s.alarm;
  s.setAlarm = async (at) => { s.alarm = at; };
  s.deleteAlarm = async () => { s.alarm = null; };
  s.deleteAll = async () => { s.raw = new Database(':memory:'); };
  return s;
}
function namespace(Kind) {
  const objects = new Map();
  const asked = [];
  return {
    objects, asked,
    jurisdiction: (where) => ({
      getByName(name) {
        asked.push(`${where}/${name}`);
        if (!objects.has(name)) { const s = storage(); objects.set(name, { storage: s, object: new Kind({ storage: s }, {}) }); }
        return objects.get(name).object;
      },
    }),
  };
}
export function world() {
  const env = {
    PUBLIC_ORIGIN: HOST, PEOPLE: namespace(Person), DELETIONS: namespace(Deletions),
    ...Object.fromEntries(Object.entries(KEYS).map(([name, k]) => [`FS1_PUB_${name.toUpperCase()}_${KID}`, k.pub])),
  };
  const token = (iss, action, { id = 7, why = 'person', now, aud = HOST } = {}) => signServiceJwt({ iss, kid: KID, aud, login: 'ada', githubId: id, action, why }, KEYS[iss].key, now / 1000);
  const of = (person) => env.PEOPLE.objects.get(person === null ? 'flisk' : `github:${person}`);
  return { env, token, of };
}
