# 0001. One object for each person, and only totals

Status: Accepted (2026-12-30). It carries out [connectors ADR 0177](https://github.com/flisk-sh/connectors/blob/main/docs/adr/0177-usage-and-wallet.md).

## Decision

- **Each person has a Durable Object with its own SQLite, in the EU.** All D1 databases of the free plan are used. Download and delete are one object, not a search through everybody's rows.
- **It keeps totals for each day**, not each report. Only the ids stay for two days, to see a repeat. A report older than that is refused, because it could count twice.
- **A row keeps the price it was counted with.** When the list changes, the days before it do not.
- **It cleans up by itself** with the object's own alarm: all cron triggers of the free plan are used. Days go after 13 months.
- **Only looking stores nothing.** Somebody who opens the screen and never used anything has no rows here.
- **Work of Flisk itself**, with no person, is in one object apart.

## No MCP server and no SDK part of its own

A person's numbers need that person's sign-in, and Usage has none. An agent reads them through Flisk Connectors, which asks the person first, and a program through Flisk Platform. A second door here would need its own sign-in for the same numbers. The HTTP calls are in `src/openapi.json`.

## Good to know

- The price list comes from Cloudflare's page by script, and a person reads the difference. Prices for pictures are not read: they depend on size and steps, which a report does not say. Pictures show as "without a price".
- `wrangler dev` cannot run objects with a jurisdiction, so the tests use the real objects on Bun's SQLite.
- After a deletion, a report that was still on its way makes a new row. The person can delete again.
