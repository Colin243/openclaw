import { throwSqliteLifecycleErrors } from "../infra/sqlite-lifecycle-errors.js";
import type { SqliteWorkerCloseReceipt } from "../infra/sqlite-worker-contract.js";
import { closeUnclaimedSharedStateSqliteWorkers } from "../infra/sqlite-worker-store.js";
import type { OpenClawAgentDatabaseWorkerLeaseReceipt } from "./openclaw-agent-db-lease.js";
import {
  cleanupRetiredAgentDatabaseLease,
  readAgentDatabaseClosedReceipt,
  publishAgentDatabaseCloseCheckpoint,
} from "./openclaw-agent-execution-cleanup.js";
import type {
  AgentDatabaseFileExecutionIdentity,
  AgentDatabaseNativeStore as Store,
} from "./openclaw-agent-execution-contract.js";
import type { OpenClawStateWorkerContext } from "./openclaw-state-worker-context.types.js";

type NativeStop = {
  stopped?: Promise<void>;
  readCloseReceipt?: () => SqliteWorkerCloseReceipt | undefined;
  readOpenRefused?: () => boolean;
};

type AgentNativeRetirementLifecycle = {
  hasRetirementReceipt(): boolean;
  waitForRetirement(): Promise<void>;
  retryLeaseCleanup(): Promise<void>;
  close(): Promise<void>;
};

export function createAgentNativeRetirementLifecycle({
  context,
  pathname,
  nativeStop,
  assertCleanupOwned,
  getOpening,
  getOpenedStore,
  getNativeIdentity,
  getLease,
  getLeaseCleanupPending,
  setLeaseCleanupPending,
  setRetiring,
}: {
  context: OpenClawStateWorkerContext;
  pathname: string;
  nativeStop: NativeStop;
  assertCleanupOwned: () => void;
  getOpening: () => Promise<Store | undefined> | undefined;
  getOpenedStore: () => Store | undefined;
  getNativeIdentity: () => AgentDatabaseFileExecutionIdentity | undefined;
  getLease: () => OpenClawAgentDatabaseWorkerLeaseReceipt | undefined;
  getLeaseCleanupPending: () => boolean;
  setLeaseCleanupPending: (pending: boolean) => void;
  setRetiring: (retiring: boolean) => void;
}): AgentNativeRetirementLifecycle {
  let closing: Promise<void> | undefined;

  const retryLeaseCleanup = () => {
    const lease = getLease();
    if (!getLeaseCleanupPending() || !nativeStop.stopped || !lease) {
      return Promise.resolve();
    }
    return cleanupRetiredAgentDatabaseLease({
      context,
      stopped: nativeStop.stopped,
      assertOwned: assertCleanupOwned,
      lease,
      readOpenRefused: nativeStop.readOpenRefused,
      closed: () =>
        readAgentDatabaseClosedReceipt(nativeStop.readCloseReceipt?.(), getNativeIdentity(), lease),
    }).then(() => {
      setLeaseCleanupPending(false);
    });
  };

  return {
    hasRetirementReceipt() {
      const identity = getNativeIdentity();
      const lease = getLease();
      return Boolean(
        identity &&
        lease &&
        readAgentDatabaseClosedReceipt(nativeStop.readCloseReceipt?.(), identity, lease),
      );
    },
    waitForRetirement() {
      return nativeStop.stopped?.then(() => undefined) ?? Promise.resolve();
    },
    retryLeaseCleanup,
    close() {
      if (getLeaseCleanupPending()) {
        return retryLeaseCleanup();
      }
      setRetiring(true);
      closing ??= (async () => {
        const errors: unknown[] = [];
        let storeClosed = false;
        const opening = getOpening();
        const openedStore = getOpenedStore();
        if (opening) {
          try {
            await opening.then(
              async (store) => {
                await store?.close();
                storeClosed = store !== undefined;
              },
              () =>
                openedStore
                  ? openedStore.close()
                  : closeUnclaimedSharedStateSqliteWorkers(pathname),
            );
          } catch (error) {
            errors.push(error);
          }
        }
        const lease = getLease();
        if (nativeStop.stopped && lease) {
          try {
            await cleanupRetiredAgentDatabaseLease({
              context,
              stopped: nativeStop.stopped,
              assertOwned: assertCleanupOwned,
              lease,
              readOpenRefused: nativeStop.readOpenRefused,
              closed: () =>
                storeClosed
                  ? readAgentDatabaseClosedReceipt(
                      nativeStop.readCloseReceipt?.(),
                      getNativeIdentity(),
                      lease,
                    )
                  : undefined,
            });
          } catch (error) {
            if (
              readAgentDatabaseClosedReceipt(
                nativeStop.readCloseReceipt?.(),
                getNativeIdentity(),
                lease,
              )
            ) {
              setLeaseCleanupPending(true);
            }
            errors.push(error);
          }
        }
        throwSqliteLifecycleErrors(errors, "Agent native close and lease cleanup failed");
        publishAgentDatabaseCloseCheckpoint(
          pathname,
          readAgentDatabaseClosedReceipt(
            nativeStop.readCloseReceipt?.(),
            getNativeIdentity(),
            lease,
          ),
          assertCleanupOwned,
        );
      })().catch((error: unknown) => {
        closing = undefined;
        throw error;
      });
      return closing;
    },
  };
}
