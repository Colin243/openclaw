import { describe, expect, it } from "vitest";
import { createFeishuMemoryGrantCarrierIssuer } from "./feishu-memory-grant-carrier.js";

describe("Feishu memory grant carrier", () => {
  it("issues immutable search/read scopes and recognizes only its own carrier", () => {
    const issuer = createFeishuMemoryGrantCarrierIssuer();
    const assertCurrent = () => undefined;
    const carrier = issuer.issue({
      ownerKey: 'feishu:["app_1","acct_1","ou_user"]',
      policyKey: '["app_1","acct_1","rev_1",["ou_user"]]',
      assertCurrent,
    });

    expect(issuer.isIssued(carrier)).toBe(true);
    expect(carrier.operations).toEqual(["search", "read"]);
    expect(Object.isFrozen(carrier)).toBe(true);
    expect(Object.isFrozen(carrier.operations)).toBe(true);
    expect(carrier.assertCurrent).toBe(assertCurrent);
  });

  it("rejects structural clones and defaults absent values to deny", () => {
    const issuer = createFeishuMemoryGrantCarrierIssuer();
    const carrier = issuer.issue({
      ownerKey: "owner",
      policyKey: "policy",
      assertCurrent: () => undefined,
    });
    const clone = { ...carrier, operations: ["search", "read"] as const };

    expect(issuer.isIssued(undefined)).toBe(false);
    expect(issuer.isIssued(null)).toBe(false);
    expect(issuer.isIssued(clone)).toBe(false);
  });

  it("preserves live assertion semantics for later lifecycle checks", () => {
    const issuer = createFeishuMemoryGrantCarrierIssuer();
    let current = true;
    const carrier = issuer.issue({
      ownerKey: "owner",
      policyKey: "policy",
      assertCurrent: () => {
        if (!current) {
          throw new Error("Feishu memory grant is no longer current");
        }
      },
    });

    expect(() => carrier.assertCurrent()).not.toThrow();
    current = false;
    expect(() => carrier.assertCurrent()).toThrow("no longer current");
  });
});
