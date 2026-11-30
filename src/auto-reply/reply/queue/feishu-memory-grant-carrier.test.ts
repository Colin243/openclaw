import { describe, expect, it } from "vitest";
import { createFeishuMemoryGrantCarrierIssuer } from "../feishu-memory-grant-carrier.js";
import { collectRuntimeMetadata, createOverflowSummaryRetrySource } from "./delivery-context.js";
import type { FollowupRun } from "./types.js";

function makeRun(carrier: FollowupRun["feishuMemoryGrantCarrier"]): FollowupRun {
  return {
    prompt: "queued",
    enqueuedAt: 1,
    run: {} as FollowupRun["run"],
    feishuMemoryGrantCarrier: carrier,
  };
}

describe("queued Feishu memory grant carrier handoff", () => {
  it("preserves the exact opaque carrier through collection and overflow retry", () => {
    const issuer = createFeishuMemoryGrantCarrierIssuer();
    const carrier = issuer.issue({
      ownerKey: "owner",
      policyKey: "policy",
      assertCurrent: () => undefined,
    });
    const source = makeRun(carrier);

    expect(collectRuntimeMetadata([source]).feishuMemoryGrantCarrier).toBe(carrier);
    expect(createOverflowSummaryRetrySource(source).feishuMemoryGrantCarrier).toBe(carrier);
  });

  it("drops the carrier when a collected group contains distinct grants", () => {
    const issuer = createFeishuMemoryGrantCarrierIssuer();
    const first = issuer.issue({
      ownerKey: "owner-1",
      policyKey: "policy-1",
      assertCurrent: () => undefined,
    });
    const second = issuer.issue({
      ownerKey: "owner-2",
      policyKey: "policy-2",
      assertCurrent: () => undefined,
    });

    expect(collectRuntimeMetadata([makeRun(first), makeRun(second)]).feishuMemoryGrantCarrier).toBe(
      undefined,
    );
  });
});
