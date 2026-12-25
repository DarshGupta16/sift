import type { TargetEndpoint } from "../constants";
import { nextId, type MemoryStore } from "./state";
import type {
  AuditRunRecord, BriefRecord, ParserMappingRecord, SessionRecord, TasteProfileRecord,
  UsageLogRecord, WatchlistRuleRecord,
} from "../types";

export async function listWatchlistRules(store: MemoryStore, enabledOnly = false): Promise<WatchlistRuleRecord[]> {
  return [...store.watchlistRules.values()].filter((r) => (enabledOnly ? r.enabled : true)).sort((a, b) => a.slug.localeCompare(b.slug)).map((r) => structuredClone(r));
}
export async function getWatchlistRule(store: MemoryStore, id: string): Promise<WatchlistRuleRecord | null> {
  const row = store.watchlistRules.get(id); return row ? structuredClone(row) : null;
}
export async function createWatchlistRule(store: MemoryStore, input: Omit<WatchlistRuleRecord, "id">): Promise<WatchlistRuleRecord> {
  for (const existing of store.watchlistRules.values()) if (existing.slug === input.slug) throw new Error(`Duplicate watchlist rule slug: ${input.slug}`);
  const created: WatchlistRuleRecord = { ...structuredClone(input), id: nextId(store, "watch") };
  store.watchlistRules.set(created.id, created); return structuredClone(created);
}
export async function updateWatchlistRule(store: MemoryStore, id: string, patch: Partial<Omit<WatchlistRuleRecord, "id">>): Promise<WatchlistRuleRecord> {
  const existing = store.watchlistRules.get(id);
  if (!existing) throw new Error(`Watchlist rule not found: ${id}`);
  if (patch.slug && patch.slug !== existing.slug) for (const row of store.watchlistRules.values()) if (row.id !== id && row.slug === patch.slug) throw new Error(`Duplicate watchlist rule slug: ${patch.slug}`);
  const updated: WatchlistRuleRecord = { ...existing, ...structuredClone(patch), id };
  store.watchlistRules.set(id, updated); return structuredClone(updated);
}
export async function deleteWatchlistRule(store: MemoryStore, id: string): Promise<void> { store.watchlistRules.delete(id); }
export async function getActiveTasteProfile(store: MemoryStore): Promise<TasteProfileRecord | null> {
  const active = store.tasteProfiles.filter((p) => p.is_active).sort((a, b) => b.version - a.version)[0]; return active ? structuredClone(active) : null;
}
export async function listTasteProfiles(store: MemoryStore): Promise<TasteProfileRecord[]> { return [...store.tasteProfiles].sort((a, b) => b.version - a.version).map((p) => structuredClone(p)); }
export async function createTasteProfileVersion(store: MemoryStore, input: Omit<TasteProfileRecord, "id" | "version" | "is_active" | "created">): Promise<TasteProfileRecord> {
  const maxVersion = store.tasteProfiles.reduce((max, p) => Math.max(max, p.version), 0);
  for (const row of store.tasteProfiles) row.is_active = false;
  const created: TasteProfileRecord = { ...structuredClone(input), id: nextId(store, "profile"), version: maxVersion + 1, is_active: true, created: new Date().toISOString() };
  store.tasteProfiles.push(created); return structuredClone(created);
}
export async function getBriefByDate(store: MemoryStore, briefDate: string): Promise<BriefRecord | null> {
  const row = store.briefs.get(briefDate); return row ? structuredClone(row) : null;
}
export async function listBriefs(store: MemoryStore, limit = 14): Promise<BriefRecord[]> { return [...store.briefs.values()].sort((a, b) => b.brief_date.localeCompare(a.brief_date)).slice(0, limit).map((b) => structuredClone(b)); }
export async function upsertBrief(store: MemoryStore, input: Omit<BriefRecord, "id" | "updated">): Promise<BriefRecord> {
  const existing = store.briefs.get(input.brief_date);
  const updated: BriefRecord = { ...structuredClone(input), id: existing?.id ?? nextId(store, "brief"), updated: new Date().toISOString() };
  store.briefs.set(input.brief_date, updated); return structuredClone(updated);
}
export function findRunningSessionSync(store: MemoryStore): SessionRecord | undefined {
  return [...store.sessions.values()].filter((s) => s.status === "running").sort((a, b) => b.started_at.localeCompare(a.started_at))[0];
}
export async function getRunningSession(store: MemoryStore): Promise<SessionRecord | null> { const running = findRunningSessionSync(store); return running ? structuredClone(running) : null; }
export async function getSession(store: MemoryStore, id: string): Promise<SessionRecord | null> { const row = store.sessions.get(id); return row ? structuredClone(row) : null; }
export async function listSessions(store: MemoryStore, limit = 20): Promise<SessionRecord[]> { return [...store.sessions.values()].sort((a, b) => b.started_at.localeCompare(a.started_at)).slice(0, limit).map((s) => structuredClone(s)); }
export async function createSession(store: MemoryStore, input: Omit<SessionRecord, "id">): Promise<SessionRecord> {
  if (input.status === "running") { const running = findRunningSessionSync(store); if (running) throw new Error(`Single-browser lock active: session ${running.id} is already running.`); }
  const created: SessionRecord = { ...structuredClone(input), id: nextId(store, "session") };
  store.sessions.set(created.id, created); return structuredClone(created);
}
export async function updateSession(store: MemoryStore, id: string, patch: Partial<Omit<SessionRecord, "id">>): Promise<SessionRecord> {
  const existing = store.sessions.get(id); if (!existing) throw new Error(`Session not found: ${id}`);
  if (patch.status === "running") { const running = findRunningSessionSync(store); if (running && running.id !== id) throw new Error(`Single-browser lock active: session ${running.id} is already running.`); }
  const updated: SessionRecord = { ...existing, ...structuredClone(patch), id }; store.sessions.set(id, updated); return structuredClone(updated);
}
export async function reconcileStaleRunningSessions(store: MemoryStore): Promise<number> {
  let count = 0; const endedAt = new Date().toISOString();
  for (const session of store.sessions.values()) if (session.status === "running") {
    session.status = "failed"; session.ended_at = endedAt;
    session.error_message = session.error_message || "Reconciled stale running session after restart."; count += 1;
  }
  return count;
}
export async function getActiveParserMapping(store: MemoryStore, endpoint: TargetEndpoint): Promise<ParserMappingRecord | null> {
  const active = store.parserMappings.filter((m) => m.target_endpoint === endpoint && m.is_active).sort((a, b) => b.version - a.version)[0]; return active ? structuredClone(active) : null;
}
export async function listParserMappings(store: MemoryStore, endpoint?: TargetEndpoint): Promise<ParserMappingRecord[]> {
  return store.parserMappings.filter((m) => (endpoint ? m.target_endpoint === endpoint : true)).sort((a, b) => b.version - a.version).map((m) => structuredClone(m));
}
export async function promoteParserMapping(store: MemoryStore, input: Omit<ParserMappingRecord, "id" | "version" | "is_active" | "created">): Promise<ParserMappingRecord> {
  const sameEndpoint = store.parserMappings.filter((m) => m.target_endpoint === input.target_endpoint);
  const maxVersion = sameEndpoint.reduce((max, m) => Math.max(max, m.version), 0);
  for (const row of sameEndpoint) row.is_active = false;
  const created: ParserMappingRecord = { ...structuredClone(input), id: nextId(store, "mapping"), version: maxVersion + 1, is_active: true, created: new Date().toISOString() };
  store.parserMappings.push(created); return structuredClone(created);
}
export async function recordUsage(store: MemoryStore, input: Omit<UsageLogRecord, "id" | "created">): Promise<UsageLogRecord> {
  const created: UsageLogRecord = { ...structuredClone(input), id: nextId(store, "usage"), created: new Date().toISOString() };
  store.usageLogs.push(created); return structuredClone(created);
}
export async function listUsageLogs(store: MemoryStore, sinceIso?: string): Promise<UsageLogRecord[]> {
  return store.usageLogs.filter((l) => (sinceIso ? l.created >= sinceIso : true)).sort((a, b) => a.created.localeCompare(b.created)).map((l) => structuredClone(l));
}
export async function getActiveAuditRun(store: MemoryStore): Promise<AuditRunRecord | null> {
  const active = store.auditRuns.filter((r) => r.mode === "batch" && (r.status === "validating" || r.status === "in_progress" || r.status === "finalizing")).sort((a, b) => b.submitted_at.localeCompare(a.submitted_at))[0];
  return active ? structuredClone(active) : null;
}
export async function listAuditRuns(store: MemoryStore, limit = 30): Promise<AuditRunRecord[]> {
  return [...store.auditRuns].sort((a, b) => (b.submitted_at || b.created).localeCompare(a.submitted_at || a.created)).slice(0, limit).map((r) => structuredClone(r));
}
export async function createAuditRun(store: MemoryStore, input: Omit<AuditRunRecord, "id" | "created" | "updated">): Promise<AuditRunRecord> {
  const now = new Date().toISOString();
  const created: AuditRunRecord = { ...structuredClone(input), id: nextId(store, "audit"), created: now, updated: now };
  store.auditRuns.push(created); return structuredClone(created);
}
export async function updateAuditRun(store: MemoryStore, id: string, patch: Partial<Omit<AuditRunRecord, "id" | "created" | "updated">>): Promise<AuditRunRecord> {
  const index = store.auditRuns.findIndex((r) => r.id === id);
  if (index < 0) throw new Error(`Audit run not found: ${id}`);
  const updated: AuditRunRecord = { ...store.auditRuns[index], ...structuredClone(patch), id, updated: new Date().toISOString() };
  store.auditRuns[index] = updated; return structuredClone(updated);
}
