import { describe, expect, it } from "vitest";
import { FeishuAccountConfigSchema, FeishuConfigSchema } from "./config-schema.js";
import {
  resolveFeishuMemoryGrantPolicy,
  selectFeishuMemoryGrantPolicy,
} from "./memory-grant-policy.js";

const selection = { accountId: "main", appId: "cli_test", openId: "ou_alice" };
const policy = () => ({
  accountId: "main",
  appId: "cli_test",
  revision: "r1",
  privateReadOpenIds: ["ou_alice"],
});

describe("Feishu explicit memory policy (not authentication)", () => {
  it("accepts policy only on an account, not shared/root config", () => {
    expect(
      FeishuAccountConfigSchema.safeParse({
        appId: "cli_test",
        privateMemoryGrantPolicy: { revision: "r1", privateReadOpenIds: ["ou_alice"] },
      }).success,
    ).toBe(true);
    expect(
      FeishuConfigSchema.safeParse({
        privateMemoryGrantPolicy: { revision: "r1", privateReadOpenIds: ["ou_alice"] },
      }).success,
    ).toBe(false);
  });

  it("resolves only account-local policy", () => {
    const rootOnlyConfig = { appId: "cli_root" } as never;
    expect(
      resolveFeishuMemoryGrantPolicy({
        accountId: "main",
        appId: "cli_test",
        config: rootOnlyConfig,
      }),
    ).toBeUndefined();

    const accountConfig = {
      privateMemoryGrantPolicy: {
        revision: "r1",
        privateReadOpenIds: ["ou_alice"],
      },
    } as never;
    expect(
      resolveFeishuMemoryGrantPolicy({
        accountId: "main",
        appId: "cli_test",
        config: accountConfig,
      }),
    ).toMatchObject({ accountId: "main", appId: "cli_test", revision: "r1" });
  });

  it("denies absent and empty grants", () => {
    expect(selectFeishuMemoryGrantPolicy(undefined, selection).decision).toBe("deny");
    expect(selectFeishuMemoryGrantPolicy({}, selection).decision).toBe("deny");
    expect(
      selectFeishuMemoryGrantPolicy({ ...policy(), privateReadOpenIds: [] }, selection).decision,
    ).toBe("deny");
  });

  it("selects only fixed search/read policy with immutable result", () => {
    const result = selectFeishuMemoryGrantPolicy(policy(), selection);
    expect(result.decision).toBe("allow");
    if (result.decision !== "allow") {
      throw new Error("expected explicit policy selection");
    }
    expect(result.operations).toEqual(["search", "read"]);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.operations)).toBe(true);
    expect(result.ownerKey).toBe('feishu:["cli_test","main","ou_alice"]');
  });

  it.each(["*", "oc_group", "alice", " ou_alice", "ou_a:b", "ou_"])(
    "rejects malformed grant %s",
    (id) => {
      expect(
        selectFeishuMemoryGrantPolicy({ ...policy(), privateReadOpenIds: [id] }, selection)
          .decision,
      ).toBe("deny");
    },
  );

  it("rejects inherited and sparse policy fields", () => {
    const inherited = Object.create({ accountId: "main" });
    Object.assign(inherited, {
      appId: "cli_test",
      revision: "r1",
      privateReadOpenIds: ["ou_alice"],
    });
    expect(selectFeishuMemoryGrantPolicy(inherited, selection).decision).toBe("deny");

    const sparse = [] as string[];
    sparse[1] = "ou_alice";
    expect(
      selectFeishuMemoryGrantPolicy({ ...policy(), privateReadOpenIds: sparse }, selection)
        .decision,
    ).toBe("deny");
  });
  it("rejects duplicates, unsupported grants and account/app/user mismatch", () => {
    for (const candidate of [
      { ...policy(), privateReadOpenIds: ["ou_alice", "ou_alice"] },
      { ...policy(), scopes: ["write"] },
      { ...policy(), accountId: "other" },
      { ...policy(), appId: "cli_other" },
      { ...policy(), privateReadOpenIds: ["ou_bob"] },
    ]) {
      expect(selectFeishuMemoryGrantPolicy(candidate, selection).decision).toBe("deny");
    }
  });

  it("detects removal/content changes even without a revision bump", () => {
    const source = policy();
    const original = selectFeishuMemoryGrantPolicy(source, selection);
    source.privateReadOpenIds.push("ou_bob");
    const changed = selectFeishuMemoryGrantPolicy(source, selection);
    if (original.decision !== "allow" || changed.decision !== "allow") {
      throw new Error("expected explicit policy selections");
    }
    expect(changed.policyKey).not.toBe(original.policyKey);
    expect(selectFeishuMemoryGrantPolicy({ ...source, revision: "r2" }, selection)).not.toEqual(
      changed,
    );
    source.privateReadOpenIds = [];
    expect(selectFeishuMemoryGrantPolicy(source, selection).decision).toBe("deny");
    expect(original.operations).toEqual(["search", "read"]);
  });
});
