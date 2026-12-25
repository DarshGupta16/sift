/**
 * @arch-archetype policy
 * @arch-rule Resolve each field independently against its persisted logical timestamp.
 * @arch-summary Applies incoming field changes that are not older than the recorded write.
 * @arch-assumes Timestamps are ISO strings and server time is the trust boundary.
 */
export function resolveLwwPatch<T extends Record<string, unknown>>(
  existingFieldMap: Record<string, string> | null | undefined,
  incomingPatch: T,
  clientUpdatedAt?: string,
  serverNowIso = new Date().toISOString(),
): {
  appliedPatch: Partial<T>;
  nextFieldUpdatedAt: Record<string, string>;
  appliedFields: string[];
  skippedFields: string[];
  changed: boolean;
} {
  // @arch-flow-step Validates the client clock and clamps corrupt or excessively future timestamps.
  const serverMs = Date.parse(serverNowIso);
  const clientMs = clientUpdatedAt ? Date.parse(clientUpdatedAt) : Number.NaN;
  const effectiveIso =
    !Number.isFinite(clientMs) || !Number.isFinite(serverMs) || clientMs > serverMs + 300_000
      ? serverNowIso
      : clientUpdatedAt!;
  const effectiveMs = Date.parse(effectiveIso);
  const nextFieldUpdatedAt = { ...(existingFieldMap ?? {}) };
  const appliedPatch: Partial<T> = {};
  const appliedFields: string[] = [];
  const skippedFields: string[] = [];
  // @arch-flow-step Compares every defined field independently to preserve unrelated concurrent edits.
  for (const [field, value] of Object.entries(incomingPatch)) {
    if (value === undefined) continue;
    const existingMs = Date.parse(existingFieldMap?.[field] ?? "");
    if (Number.isFinite(existingMs) && effectiveMs < existingMs) {
      skippedFields.push(field);
      continue;
    }
    appliedPatch[field as keyof T] = value as T[keyof T];
    nextFieldUpdatedAt[field] = effectiveIso;
    appliedFields.push(field);
  }
  return { appliedPatch, nextFieldUpdatedAt, appliedFields, skippedFields, changed: appliedFields.length > 0 };
}
