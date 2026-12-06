# Agents

## Verification map

- Routine gate and package check: `bun run check` (builds, typechecks, checks docs samples, runs `@shaulavo/standards` gates, unit tests, packs `release/`, runs `standards publint`, and tests the packed tarball in npm and Bun consumers).
- Browser consumer smoke against the packed tarball: `bun run test:browser`.
- When adding or revising end-to-end verification procedures, use the `create-verification-skill` and `maintain-verification-skill` skills.
