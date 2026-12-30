import { expect, test } from 'bun:test';
import { readPage } from '../scripts/prices.mjs';

test('reads prices from the table of the page', () => {
  expect(readPage(`
| Model | Price in Tokens | Price in Neurons |
| @cf/a/chat | $0.0017 per M input tokens <br/> $0.014 per M cached input tokens <br/> $1.320 per M output tokens | 1 |
| @cf/a/ears | $0.0052 per audio minute input <br/> | 1 |
| @cf/a/ears (WebSocket) | $0.0092 per audio minute input <br/> | 1 |
| @cf/a/live (WebSocket) | $0.006 per audio minute <br/> | 1 |
| @cf/a/voice | $0.015 per 1k characters input <br/> | 1 |
| @cf/a/picture | $0.0001056 per step | 1 |
| Workers Paid | $0.011 per M input tokens | 1 |`)).toEqual({
    '@cf/a/chat': { tokens_in: 1700, tokens_cached_in: 14_000, tokens_out: 1_320_000 },
    '@cf/a/ears': { audio_seconds: 86_666_667 },
    '@cf/a/ears:websocket': { audio_seconds: 153_333_333 },
    '@cf/a/live': { audio_seconds: 100_000_000 },
    '@cf/a/live:websocket': { audio_seconds: 100_000_000 },
    '@cf/a/voice': { characters: 15_000_000 },
  });
});
