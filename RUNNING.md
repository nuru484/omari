# Running Omari

## Requirements

- Node 24 (`.nvmrc`), npm 11

The API, web and mobile sections arrive with their Phase 0 work packages (0.5 to 0.7).

## 1. Install

```bash
npm install
```

This also installs the git hooks: lint-staged on commit, the message rules on the commit message, and `npm run gate` before a push.

## 2. Checks

```bash
npm run gate        # format and lint on files changed since the upstream, typecheck, layer rules, affected tests
npm run gate:all    # everything, then records a pass for the exact tree under ~/.cache/omari/green/
npm test            # every test suite
```

A release looks up the record by the commit's tree: `ls ~/.cache/omari/green/$(git rev-parse HEAD^{tree})`.

## Workspaces

| Path            | Package       | What it is                                                                                                                   |
| --------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `packages/core` | `@omari/core` | Money, quantity, error codes, base Zod schemas, code generators. Pure TypeScript: runs in Node and under Hermes on the phone |
