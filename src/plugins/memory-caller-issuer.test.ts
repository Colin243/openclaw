import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createAdmittedRunOperatorAuthority,
  createOperationalRunInstanceRef,
  prepareAgentRunAdmission,
  type AdmittedRunContext,
  type PreparedAgentRunAdmission,
} from "../agents/admitted-run-context.js";
import { rotateAgentRunRegistryLifecycleGeneration } from "../infra/agent-run-registry.js";
import {
  evaluateHostMemoryPolicy,
  mintAdmittedOperatorMemoryCaller,
} from "./memory-caller-issuer.js";

const request = {
  operation: "readFile",
  ownerKey: "operator:profile-a",
  scope: "memory:private:profile-a",
};
const preparedRuns: PreparedAgentRunAdmission[] = [];
afterEach(() => {
  for (const prepared of preparedRuns.splice(0)) {
    prepared.close();
  }
});

async function admit(
  options: {
    scopes?: string[];
    profileId?: string;
    assertCurrent?: () => void;
    signal?: AbortSignal;
    anonymous?: boolean;
  } = {},
) {
  const runId = randomUUID();
  const operator = options.anonymous
    ? undefined
    : createAdmittedRunOperatorAuthority({
        profileId: options.profileId ?? "profile-a",
        scopes: options.scopes ?? ["memory:private:profile-a"],
        assertCurrent: options.assertCurrent ?? (() => {}),
        signal: options.signal,
      });
  const prepared = prepareAgentRunAdmission({
    cfg: {},
    operationalRunInstance: createOperationalRunInstanceRef(runId),
    facts: {
      runId,
      agentId: "main",
      ingress: { kind: "system", boundary: "memory-issuer-test", state: "present" },
    },
    operatorAuthority: operator,
  });
  preparedRuns.push(prepared);
  return { prepared, context: await prepared.admit("embedded"), operator };
}

