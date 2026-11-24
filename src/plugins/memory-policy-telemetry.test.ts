import { describe, expect, it } from "vitest";
import { opaqueRequestReference, redactMemoryPolicyTelemetry } from "./memory-policy-telemetry.js";

const decision = {
  decision: "deny" as const,
  reason: "scope_not_permitted" as const,
  operation: "readFile",
  ownerKey: "feishu:owner-a",
  scope: "memory:private:feishu:owner-a",
};

describe("redacted memory policy telemetry vocabulary", () => {
  it("returns only bounded decision, operation, scope, and opaque reference fields", () => {
    const event = redactMemoryPolicyTelemetry({
      ...decision,
      requestId: "PRIVATE-PROMPT-DO-NOT-LOG",
    });
    expect(event).toEqual({
      event: "memory.policy",
      decision: "deny",
      reason: "scope_not_permitted",
      operation: "read",
      scope: "private",
      requestRef: expect.stringMatching(/^request:[0-9a-f]{8}$/),
    });
    expect(JSON.stringify(event)).not.toContain("PRIVATE-PROMPT");
    expect(JSON.stringify(event)).not.toContain("owner-a");
    expect(Object.isFrozen(event)).toBe(true);
  });

  it("classifies unsupported values without echoing them", () => {
    const event = redactMemoryPolicyTelemetry({
      ...decision,
      operation: "write:/secret/path",
      scope: "account:private-secret",
      requestId: "query=raw prompt content",
    });
    expect(event.operation).toBe("unknown");
    expect(event.scope).toBe("unknown");
    expect(JSON.stringify(event)).not.toContain("secret");
    expect(JSON.stringify(event)).not.toContain("raw prompt");
  });

  it("keeps request references opaque and deterministic", () => {
    expect(opaqueRequestReference("req:synthetic-001")).toMatch(/^request:[0-9a-f]{8}$/);
    expect(opaqueRequestReference("req:synthetic-001")).toBe(
      opaqueRequestReference("req:synthetic-001"),
    );
    expect(opaqueRequestReference(undefined)).not.toContain("undefined");
  });
});
