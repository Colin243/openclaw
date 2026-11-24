# Option1 test typecheck fix

## Result

Repaired the sole changed-test diagnostic on `feature/rei2-option1-runtime`.

- Before: `f67efc7a813ce52c6aa3bb99103e61f1a9f551c3`
- After/pushed: `740c4842e8881239a37ad2e84a4ae791c5356f06`
- Commit: `test(memory): type stale-context assertion`

## Exact diagnostic

`src/plugins/memory-policy-adapter.test.ts:81:21`:

```text
TS2345: Argument of type '() => never' is not assignable to parameter of type 'Mock<Procedure>'.
```

The test helper's default `assertCurrent = vi.fn()` caused the parameter to infer as `Mock<Procedure>`. The stale callback intentionally throws, so its type is `() => never`. The production contract is the plain `MemoryCallerContext["assertCurrent"]` function (`() => void`), which accepts both the normal mock and the throwing callback. The smallest correction was to annotate that fixture parameter with the production contract:

```ts
assertCurrent: MemoryCallerContext["assertCurrent"] = vi.fn(),
```

No production policy behavior, assertions, casts, or suppressions changed.

## Verification

| Check                          | Result                                                                                                                                                                                                                                                                  |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Focused policy/telemetry tests | PASS — 9 tests across adapter (6) and telemetry (3)                                                                                                                                                                                                                     |
| Changed-file TypeScript check  | Changed-test diagnostic cleared. Command still exits 2 because the repository's incomplete dependency/strict baseline emits 2362 unrelated diagnostics; no output references `memory-policy-adapter.test.ts`. Before had 2363 total diagnostics, including this TS2345. |
| Focused oxlint                 | PASS, exit 0                                                                                                                                                                                                                                                            |
| Formatting (`oxfmt --check`)   | PASS, exit 0                                                                                                                                                                                                                                                            |
| `git diff --check`             | PASS, exit 0                                                                                                                                                                                                                                                            |
| Push                           | PASS to configured `origin/feature/rei2-option1-runtime`                                                                                                                                                                                                                |

The baseline diagnostics were recorded, not suppressed. Phase1/full matrix and Phase5C were not rerun, and the SeeleAI/claw wrapper was not modified.