describe("host-owned memory caller issuer", () => {
  it("mints from the exact live admitted operator source, without raw principal claims", async () => {
    const { context } = await admit();
    const caller = mintAdmittedOperatorMemoryCaller(context);
    expect(caller.principal).toEqual({
      provenance: "host-verified",
      ownerKey: "operator:profile-a",
      accountId: "operator",
      actorId: "profile-a",
      generation: expect.any(String),
      revoked: false,
      permittedScopes: ["memory:private:profile-a"],
    });
    expect(evaluateHostMemoryPolicy(caller, request).decision).toBe("allow");
    expect(
      evaluateHostMemoryPolicy(caller, { ...request, ownerKey: "operator:profile-b" }).reason,
    ).toBe("owner_mismatch");
    expect(
      evaluateHostMemoryPolicy(caller, { ...request, scope: "memory:private:profile-b" }).reason,
    ).toBe("scope_not_permitted");
  });

  it("rejects structural callers, cloned callers, copied callbacks and provenance strings", async () => {
    const caller = mintAdmittedOperatorMemoryCaller((await admit()).context);
    for (const forged of [
      { ...caller },
      Object.create(caller),
      { ...caller, assertCurrent() {} },
      { ...caller, principal: { ...caller.principal, permittedScopes: ["*"] } },
      "host-verified",
      {},
    ]) {
      expect(evaluateHostMemoryPolicy(forged as never, request)).toMatchObject({
        decision: "unknown_identity",
        reason: "unregistered_caller",
      });
    }
    expect(evaluateHostMemoryPolicy(undefined, request).decision).toBe("missing_context");
  });

  it("does not honor forged callers injected into the legacy global registry", async () => {
    const caller = mintAdmittedOperatorMemoryCaller((await admit()).context);
    const forged = { ...caller };
    const key = Symbol.for("openclaw.memoryCallerIssuer.contexts");
    const globals = globalThis as Record<PropertyKey, unknown>;
    const previous = Object.getOwnPropertyDescriptor(globals, key);
    const legacyRegistry = globals[key] instanceof WeakSet ? globals[key] : new WeakSet<object>();
    Object.defineProperty(globals, key, {
      configurable: true,
      writable: true,
      value: legacyRegistry,
    });
    try {
      legacyRegistry.add(forged);
      expect(evaluateHostMemoryPolicy(forged, request)).toMatchObject({
        decision: "unknown_identity",
        reason: "unregistered_caller",
      });
      expect(evaluateHostMemoryPolicy(caller, request).decision).toBe("allow");
      vi.resetModules();
      const reloaded = await import("./memory-caller-issuer.js");
      expect(reloaded.evaluateHostMemoryPolicy(forged, request)).toMatchObject({
        decision: "unknown_identity",
        reason: "unregistered_caller",
      });
    } finally {
      vi.resetModules();
      if (previous) {
        Object.defineProperty(globals, key, previous);
      } else {
        Reflect.deleteProperty(globals, key);
      }
    }
  });

  it("fails closed for callers minted by a duplicate issuer module instance", async () => {
    const caller = mintAdmittedOperatorMemoryCaller((await admit()).context);
    vi.resetModules();
    try {
      const duplicate = await import("./memory-caller-issuer.js");
      expect(duplicate.evaluateHostMemoryPolicy).not.toBe(evaluateHostMemoryPolicy);
      expect(duplicate.evaluateHostMemoryPolicy(caller, request)).toMatchObject({
        decision: "unknown_identity",
        reason: "unregistered_caller",
      });
      expect(evaluateHostMemoryPolicy(caller, request).decision).toBe("allow");
    } finally {
      vi.resetModules();
    }
  });

  it("rejects missing, malformed, metadata-only and cloned admission contexts", async () => {
    const { context } = await admit();
    for (const value of [
      undefined,
      null,
      {},
      { ...context },
      {
        operationalRunInstance: context.operationalRunInstance,
        senderIsOwner: true,
        accountId: "operator",
        assertCurrent() {},
      },
      { ...context, operationalRunInstance: createOperationalRunInstanceRef("other") },
    ]) {
      expect(() => mintAdmittedOperatorMemoryCaller(value as AdmittedRunContext)).toThrow();
    }
    expect(() => mintAdmittedOperatorMemoryCaller(context)).not.toThrow();
    expect(() => mintAdmittedOperatorMemoryCaller({} as AdmittedRunContext)).toThrow();
    const anonymous = await admit({ anonymous: true });
    expect(() => mintAdmittedOperatorMemoryCaller(anonymous.context)).toThrow();
  });

  it.each(["", " "])("refuses malformed admitted profile %j", async (profileId) => {
    expect(() => mintAdmittedOperatorMemoryCaller({} as AdmittedRunContext)).toThrow();
    const { context } = await admit({ profileId });
    expect(() => mintAdmittedOperatorMemoryCaller(context)).toThrow();
  });

  it.each([[""], [" "], [123 as never]])(
    "refuses malformed admitted scopes %j",
    async (...scopes) => {
      const { context } = await admit({ scopes });
      expect(() => mintAdmittedOperatorMemoryCaller(context)).toThrow();
    },
  );

  it("copies and deeply freezes scopes and caller facts without widening operator scopes", async () => {
    const scopes = ["memory:private:profile-a"];
    const { context, operator } = await admit({ scopes });
    const caller = mintAdmittedOperatorMemoryCaller(context);
    scopes.push("memory:private:profile-b");
    expect(caller.principal?.permittedScopes).not.toBe(operator?.scopes);
    for (const value of [
      caller,
      caller.principal,
      caller.principal?.permittedScopes,
      caller.authority,
      caller.authority.kind === "operator" && caller.authority.scopes,
    ]) {
      expect(Object.isFrozen(value)).toBe(true);
    }
    const permittedScopes = caller.principal?.permittedScopes;
    if (!permittedScopes) {
      throw new Error("minted caller has no permitted scopes");
    }
    expect(() => (permittedScopes as string[]).push("memory:private:profile-b")).toThrow();
    expect(
      evaluateHostMemoryPolicy(caller, { ...request, scope: "memory:private:profile-b" }).decision,
    ).toBe("deny");
    const empty = mintAdmittedOperatorMemoryCaller((await admit({ scopes: [] })).context);
    expect(evaluateHostMemoryPolicy(empty, request).decision).toBe("deny");
  });

  it("denies after lifecycle generation rotation", async () => {
    const { context } = await admit();
    const caller = mintAdmittedOperatorMemoryCaller(context);
    rotateAgentRunRegistryLifecycleGeneration();
    expect(evaluateHostMemoryPolicy(caller, request).decision).toBe("stale_context");
    expect(() => caller.assertCurrent()).toThrow();
    expect(() => mintAdmittedOperatorMemoryCaller(context)).toThrow();
  });

  it("rejects an already-aborted source before minting", async () => {
    const controller = new AbortController();
    const { context } = await admit({ signal: controller.signal });
    controller.abort();
    expect(() => mintAdmittedOperatorMemoryCaller(context)).toThrow();
  });

  it("rejects a revoked source before minting", async () => {
    let revoked = false;
    const { context } = await admit({
      assertCurrent: () => {
        if (revoked) {
          throw new Error("source is no longer active");
        }
      },
    });
    revoked = true;
    expect(() => mintAdmittedOperatorMemoryCaller(context)).toThrow();
  });

  it("denies after abort without source revocation", async () => {
    const controller = new AbortController();
    const { context } = await admit({ signal: controller.signal });
    const caller = mintAdmittedOperatorMemoryCaller(context);
    expect(evaluateHostMemoryPolicy(caller, request).decision).toBe("allow");
    controller.abort();
    expect(evaluateHostMemoryPolicy(caller, request).decision).toBe("stale_context");
    expect(evaluateHostMemoryPolicy(caller, request).decision).toBe("stale_context");
  });

  it("denies after source revocation without abort, including after a later recovery", async () => {
    let revoked = false;
    const { context } = await admit({
      assertCurrent: () => {
        if (revoked) {
          throw new Error("source is no longer active");
        }
      },
    });
    const caller = mintAdmittedOperatorMemoryCaller(context);
    expect(evaluateHostMemoryPolicy(caller, request).decision).toBe("allow");
    revoked = true;
    expect(evaluateHostMemoryPolicy(caller, request).decision).toBe("stale_context");
    revoked = false;
    expect(evaluateHostMemoryPolicy(caller, request).decision).toBe("stale_context");
  });

  it("denies after source expiry, including after a later recovery", async () => {
    let now = 0;
    const { context } = await admit({
      assertCurrent: () => {
        if (now >= 10) {
          throw new Error("source is no longer active");
        }
      },
    });
    const caller = mintAdmittedOperatorMemoryCaller(context);
    expect(evaluateHostMemoryPolicy(caller, request).decision).toBe("allow");
    now = 10;
    expect(evaluateHostMemoryPolicy(caller, request).decision).toBe("stale_context");
    now = 0;
    expect(evaluateHostMemoryPolicy(caller, request).decision).toBe("stale_context");
  });

  it("denies repeatedly after source closure", async () => {
    const { context, prepared } = await admit();
    const caller = mintAdmittedOperatorMemoryCaller(context);
    expect(evaluateHostMemoryPolicy(caller, request).decision).toBe("allow");
    prepared.close();
    expect(evaluateHostMemoryPolicy(caller, request).decision).toBe("stale_context");
    expect(evaluateHostMemoryPolicy(caller, request).decision).toBe("stale_context");
  });
});
