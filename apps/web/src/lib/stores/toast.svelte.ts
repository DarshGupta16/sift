/**
 * @arch-archetype state-store
 * @arch-rule Deduplicate active notices and expire each notice after its display interval.
 * @arch-summary Holds transient user-facing status messages.
 * @arch-assumes Browser timers are available when notifications are shown.
 */
export type ToastTone = "info" | "offline" | "error" | "success";
export interface ToastItem { id: number; message: string; tone: ToastTone }

class ToastStore {
  items = $state<ToastItem[]>([]);
  private nextId = 1;
  // @arch-flow-step Adds a unique notice and schedules its dismissal.
  show(message: string, tone: ToastTone = "info", durationMs = 3600) {
    if (this.items.some((item) => item.message === message)) return;
    const id = this.nextId++;
    this.items = [...this.items, { id, message, tone }];
    setTimeout(() => this.dismiss(id), durationMs);
  }
  // @arch-flow-step Removes a notice immediately when dismissed by timer or user.
  dismiss(id: number) { this.items = this.items.filter((item) => item.id !== id); }
}
export const toastStore = new ToastStore();
