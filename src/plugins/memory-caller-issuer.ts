import {
  assertAdmittedRunOperatorAuthority,
  getAdmittedRunDelegatedAuthority,
  readAdmittedRunOperatorAuthority,
  resolveAdmittedRunActiveAssertion,
  type AdmittedRunContext,
} from "../agents/admitted-run-context.js";
import {
  evaluateMemoryPolicy,
  type MemoryPolicyRequest,
  type MemoryPolicyResult,
} from "./memory-policy-adapter.js";
import type { MemoryCallerContext, MemoryCallerPrincipal } from "./memory-provider-types.js";

// Module-private origin membership: never publish a registration hook or global slot.
// Duplicate source/bundled module instances deliberately fail closed for each other's
// callers. Consumers must use the same issuer instance, not a shared global registry.
// This is not a sandbox for malicious arbitrary same-process code or hostile plugins.
const callers = new WeakSet<object>();

function isIdentity(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}

/**
 * Internal operator-only foundation. The exact admitted-run WeakMap supplies the
 * source; no raw principal, callback, route, account, or sender claims are accepted.
 *
 * Mapping: ownerKey = operator:<profileId>, accountId = operator (namespace),
 * actorId = profileId, generation = the admitted run lifecycle generation,
 * permittedScopes = exactly the source scopes (no implicit memory/admin expansion).
 * This does NOT map channel identities or issue Feishu/private memory grants.
 */
export function mintAdmittedOperatorMemoryCaller(context: AdmittedRunContext): MemoryCallerContext {
  const authority = context && getAdmittedRunDelegatedAuthority(context);
  const operator = context && readAdmittedRunOperatorAuthority(context);
  const assertRunCurrent = authority && resolveAdmittedRunActiveAssertion(context);
  if (!authority || !operator || !assertRunCurrent) {
    throw new Error("Memory caller requires an exact live admitted operator run");
  }
  assertAdmittedRunOperatorAuthority(operator);
  if (
    !isIdentity(operator.profileId) ||
    !Array.isArray(operator.scopes) ||
    !operator.scopes.every(isIdentity)
  ) {
    throw new Error("Memory caller operator identity or scopes are malformed");
  }
  const scopes = Object.freeze([...operator.scopes]);
  const principal: MemoryCallerPrincipal = Object.freeze({
    provenance: "host-verified",
    ownerKey: `operator:${operator.profileId}`,
    accountId: "operator",
    actorId: operator.profileId,
    generation: authority.lifecycleGeneration,
    revoked: false,
    permittedScopes: scopes,
  });
  let stale = false;
  const assertCurrent = () => {
    if (stale) {
      throw new Error("Memory caller authority is no longer active");
    }
    try {
      assertRunCurrent();
      operator.signal?.throwIfAborted();
      operator.assertCurrent();
    } catch (error) {
      stale = true;
      throw error;
    }
  };
  assertCurrent();
  const caller: MemoryCallerContext = Object.freeze({
    principal,
    authority: Object.freeze({ kind: "operator", scopes }),
    assertCurrent,
    ...(operator.signal ? { signal: operator.signal } : {}),
  });
  callers.add(caller);
  return caller;
}

/**
 * Internal origin gate for future admission wiring. The existing pure policy
 * adapter is deliberately not authentication. A copied callback grants nothing.
 */
export function evaluateHostMemoryPolicy(
  context: unknown,
  request: MemoryPolicyRequest,
): MemoryPolicyResult {
  if (context === undefined || context === null) {
    return evaluateMemoryPolicy(undefined, request);
  }
  if (typeof context !== "object" || !callers.has(context)) {
    return Object.freeze({
      operation: request.operation,
      ownerKey: request.ownerKey,
      scope: request.scope,
      decision: "unknown_identity",
      reason: "unregistered_caller",
    });
  }
  return evaluateMemoryPolicy(context as MemoryCallerContext, request);
}
