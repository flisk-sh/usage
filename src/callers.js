// Which Flisk services may read here, and what (flisk-sh/connectors ADR 0129 and 0177). Account's two calls are in person-data.js.
// A caller without a public key (a Worker secret that flisk-sh/secrets sets) is refused.
export const CALLERS = {
  platform: { actions: ['usage_read'], why: ['person'] },
  connectors: { actions: ['usage_read'], why: ['approved'] },
};
