import type { MemoryPolicyDecision, MemoryPolicyResult } from "./memory-policy-adapter.js";

/** Bounded operation vocabulary; unknown operations are never echoed. */
export type MemoryTelemetryOperation = "read" | "search" | "unknown";
/** Bounded scope class; owner/account identifiers are never emitted. */
export type MemoryTelemetryScope = "private" | "session" | "unknown";
export type MemoryTelemetryDecision = MemoryPolicyDecision;
export type MemoryTelemetryReason = MemoryPolicyResult["reason"];
export type MemoryOpaqueRequestReference = `request:${string}`;

export type RedactedMemoryPolicyTelemetry = Readonly<{
  event: "memory.policy";
  decision: MemoryTelemetryDecision;
  reason: MemoryTelemetryReason;
  operation: MemoryTelemetryOperation;
  scope: MemoryTelemetryScope;
  requestRef: MemoryOpaqueRequestReference;
}>;

type TelemetryInput = Pick<MemoryPolicyResult, "decision" | "reason" | "operation" | "scope"> & {
  requestId?: unknown;
};

function opaqueRequestReference(value: unknown): MemoryOpaqueRequestReference {
  const text = typeof value === "string" ? value.trim() : "unknown";
  let hash = 2166136261;
  for (const character of text) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  }
  return `request:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function redactOperation(value: string): MemoryTelemetryOperation {
  if (value === "read" || value === "readFile" || value === "get") {
    return "read";
  }
  if (value === "search") {
    return "search";
  }
  return "unknown";
}

function redactScope(value: string): MemoryTelemetryScope {
  if (value.startsWith("memory:private:")) {
    return "private";
  }
  if (value.startsWith("memory:session:")) {
    return "session";
  }
  return "unknown";
}

/**
 * Pure vocabulary helper. It produces no event and has no sink or policy effect.
 * Unknown operation/scope values are classified, never echoed.
 */
export function redactMemoryPolicyTelemetry(input: TelemetryInput): RedactedMemoryPolicyTelemetry {
  return Object.freeze({
    event: "memory.policy",
    decision: input.decision,
    reason: input.reason,
    operation: redactOperation(input.operation),
    scope: redactScope(input.scope),
    requestRef: opaqueRequestReference(input.requestId),
  });
}

export { opaqueRequestReference };
