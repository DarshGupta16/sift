import type { PostRecord } from "@sift/core";
import { networkStore, sendSwInvalidate } from "$lib/stores/network.svelte";
import { toastStore } from "$lib/stores/toast.svelte";
export type OfflineOpKind =
  | "post_patch"
  | "settings_patch"
  | "watchlist_patch"
  | "watchlist_delete"
  | "collection_patch"
  | "collection_item_add"
  | "collection_item_remove";
export interface OfflineOp {
  id?: number;
  kind: OfflineOpKind;
  url: string;
  method: "PATCH" | "PUT" | "DELETE";
  recordId?: string;
  collectionId?: string;
  patch: Record<string, unknown> | null;
  clientUpdatedAt: string;
}
type SettingsPatch = Record<string, unknown>;
function routesForOp(op: OfflineOp): string[] | undefined {
  if (op.kind === "post_patch") return ["/", "/feed", "/watchlist", "/audits", "/collections", "/collections/*"];
  if (op.kind === "collection_patch" || op.kind === "collection_item_add" || op.kind === "collection_item_remove") {
    return ["/", "/feed", "/collections", "/collections/*"];
  }
  if (op.kind === "watchlist_patch" || op.kind === "watchlist_delete") return ["/watchlist", "/"];
  return undefined;
}
/**
 * @arch-archetype state-store
 * @arch-rule Persist mutations FIFO and reconstruct optimistic overlays from the durable queue.
 * @arch-summary Queues offline-safe edits and replays them when connectivity returns.
 * @arch-assumes IndexedDB is available in the browser; APIs accept client_updated_at.
 */
