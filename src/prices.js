// What a thing is worth. One list, src/prices.json, which `bun run prices` makes from Cloudflare's own page. Nothing is added to it.
import list from './prices.json' with { type: 'json' };

export const PICO = 1e12; // a price is whole millionths of a millionth of a dollar, for one token, second or character
export const NO_PRICE = -1;
export const PRICES = list;

/** The price of one unit, in PICO, or NO_PRICE. A plan has none: the person paid for it already. */
export function priceOf({ meter, model, priceHour, pays }) {
  if (pays === 'plan') return NO_PRICE;
  if (priceHour !== null) return Math.round((priceHour / 3600) * PICO);
  const known = Object.hasOwn(list.models, model) ? list.models[model][meter] : undefined;
  return known ?? NO_PRICE;
}
