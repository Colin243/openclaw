import type { MemoryCallerContext, MemoryCallerPrincipal } from "./memory-provider-types.js";

/** A resource-bound memory policy request. It intentionally carries no content or query. */
export type MemoryPolicyRequest = Readonly<{
  operation: string;
  ownerKey: string;
  scope: string;
}>;

export type MemoryPolicyDecision =
  | "allow"
  | "deny"
  | "missing_context"
  | "unknown_identity"
  | "stale_context"
  | "revoked_context";

export type MemoryPolicyResult = Readonly<{
  decision: MemoryPolicyDecision;
  reason:
    | "missing_principal"
    | "malformed_principal"
    | "unregistered_caller"
    | "owner_mismatch"
    | "scope_not_permitted"
    | "context_not_current"
    | "context_revoked"
    | "owner_and_scope_match";
  operation: string;
  ownerKey: string;
  scope: string;
  generation?: string | number;
}>;

function isNonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isPrincipal(value: MemoryCallerPrincipal | undefined): value is MemoryCallerPrincipal {
  return Boolean(
    value &&
    value.provenance === "host-verified" &&
    isNonEmpty(value.ownerKey) &&
    isNonEmpty(value.accountId) &&
    isNonEmpty(value.actorId) &&
    (typeof value.generation === "string" || typeof value.generation === "number") &&
    Number.isFinite(typeof value.generation === "number" ? value.generation : 0) &&
    typeof value.revoked === "boolean" &&
    Array.isArray(value.permittedScopes) &&
    value.permittedScopes.every(isNonEmpty),
  );
}

/**
 * Pure Rei2-compatible policy vocabulary over host-minted identity and scopes.
 * This is not authentication: callers must supply the host's verified principal
 * and the host's live currency assertion remains authoritative.
 */
export function evaluateMemoryPolicy(
  context: MemoryCallerContext | undefined,
  request: MemoryPolicyRequest,
): MemoryPolicyResult {
  const base = { operation: request.operation, ownerKey: request.ownerKey, scope: request.scope };
  if (!context?.principal) {
    return Object.freeze({ ...base, decision: "missing_context", reason: "missing_principal" });
  }
  if (!isPrincipal(context.principal)) {
    return Object.freeze({ ...base, decision: "unknown_identity", reason: "malformed_principal" });
  }
  const principal = context.principal;
  if (principal.revoked) {
    return Object.freeze({
      ...base,
      decision: "revoked_context",
      reason: "context_revoked",
      generation: principal.generation,
    });
  }
  try {
    context.assertCurrent();
  } catch {
    return Object.freeze({
      ...base,
      decision: "stale_context",
      reason: "context_not_current",
      generation: principal.generation,
    });
  }
  if (principal.ownerKey !== request.ownerKey) {
    return Object.freeze({
      ...base,
      decision: "deny",
      reason: "owner_mismatch",
      generation: principal.generation,
    });
  }
  if (!principal.permittedScopes.includes(request.scope)) {
    return Object.freeze({
      ...base,
      decision: "deny",
      reason: "scope_not_permitted",
      generation: principal.generation,
    });
  }
  return Object.freeze({
    ...base,
    decision: "allow",
    reason: "owner_and_scope_match",
    generation: principal.generation,
  });
}
