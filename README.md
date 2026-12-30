# Flisk Usage

What each person used across Flisk, and what it is worth.

Flisk products say how much work they did for a person: tokens, calls, hours of a computer. Flisk Usage keeps the totals for each day and prices them from one list. A person sees their own numbers in [Flisk Platform](https://platform.flisk.si/usage).

- **Never a question, an answer, a file name or a key.** A report with any other field is refused.
- **Three kinds of cost, never added together:** what Flisk pays, what your own account pays, and what your plan already covers.
- **The prices are Cloudflare's own**, with nothing added: [usage.flisk.si/prices](https://usage.flisk.si/prices). What has no price says so.
- **Products work without it.** A report that is lost is a small gap in the numbers.

The design is [flisk-sh/connectors ADR 0177](https://github.com/flisk-sh/connectors/blob/main/docs/adr/0177-usage-and-wallet.md). Flisk money is not kept here: that is [Flisk Wallet](https://github.com/flisk-sh/wallet).

## Report from a Flisk product

In the product's `wrangler.toml`:

```toml
[[services]]
binding = "USAGE"
service = "flisk-usage"
entrypoint = "Intake"
props = { app = "chat" }
```

After the work, without making the person wait:

```js
const use = { id: answerId, person: githubId, at: Date.now(), model: '@cf/google/gemma-4-26b-a4b-it', pays: 'flisk' };
ctx.waitUntil(env.USAGE.report([
  { ...use, meter: 'tokens_in', amount: 1200 },
  { ...use, meter: 'tokens_out', amount: 340 },
]).catch((e) => console.warn('usage', e.message)));
```

| Field | |
| --- | --- |
| `id` | Made by the product. The same `id` and `meter` count once, so a report can be sent again, with the same `at` |
| `at` | When the work was done, in milliseconds. At most two days ago |
| `person` | The GitHub number. Leave it out for work of Flisk itself |
| `meter`, `amount` | `tokens_in` (without cached ones), `tokens_cached_in`, `tokens_out`, `calls`, `audio_seconds`, `characters`, `images`, `computer_seconds`. Whole numbers |
| `pays` | `flisk`, `own_account` or `plan` |
| `how` | `reported` (when left out), `estimated` or `at_most` |
| `model`, `provider`, `team`, `project` | Optional. A speech model over a live connection has a price of its own: `@cf/deepgram/nova-3:websocket` |
| `price_hour` | Dollars, for `computer_seconds` only |

One call takes 1 to 20 reports about one person. It answers `{ ok: true, added }` or `{ ok: false, error }`, and keeps nothing of a call it refuses.

**Before a product reports for the first time,** [Flisk Account](https://github.com/flisk-sh/account) must list Usage, so that a person can download and delete the numbers.

## Work on it

```sh
bun install
bun test
bun run prices   # take Cloudflare's prices again, then read the difference
bun run sync     # take the shared service token file again
```

A push to `main` deploys. The calls are in [openapi.json](src/openapi.json), and the choices in [docs/adr](docs/adr/0001-one-object-for-each-person.md).

## License

[MIT](LICENSE)
