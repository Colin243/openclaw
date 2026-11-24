import { describe, expect, it, vi } from "vitest";
import { evaluateMemoryPolicy } from "./memory-policy-adapter.js";
import type { MemoryCallerContext } from "./memory-provider-types.js";

const principal = {
  provenance: "host-verified" as const,
  ownerKey: "feishu:owner-a",
  accountId: "feishu-account-a",
  actorId: "feishu-ou_actor-a",
  generation: 7,
  revoked: false,
  permittedScopes: ["memory:private:owner-a"],
};
const request = {
  operation: "readFile",
  ownerKey: "feishu:owner-a",
  scope: "memory:private:owner-a",
};
const context = (
  overrides: Partial<typeof principal> = {},
  assertCurrent: MemoryCallerContext["assertCurrent"] = vi.fn(),
): MemoryCallerContext => ({
  authority: { kind: "host", operation: "memory" },
  principal: { ...principal, ...overrides },
  assertCurrent,
});

describe("memory policy adapter", () => {
  it("maps a host-verified principal and scope to allow without content", () => {
    const assertCurrent = vi.fn();
    const result = evaluateMemoryPolicy(context({}, assertCurrent), request);
    expect(result).toEqual({
      ...request,
      decision: "allow",
      reason: "owner_and_scope_match",
      generation: 7,
    });
    expect(assertCurrent).toHaveBeenCalledOnce();
    expect(result).not.toHaveProperty("query");
    expect(result).not.toHaveProperty("content");
  });

  it.each([
    [undefined, "missing_context", "missing_principal"],
    [{ ...principal, provenance: "caller-supplied" }, "unknown_identity", "malformed_principal"],
  ])("fails closed for missing or unknown identity", (value, decision, reason) => {
    const result = evaluateMemoryPolicy(
      value
        ? ({
            authority: { kind: "host", operation: "memory" },
            principal: value,
            assertCurrent() {},
          } as never)
        : undefined,
      request,
    );
    expect(result.decision).toBe(decision);
    expect(result.reason).toBe(reason);
  });

  it("denies a cross-owner request without mutation", () => {
    const original = { ...request };
    const result = evaluateMemoryPolicy(context(), { ...request, ownerKey: "feishu:owner-b" });
    expect(result.decision).toBe("deny");
    expect(result.reason).toBe("owner_mismatch");
    expect(request).toEqual(original);
  });

  it("denies a scope outside host-issued permittedScopes", () => {
    const result = evaluateMemoryPolicy(context(), { ...request, scope: "memory:private:owner-b" });
    expect(result).toMatchObject({
      decision: "deny",
      reason: "scope_not_permitted",
      generation: 7,
    });
  });

  it("rejects stale and revoked contexts before allowing", () => {
    expect(
      evaluateMemoryPolicy(
        context({}, () => {
          throw new Error("stale");
        }),
        request,
      ),
    ).toMatchObject({
      decision: "stale_context",
      reason: "context_not_current",
    });
    expect(evaluateMemoryPolicy(context({ revoked: true }), request)).toMatchObject({
      decision: "revoked_context",
      reason: "context_revoked",
    });
  });
});
