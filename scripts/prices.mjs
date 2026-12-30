// Makes src/prices.json from Cloudflare's own price page. A person reads the difference before it is merged.
//   bun scripts/prices.mjs           writes the file
//   bun scripts/prices.mjs --check   fails when Cloudflare's prices are different now
import { readFileSync, writeFileSync } from 'node:fs';

export const PAGE = 'https://developers.cloudflare.com/workers-ai/platform/pricing/';
const SOURCE = 'https://raw.githubusercontent.com/cloudflare/cloudflare-docs/production/src/content/docs/workers-ai/platform/pricing.mdx';
const FILE = new URL('../src/prices.json', import.meta.url);

// The words of the page, and how many of our units one of theirs holds.
const UNITS = [
  [/^per M input tokens$/, 'tokens_in', 1e6],
  [/^per M cached input tokens$/, 'tokens_cached_in', 1e6],
  [/^per M output tokens$/, 'tokens_out', 1e6],
  [/^per audio minute( input)?$/, 'audio_seconds', 60],
  [/^per 1k characters input$/, 'characters', 1000],
];

/** The models of the page with their prices, in millionths of a millionth of a dollar for one unit. What it cannot read goes to `skipped`. */
export function readPage(text, skipped = () => {}) {
  const models = {};
  for (const line of text.split('\n')) {
    const [, model, prices] = line.split('|').map((cell) => cell.trim());
    // The same model over a live connection has a price of its own: "@cf/x/y (WebSocket)" is "@cf/x/y:websocket" here.
    const [, name, live] = /^(@cf\/\S+)( \(WebSocket\))?$/.exec(model ?? '') ?? [];
    if (!name) {
      if (model?.startsWith('@cf/')) skipped(model);
      continue;
    }
    const key = live ? `${name}:websocket` : name;
    for (const part of prices.split('<br/>').map((p) => p.trim()).filter(Boolean)) {
      const [, dollars, words] = /^\$([\d.]+) (.+)$/.exec(part) ?? [];
      const unit = UNITS.find(([pattern]) => pattern.test(words));
      if (unit) (models[key] ??= {})[unit[1]] = Math.round((Number(dollars) / unit[2]) * 1e12);
      else skipped(`${model}: ${part}`);
    }
  }
  // Some models have only a live connection, and then the plain name means that.
  for (const key of Object.keys(models)) if (key.endsWith(':websocket')) models[key.slice(0, -':websocket'.length)] ??= models[key];
  return models;
}

if (import.meta.main) {
  const res = await fetch(SOURCE, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Cloudflare's page answered ${res.status}`);
  const models = readPage(await res.text(), (what) => console.log(`No price taken: ${what}`));
  if (Object.keys(models).length < 30) throw new Error('The page looks different now: too few prices were found.');
  const old = (() => { try { return JSON.parse(readFileSync(FILE, 'utf8')); } catch { return {}; } })();
  const same = JSON.stringify(old.models) === JSON.stringify(models);
  if (process.argv.includes('--check')) {
    console.log(same ? 'The prices are the same as on Cloudflare\'s page.' : 'Cloudflare\'s prices changed. Run: bun run prices');
    process.exit(same ? 0 : 1);
  }
  if (same) console.log('Nothing changed.');
  else {
    writeFileSync(FILE, `${JSON.stringify({ source: PAGE, read: new Date().toISOString().slice(0, 10), unit: 'millionths of a millionth of a US dollar, for one token, second or character', models }, null, 2)}\n`);
    console.log(`${Object.keys(models).length} models written.`);
  }
}
