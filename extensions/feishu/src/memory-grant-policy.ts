import type { FeishuAccountConfig } from "./types.js";

export type FeishuMemoryGrantPolicy = Readonly<{
  accountId: string;
  appId: string;
  revision: string;
  privateReadOpenIds: readonly string[];
}>;

export type FeishuMemoryGrantSelection = Readonly<{
  accountId: string;
  appId: string;
  openId: string;
}>;

export type FeishuMemoryGrantDecision =
  | Readonly<{ decision: "deny" }>
  | Readonly<{
      decision: "allow";
      ownerKey: string;
      policyKey: string;
      operations: readonly ["search", "read"];
    }>;

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const hasOwn = (value: object, key: string): boolean => Object.hasOwn(value, key);
const isDenseStringArray = (value: unknown, item: (item: unknown) => boolean): value is unknown[] =>
  Array.isArray(value) && Object.keys(value).length === value.length && value.every(item);
const deny = Object.freeze({ decision: "deny" as const });
const operations = Object.freeze(["search", "read"] as const);
const identifier = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]+$/.test(value);
const openId = (value: unknown): value is string =>
  typeof value === "string" && /^ou_[A-Za-z0-9_-]+$/.test(value);

export function resolveFeishuMemoryGrantPolicy(params: {
  accountId: string;
  appId?: string;
  config: FeishuAccountConfig;
}): FeishuMemoryGrantPolicy | undefined {
  const configured = params.config.privateMemoryGrantPolicy;
  if (!configured || !identifier(params.accountId) || !identifier(params.appId)) {
    return undefined;
  }
  return Object.freeze({
    accountId: params.accountId,
    appId: params.appId,
    revision: configured.revision,
    privateReadOpenIds: Object.freeze([...configured.privateReadOpenIds]),
  });
}
/**
 * Select policy ONLY after the host has separately verified identity and admission.
 * An allow result is not a capability. The future issuer must validate opaque host
 * admission evidence and re-evaluate current policy at every protected effect.
 * Input is unknown deliberately: invalid/unvalidated configuration fails closed.
 */
export function selectFeishuMemoryGrantPolicy(
  policy: unknown,
  selection: FeishuMemoryGrantSelection,
): FeishuMemoryGrantDecision {
  if (
    !isPlainRecord(selection) ||
    !hasOwn(selection, "accountId") ||
    !hasOwn(selection, "appId") ||
    !hasOwn(selection, "openId") ||
    !identifier(selection.accountId) ||
    !identifier(selection.appId) ||
    !openId(selection.openId) ||
    !isPlainRecord(policy)
  ) {
    return deny;
  }
  const candidate = policy;
  const requiredKeys = ["accountId", "appId", "revision", "privateReadOpenIds"];
  if (
    Object.keys(candidate).some((key) => !requiredKeys.includes(key)) ||
    requiredKeys.some((key) => !hasOwn(candidate, key)) ||
    !identifier(candidate.accountId) ||
    candidate.accountId !== selection.accountId ||
    !identifier(candidate.appId) ||
    candidate.appId !== selection.appId ||
    !identifier(candidate.revision) ||
    !isDenseStringArray(candidate.privateReadOpenIds, openId) ||
    new Set(candidate.privateReadOpenIds).size !== candidate.privateReadOpenIds.length ||
    !candidate.privateReadOpenIds.includes(selection.openId)
  ) {
    return deny;
  }
  // Tuple encoding prevents ambiguous namespace concatenation. Entire policy content
  // participates in currency: changing grants without bumping revision still differs.
  const ownerKey = `feishu:${JSON.stringify([
    selection.appId,
    selection.accountId,
    selection.openId,
  ])}`;
  const policyKey = JSON.stringify([
    selection.appId,
    selection.accountId,
    candidate.revision,
    candidate.privateReadOpenIds.toSorted(),
  ]);
  return Object.freeze({ decision: "allow", ownerKey, policyKey, operations });
}
