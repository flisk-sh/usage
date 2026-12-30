// What a product may say about one piece of work (flisk-sh/connectors ADR 0177). Amounts, never words and never money.

/** What can be counted. tokens_in leaves out what came from a cache: that is tokens_cached_in, which has its own price. */
export const METERS = ['tokens_in', 'tokens_cached_in', 'tokens_out', 'calls', 'audio_seconds', 'characters', 'images', 'computer_seconds'];
export const PAYS = ['flisk', 'own_account', 'plan'];
export const HOW = ['reported', 'estimated', 'at_most'];
export const MAX_REPORTS = 20;
const FIELDS = ['id', 'person', 'team', 'project', 'at', 'meter', 'amount', 'model', 'provider', 'price_hour', 'pays', 'how'];
const DAY = 86_400_000;
export const OLDEST = 2 * DAY; // ids are kept this long, so an older report could be counted twice
const AHEAD = 5 * 60_000;
const MAX_AMOUNT = 1e10;
const ID = /^[A-Za-z0-9_:.-]{8,100}$/;
const NAME = /^[A-Za-z0-9@_:./-]{1,100}$/;

const refuse = (error) => ({ error });
const optional = (v) => v === undefined || v === null;

/** Checks one report. Returns { report } with every field filled, or { error } in words that hold nothing of what was sent. */
export function validate(given, now) {
  if (!given || typeof given !== 'object' || Array.isArray(given)) return refuse('a report is an object');
  if (Object.keys(given).some((k) => !FIELDS.includes(k))) return refuse(`a report has only these fields: ${FIELDS.join(', ')}`);
  const { id, person, at, meter, amount, pays, how = 'reported', price_hour: hour } = given;
  if (typeof id !== 'string' || !ID.test(id)) return refuse('id must be 8 to 100 letters, digits or _:.-');
  if (!optional(person) && !(Number.isSafeInteger(person) && person > 0)) return refuse('person must be a GitHub number, or left out for work of Flisk itself');
  if (!Number.isSafeInteger(at)) return refuse('at must be the time of the work in milliseconds, the same when a report is sent again');
  if (at < now - OLDEST) return refuse('at is more than two days ago');
  if (at > now + AHEAD) return refuse('at is in the future');
  if (!METERS.includes(meter)) return refuse(`meter must be one of ${METERS.join(', ')}`);
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > MAX_AMOUNT) return refuse('amount must be a whole number from 0 to 10 billion');
  if (!PAYS.includes(pays)) return refuse(`pays must be one of ${PAYS.join(', ')}`);
  if (!HOW.includes(how)) return refuse(`how must be one of ${HOW.join(', ')}`);
  for (const name of ['team', 'project', 'model', 'provider']) {
    if (!optional(given[name]) && !(typeof given[name] === 'string' && NAME.test(given[name]))) return refuse(`${name} must be a name without spaces`);
  }
  // Only a computer has a price from the product: Fleet knows what the provider asks for an hour of it.
  if (!optional(hour) && !(meter === 'computer_seconds' && typeof hour === 'number' && hour >= 0 && hour <= 1000)) return refuse('price_hour is dollars an hour, for computer_seconds only');
  return {
    report: {
      id, person: person ?? null, team: given.team ?? '', project: given.project ?? '', day: new Date(at).toISOString().slice(0, 10),
      meter, amount, model: given.model ?? '', provider: given.provider ?? '', priceHour: hour ?? null, pays, how,
    },
  };
}
