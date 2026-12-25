import type PocketBase from "pocketbase";
import { COLLECTIONS } from "../constants";
import type { UsageLogRecord, AuditRunRecord } from "../types";
import { escapeFilterValue, isNotFoundError, isUniqueConstraintError } from "./helpers";

export async function recordUsage(pb: PocketBase, input: Omit<UsageLogRecord, "id" | "created">): Promise<UsageLogRecord> {
    return pb.collection(COLLECTIONS.usageLogs).create<UsageLogRecord>(input);
  }

export async function listUsageLogs(pb: PocketBase, sinceIso?: string): Promise<UsageLogRecord[]> {
    return pb.collection(COLLECTIONS.usageLogs).getFullList<UsageLogRecord>({
      filter: sinceIso ? `created >= "${escapeFilterValue(sinceIso)}"` : undefined,
      sort: "created",
    });
  }

export async function getActiveAuditRun(pb: PocketBase, ): Promise<AuditRunRecord | null> {
    try {
      return await pb
        .collection(COLLECTIONS.auditRuns)
        .getFirstListItem<AuditRunRecord>(
          'mode = "batch" && (status = "validating" || status = "in_progress" || status = "finalizing")',
          { sort: "-submitted_at" },
        );
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

export async function listAuditRuns(pb: PocketBase, limit = 30): Promise<AuditRunRecord[]> {
    const result = await pb
      .collection(COLLECTIONS.auditRuns)
      .getList<AuditRunRecord>(1, limit, { sort: "-submitted_at,-created" });
    return result.items;
  }

export async function createAuditRun(pb: PocketBase, 
    input: Omit<AuditRunRecord, "id" | "created" | "updated">,
  ): Promise<AuditRunRecord> {
    return pb.collection(COLLECTIONS.auditRuns).create<AuditRunRecord>(input);
  }

export async function updateAuditRun(pb: PocketBase, 
    id: string,
    patch: Partial<Omit<AuditRunRecord, "id" | "created" | "updated">>,
  ): Promise<AuditRunRecord> {
    return pb.collection(COLLECTIONS.auditRuns).update<AuditRunRecord>(id, patch);
  }