class OutboxStore {
  postPatches = $state<Record<string, Partial<PostRecord>>>({});
  settingsPatch = $state<SettingsPatch | null>(null);
  watchlistPatches = $state<Record<string, { enabled?: boolean }>>({});
  deletedWatchlistIds = $state<Record<string, true>>({});
  collectionPatches = $state<Record<string, Record<string, unknown>>>({});
  collectionMembershipDeltas = $state<Record<string, Record<string, boolean>>>({});
  pendingCount = $state(0);
  ready = $state(false);
  private db: Promise<IDBDatabase> | null = null;
  private flushing = false;
  // @arch-flow-step Opens the one-store IndexedDB queue and upgrades it additively.
  private open() {
    if (!this.db) this.db = new Promise((resolve, reject) => {
      const req = indexedDB.open("sift-offline-ops", 1);
      req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains("offline_ops")) { const store = db.createObjectStore("offline_ops", { keyPath: "id", autoIncrement: true }); store.createIndex("clientUpdatedAt", "clientUpdatedAt"); } };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { this.db = null; reject(req.error); };
    });
    return this.db;
  }
  private async all(): Promise<OfflineOp[]> {
    const db = await this.open();
    return new Promise((resolve, reject) => { const req = db.transaction("offline_ops").objectStore("offline_ops").getAll(); req.onsuccess = () => resolve(req.result as OfflineOp[]); req.onerror = () => reject(req.error); });
  }
  private async put(op: OfflineOp) {
    const db = await this.open();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction("offline_ops", "readwrite");
      const req = tx.objectStore("offline_ops").add(op);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? req.error);
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
    });
  }
  private async remove(id: number) {
    const db = await this.open();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction("offline_ops", "readwrite");
      const req = tx.objectStore("offline_ops").delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? req.error);
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
    });
  }
  // @arch-flow-step Rebuilds all visible pending edits in strict FIFO order matching flush().
  private async rebuild() {
    const ops = (await this.all()).sort((a,b) => (a.id ?? 0) - (b.id ?? 0));
    const posts: Record<string, Partial<PostRecord>> = {}; let settings: SettingsPatch | null = null;
    const watch: Record<string, { enabled?: boolean }> = {}; const deleted: Record<string, true> = {};
    const colPatches: Record<string, Record<string, unknown>> = {};
    const colDeltas: Record<string, Record<string, boolean>> = {};
    for (const op of ops) {
      if (op.kind === "post_patch" && op.recordId && op.patch) posts[op.recordId] = { ...posts[op.recordId], ...op.patch } as Partial<PostRecord>;
      if (op.kind === "settings_patch" && op.patch) settings = { ...(settings ?? {}), ...op.patch };
      if (op.kind === "watchlist_patch" && op.recordId && op.patch) watch[op.recordId] = { ...watch[op.recordId], ...op.patch };
      if (op.kind === "watchlist_delete" && op.recordId) deleted[op.recordId] = true;
      if (op.kind === "collection_patch" && op.recordId && op.patch) colPatches[op.recordId] = { ...colPatches[op.recordId], ...op.patch };
      if (op.kind === "collection_item_add" && op.recordId && op.collectionId) {
        if (!colDeltas[op.recordId]) colDeltas[op.recordId] = {};
        colDeltas[op.recordId][op.collectionId] = true;
      }
      if (op.kind === "collection_item_remove" && op.recordId && op.collectionId) {
        if (!colDeltas[op.recordId]) colDeltas[op.recordId] = {};
        colDeltas[op.recordId][op.collectionId] = false;
      }
    }
    this.postPatches = posts; this.settingsPatch = settings; this.watchlistPatches = watch; this.deletedWatchlistIds = deleted;
    this.collectionPatches = colPatches; this.collectionMembershipDeltas = colDeltas;
    this.pendingCount = ops.length; networkStore.pendingCount = ops.length;
  }
  async init() {
    if (typeof window === "undefined") return;
    try { await this.rebuild(); } catch { /* Keep app usable if IndexedDB is blocked */ }
    finally { this.ready = true; }
  }
  applyPostOverlay(post: PostRecord) { return { ...post, ...this.postPatches[post.id] }; }
  applyPostCollectionIds(postId: string, baseIds: string[]): string[] {
    const deltas = this.collectionMembershipDeltas[postId];
    if (!deltas) return baseIds;
    const next = new Set(baseIds);
    for (const [colId, present] of Object.entries(deltas)) {
      if (present) next.add(colId);
      else next.delete(colId);
    }
    return [...next];
  }
  // @arch-flow-step Sends immediately online or persists a replayable operation on offline/network failure.
  async executeOrQueue(params: Omit<OfflineOp, "clientUpdatedAt" | "id">): Promise<{ queued: boolean; ok: boolean; data?: unknown; error?: string }> {
    const op: OfflineOp = { ...params, clientUpdatedAt: new Date().toISOString() };
    const body = params.patch ? { ...params.patch, client_updated_at: op.clientUpdatedAt } : undefined;
    const enqueue = async () => { await this.put(op); await this.rebuild(); toastStore.show("Saved offline — will sync when back online.", "info"); return { queued: true, ok: true }; };
    if (!navigator.onLine) return enqueue();
    try {
      const res = await fetch(op.url, { method: op.method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      if (res.ok) { sendSwInvalidate(routesForOp(op)); return { queued: false, ok: true, data: await res.json().catch(() => null) }; }
      if (res.status >= 500) return enqueue();
      return { queued: false, ok: false, error: ((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Could not save change." };
    } catch { return enqueue(); }
  }
  // @arch-flow-step Replays operations FIFO, retaining the queue at the first transient failure.
  async flush(onFlushed?: () => Promise<void>) {
    if (this.flushing || !navigator.onLine) return;
    this.flushing = true; networkStore.syncing = true; let syncedCount = 0; let discardedCount = 0;
    let invalidateAll = false;
    const invalidatePaths = new Set<string>();
    const trackOpRoutes = (op: OfflineOp) => {
      const routes = routesForOp(op);
      if (!routes) invalidateAll = true;
      else for (const r of routes) invalidatePaths.add(r);
    };
    try {
      for (const op of (await this.all()).sort((a,b) => (a.id ?? 0) - (b.id ?? 0))) {
        try {
          const res = await fetch(op.url, { method: op.method, headers: { "Content-Type": "application/json" }, body: op.patch ? JSON.stringify({ ...op.patch, client_updated_at: op.clientUpdatedAt }) : undefined });
          if (res.ok || res.status === 404) { if (op.id !== undefined) await this.remove(op.id); if (res.ok) { syncedCount++; trackOpRoutes(op); } continue; }
          if (res.status >= 500 || res.status === 429) break;
          if (res.status >= 400 && res.status < 500) { if (op.id !== undefined) await this.remove(op.id); discardedCount++; trackOpRoutes(op); toastStore.show("An offline change could not be applied and was discarded.", "error"); continue; }
        } catch { break; }
      }
      await this.rebuild();
      if (syncedCount || discardedCount) { sendSwInvalidate(invalidateAll ? undefined : [...invalidatePaths]); await onFlushed?.(); }
      if (syncedCount) toastStore.show(`Synced ${syncedCount} offline change${syncedCount === 1 ? "" : "s"}.`, "success");
    } finally { this.flushing = false; networkStore.syncing = false; }
  }
}
export const outboxStore = new OutboxStore();
