import type { CollectionColor, CollectionIconName, CollectionWithCount } from "@sift/core";
import { outboxStore } from "$lib/offline/outbox.svelte";
import { toastStore } from "$lib/stores/toast.svelte";

/**
 * @arch-archetype state-store
 * @arch-rule Hydrate from SSR layout data and apply offline outbox deltas on reads.
 * @arch-summary Shared reactive store for collections and post-to-collection membership.
 */
class CollectionsStore {
  collections = $state<CollectionWithCount[]>([]);
  postCollectionMap = $state<Record<string, string[]>>({});
  private toggleChains = new Map<string, Promise<boolean>>();

  hydrate(collections: CollectionWithCount[], postCollectionMap: Record<string, string[]>) {
    this.collections = collections;
    this.postCollectionMap = postCollectionMap;
  }

  getCollectionIdsForPost(postId: string): string[] {
    const base = this.postCollectionMap[postId] ?? [];
    return outboxStore.applyPostCollectionIds(postId, base);
  }

  isPostInCollection(postId: string, collectionId: string): boolean {
    return this.getCollectionIdsForPost(postId).includes(collectionId);
  }

  getCollection(id: string): CollectionWithCount | undefined {
    const col = this.collections.find((c) => c.id === id);
    if (!col) return undefined;
    const patch = outboxStore.collectionPatches[id];
    return patch ? ({ ...col, ...patch } as CollectionWithCount) : col;
  }

  getAllCollections(): CollectionWithCount[] {
    return this.collections.map((col) => {
      const patch = outboxStore.collectionPatches[col.id];
      return patch ? ({ ...col, ...patch } as CollectionWithCount) : col;
    });
  }

  private setMembershipLocal(postId: string, collectionId: string, add: boolean) {
    const prev = this.postCollectionMap[postId] ?? [];
    const had = prev.includes(collectionId);
    if (add && !had) {
      this.postCollectionMap = { ...this.postCollectionMap, [postId]: [...prev, collectionId] };
      this.collections = this.collections.map((c) =>
        c.id === collectionId ? { ...c, item_count: c.item_count + 1 } : c,
      );
    } else if (!add && had) {
      this.postCollectionMap = {
        ...this.postCollectionMap,
        [postId]: prev.filter((id) => id !== collectionId),
      };
      this.collections = this.collections.map((c) =>
        c.id === collectionId ? { ...c, item_count: Math.max(0, c.item_count - 1) } : c,
      );
    }
  }

  async togglePostInCollection(collectionId: string, postId: string): Promise<boolean> {
    const key = `${collectionId}:${postId}`;
    const prev = this.toggleChains.get(key) ?? Promise.resolve(true);
    const next = prev.catch(() => true).then(async () => {
      const currentlyIn = this.isPostInCollection(postId, collectionId);
      const add = !currentlyIn;
      const res = await outboxStore.executeOrQueue({
        kind: add ? "collection_item_add" : "collection_item_remove",
        url: `/api/collections/${collectionId}/posts/${postId}`,
        method: add ? "PUT" : "DELETE",
        recordId: postId,
        collectionId,
        patch: null,
      });
      if (!res.ok) {
        toastStore.show(res.error || "Could not update collection.", "error");
        return false;
      }
      if (!res.queued) {
        this.setMembershipLocal(postId, collectionId, add);
      }
      return true;
    });
    this.toggleChains.set(key, next);
    next.finally(() => { if (this.toggleChains.get(key) === next) this.toggleChains.delete(key); });
    return next;
  }

  async createCollection(input: {
    name: string;
    description?: string;
    color?: CollectionColor;
    icon?: CollectionIconName;
  }): Promise<CollectionWithCount | null> {
    try {
      const res = await fetch("/api/collections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        toastStore.show(data.error || "Could not create collection.", "error");
        return null;
      }
      const created = (await res.json()) as CollectionWithCount;
      this.collections = [...this.collections, created].sort((a, b) =>
        a.name.localeCompare(b.name),
      );
      return created;
    } catch {
      toastStore.show("Creating a collection requires a connection.", "error");
      return null;
    }
  }

  async updateCollection(
    id: string,
    patch: Partial<{
      name: string;
      description: string;
      color: CollectionColor;
      icon: CollectionIconName;
    }>,
  ): Promise<boolean> {
    const res = await outboxStore.executeOrQueue({
      kind: "collection_patch",
      url: `/api/collections/${id}`,
      method: "PATCH",
      recordId: id,
      patch,
    });
    if (!res.ok) {
      toastStore.show(res.error || "Could not update collection.", "error");
      return false;
    }
    if (!res.queued && res.data) {
      const updated = res.data as CollectionWithCount;
      this.collections = this.collections
        .map((c) => (c.id === id ? updated : c))
        .sort((a, b) => a.name.localeCompare(b.name));
    }
    return true;
  }

  async deleteCollection(id: string): Promise<boolean> {
    try {
      const res = await fetch(`/api/collections/${id}`, { method: "DELETE" });
      if (!res.ok) {
        toastStore.show("Could not delete collection.", "error");
        return false;
      }
      this.collections = this.collections.filter((c) => c.id !== id);
      const nextMap: Record<string, string[]> = {};
      for (const [postId, ids] of Object.entries(this.postCollectionMap)) {
        const filtered = ids.filter((colId) => colId !== id);
        if (filtered.length > 0) nextMap[postId] = filtered;
      }
      this.postCollectionMap = nextMap;
      return true;
    } catch {
      toastStore.show("Deleting a collection requires a connection.", "error");
      return false;
    }
  }
}

export const collectionsStore = new CollectionsStore();
