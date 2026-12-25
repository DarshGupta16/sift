import type PocketBase from "pocketbase";
import { COLLECTIONS } from "../constants";
import type { WatchlistRuleRecord, TasteProfileRecord } from "../types";
import { escapeFilterValue, isNotFoundError, isUniqueConstraintError } from "./helpers";

export async function listWatchlistRules(pb: PocketBase, enabledOnly = false): Promise<WatchlistRuleRecord[]> {
    return pb.collection(COLLECTIONS.watchlistRules).getFullList<WatchlistRuleRecord>({
      filter: enabledOnly ? "enabled = true" : undefined,
      sort: "slug",
    });
  }

export async function getWatchlistRule(pb: PocketBase, id: string): Promise<WatchlistRuleRecord | null> {
    try {
      return await pb.collection(COLLECTIONS.watchlistRules).getOne<WatchlistRuleRecord>(id);
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

export async function createWatchlistRule(pb: PocketBase, input: Omit<WatchlistRuleRecord, "id">): Promise<WatchlistRuleRecord> {
    return pb.collection(COLLECTIONS.watchlistRules).create<WatchlistRuleRecord>(input);
  }

export async function updateWatchlistRule(pb: PocketBase, 
    id: string,
    patch: Partial<Omit<WatchlistRuleRecord, "id">>,
  ): Promise<WatchlistRuleRecord> {
    return pb.collection(COLLECTIONS.watchlistRules).update<WatchlistRuleRecord>(id, patch);
  }

export async function deleteWatchlistRule(pb: PocketBase, id: string): Promise<void> {
    await pb.collection(COLLECTIONS.watchlistRules).delete(id);
  }

export async function getActiveTasteProfile(pb: PocketBase, ): Promise<TasteProfileRecord | null> {
    try {
      return await pb
        .collection(COLLECTIONS.tasteProfile)
        .getFirstListItem<TasteProfileRecord>("is_active = true", { sort: "-version" });
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

export async function listTasteProfiles(pb: PocketBase, ): Promise<TasteProfileRecord[]> {
    return pb
      .collection(COLLECTIONS.tasteProfile)
      .getFullList<TasteProfileRecord>({ sort: "-version" });
  }

