import { createHandoffIssuer } from "./feishu-memory-grant-carrier.internal.js";

export type FeishuMemoryGrantCarrier = Readonly<{
  ownerKey: string;
  policyKey: string;
  operations: readonly ["search", "read"];
  assertCurrent: () => void;
}>;

export type FeishuMemoryGrantCarrierIssuer = Readonly<{
  issue: (facts: {
    ownerKey: string;
    policyKey: string;
    assertCurrent: () => void;
  }) => FeishuMemoryGrantCarrier;
  isIssued: (value: unknown) => value is FeishuMemoryGrantCarrier;
}>;

const carrierByContext = new WeakMap<object, FeishuMemoryGrantCarrier>();

export function createFeishuMemoryGrantCarrierIssuer(): FeishuMemoryGrantCarrierIssuer {
  const issuer = createHandoffIssuer<FeishuMemoryGrantCarrier>();
  return Object.freeze({
    issue: (facts) => {
      const carrier = Object.freeze({
        ownerKey: facts.ownerKey,
        policyKey: facts.policyKey,
        operations: Object.freeze(["search", "read"] as const),
        assertCurrent: facts.assertCurrent,
      });
      return issuer.issue(carrier);
    },
    isIssued: issuer.isIssued,
  });
}

export const feishuMemoryGrantCarrierIssuer = createFeishuMemoryGrantCarrierIssuer();

export function attachFeishuMemoryGrantCarrier(context: object, carrier: unknown): void {
  if (feishuMemoryGrantCarrierIssuer.isIssued(carrier)) {
    carrierByContext.set(context, carrier);
  }
}

export function readFeishuMemoryGrantCarrier(
  context: object | undefined,
): FeishuMemoryGrantCarrier | undefined {
  const carrier = context ? carrierByContext.get(context) : undefined;
  return carrier && feishuMemoryGrantCarrierIssuer.isIssued(carrier) ? carrier : undefined;
}
