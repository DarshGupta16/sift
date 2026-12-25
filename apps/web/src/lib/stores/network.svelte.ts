import { toastStore } from "./toast.svelte";
/** @arch-archetype state-store
 * @arch-rule Treat browser connectivity as advisory and keep all writes behind app APIs.
 * @arch-summary Exposes connectivity state and online-only action feedback.
 * @arch-assumes Network listeners are installed only in the browser.
 */
class NetworkStore {
  online = $state(true);
  pendingCount = $state(0);
  syncing = $state(false);
  private refs = 0;
  private handleOnline = () => { this.online = true; };
  private handleOffline = () => { this.online = false; };
  // @arch-flow-step Attaches shared connectivity listeners once and tears them down by reference count.
  init() {
    if (typeof window === "undefined") return () => {};
    this.refs++;
    if (this.refs === 1) {
      this.online = navigator.onLine;
      window.addEventListener("online", this.handleOnline);
      window.addEventListener("offline", this.handleOffline);
    }
    return () => {
      this.refs = Math.max(0, this.refs - 1);
      if (this.refs === 0) {
        window.removeEventListener("online", this.handleOnline);
        window.removeEventListener("offline", this.handleOffline);
      }
    };
  }
  // @arch-flow-step Blocks actions that cannot be safely queued and gives the user a clear reason.
  requireOnline(actionLabel: string) {
    if (this.online) return true;
    toastStore.show(`You're offline — reconnect to ${actionLabel}.`, "offline");
    return false;
  }
}
export const networkStore = new NetworkStore();
// @arch-flow-step Invalidates service-worker route responses before client-side data refresh.
export function sendSwInvalidate(paths?: string[]) {
  if (typeof navigator !== "undefined") navigator.serviceWorker?.controller?.postMessage({ type: "INVALIDATE_ROUTES", paths });
}
