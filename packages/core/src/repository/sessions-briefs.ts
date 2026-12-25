import type PocketBase from "pocketbase";
import { COLLECTIONS } from "../constants";
import type { BriefRecord, SessionRecord } from "../types";
import { escapeFilterValue, isNotFoundError, isUniqueConstraintError } from "./helpers";

export async function getBriefByDate(pb: PocketBase, briefDate: string): Promise<BriefRecord | null> {
    try {
      return await pb
        .collection(COLLECTIONS.briefs)
        .getFirstListItem<BriefRecord>(`brief_date = "${escapeFilterValue(briefDate)}"`);
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

export async function listBriefs(pb: PocketBase, limit = 14): Promise<BriefRecord[]> {
    const result = await pb
      .collection(COLLECTIONS.briefs)
      .getList<BriefRecord>(1, limit, { sort: "-brief_date" });
    return result.items;
  }

export async function upsertBrief(pb: PocketBase, input: Omit<BriefRecord, "id" | "updated">): Promise<BriefRecord> {
    const existing = await getBriefByDate(pb, input.brief_date);
    if (existing) {
      return pb.collection(COLLECTIONS.briefs).update<BriefRecord>(existing.id, input);
    }
    try {
      return await pb.collection(COLLECTIONS.briefs).create<BriefRecord>(input);
    } catch (err) {
      if (!isUniqueConstraintError(err)) throw err;
      const retryExisting = await getBriefByDate(pb, input.brief_date);
      if (!retryExisting) throw err;
      return pb.collection(COLLECTIONS.briefs).update<BriefRecord>(retryExisting.id, input);
    }
  }

export async function getRunningSession(pb: PocketBase, ): Promise<SessionRecord | null> {
    try {
      return await pb
        .collection(COLLECTIONS.sessions)
        .getFirstListItem<SessionRecord>('status = "running"', { sort: "-started_at" });
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

export async function getSession(pb: PocketBase, id: string): Promise<SessionRecord | null> {
    try {
      return await pb.collection(COLLECTIONS.sessions).getOne<SessionRecord>(id);
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

export async function listSessions(pb: PocketBase, limit = 20): Promise<SessionRecord[]> {
    const result = await pb
      .collection(COLLECTIONS.sessions)
      .getList<SessionRecord>(1, limit, { sort: "-started_at" });
    return result.items;
  }

export async function createSession(pb: PocketBase, input: Omit<SessionRecord, "id">): Promise<SessionRecord> {
    if (input.status === "running") {
      const running = await getRunningSession(pb, );
      if (running) {
        throw new Error(`Single-browser lock active: session ${running.id} is already running.`);
      }
    }
    try {
      return await pb.collection(COLLECTIONS.sessions).create<SessionRecord>(input);
    } catch (err) {
      if (input.status === "running" && isUniqueConstraintError(err)) {
        const running = await getRunningSession(pb, );
        throw new Error(
          `Single-browser lock active: session ${running?.id ?? "unknown"} is already running.`,
        );
      }
      throw err;
    }
  }

export async function updateSession(pb: PocketBase, 
    id: string,
    patch: Partial<Omit<SessionRecord, "id">>,
  ): Promise<SessionRecord> {
    if (patch.status === "running") {
      const running = await getRunningSession(pb, );
      if (running && running.id !== id) {
        throw new Error(`Single-browser lock active: session ${running.id} is already running.`);
      }
    }
    try {
      return await pb.collection(COLLECTIONS.sessions).update<SessionRecord>(id, patch);
    } catch (err) {
      if (patch.status === "running" && isUniqueConstraintError(err)) {
        const running = await getRunningSession(pb, );
        throw new Error(
          `Single-browser lock active: session ${running?.id ?? "unknown"} is already running.`,
        );
      }
      throw err;
    }
  }

export async function reconcileStaleRunningSessions(pb: PocketBase, ): Promise<number> {
    const running = await pb.collection(COLLECTIONS.sessions).getFullList<SessionRecord>({
      filter: 'status = "running"',
    });
    const endedAt = new Date().toISOString();
    for (const session of running) {
      await pb.collection(COLLECTIONS.sessions).update(session.id, {
        status: "failed",
        ended_at: endedAt,
        error_message: session.error_message || "Reconciled stale running session after restart.",
      });
    }
    return running.length;
  }

