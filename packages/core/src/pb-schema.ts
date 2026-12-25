import type PocketBase from "pocketbase";
import {
  ARTICLE_STATUSES,
  AUDIT_RUN_MODES,
  AUDIT_RUN_STATUSES,
  COLLECTION_COLORS,
  COLLECTION_ICONS,
  COLLECTIONS,
  COMPILE_MODES,
  FEED_MODES,
  FEEDBACK_VALUES,
  ONBOARDING_STEPS,
  REPAIR_SOURCES,
  SCORE_STATUSES,
  SESSION_STATUSES,
  TARGET_ENDPOINTS,
  USAGE_OPERATIONS,
  X_AUTH_STATUSES,
} from "./constants";

interface FieldDef {
  name: string;
  type: string;
  required?: boolean;
  values?: readonly string[];
  collectionId?: string;
  cascadeDelete?: boolean;
  maxSelect?: number;
  max?: number;
  onCreate?: boolean;
  onUpdate?: boolean;
}

interface CollectionDef {
  name: string;
  fields: FieldDef[];
  indexes?: string[];
}

function buildCollectionDefs(sessionCollectionId: string): CollectionDef[] {
  return [
    {
      name: COLLECTIONS.sessions,
      fields: [
        { name: "window_label", type: "text", required: true },
        { name: "status", type: "select", values: SESSION_STATUSES, maxSelect: 1, required: true },
        { name: "feed_mode", type: "select", values: FEED_MODES, maxSelect: 1, required: true },
        { name: "post_cap", type: "number" },
        { name: "started_at", type: "date", required: true },
        { name: "ended_at", type: "date" },
        { name: "posts_harvested", type: "number" },
        { name: "posts_scored", type: "number" },
        { name: "schema_drift_events", type: "number" },
        { name: "error_message", type: "text" },
        { name: "drift_alert", type: "bool" },
      ],
      indexes: [
        "CREATE UNIQUE INDEX idx_sessions_single_running ON sessions (status) WHERE status = 'running'",
      ],
    },
    {
      name: COLLECTIONS.posts,
      fields: [
        { name: "source", type: "text", required: true },
        { name: "external_id", type: "text", required: true },
        { name: "url", type: "url", required: true },
        { name: "author_handle", type: "text", required: true },
        { name: "author_name", type: "text" },
        { name: "posted_at", type: "date" },
        { name: "harvested_at", type: "date" },
        {
          name: "session_id",
          type: "relation",
          collectionId: sessionCollectionId,
          cascadeDelete: false,
          maxSelect: 1,
        },
        { name: "text", type: "text", required: true },
        { name: "is_thread", type: "bool" },
        { name: "thread_post_count", type: "number" },
        { name: "is_promoted", type: "bool" },
        { name: "quoted_text", type: "text" },
        { name: "external_urls", type: "json" },
        { name: "article_text", type: "text" },
        { name: "article_status", type: "select", values: ARTICLE_STATUSES, maxSelect: 1 },
        { name: "score_status", type: "select", values: SCORE_STATUSES, maxSelect: 1 },
        { name: "jev_model", type: "text" },
        { name: "relevance", type: "number" },
        { name: "substance_score", type: "number" },
        { name: "substance_confidence", type: "number" },
        { name: "substance_probs", type: "json" },
        { name: "is_thread_prob", type: "number" },
        { name: "is_breaking_news", type: "number" },
        { name: "is_actionable_upcoming", type: "number" },
        { name: "watchlist_matches", type: "json" },
        { name: "pinned", type: "bool" },
        { name: "feedback", type: "select", values: FEEDBACK_VALUES, maxSelect: 1 },
        { name: "user_note", type: "text" },
        { name: "saved_note", type: "text", max: 10000 },
        { name: "feedback_audited", type: "bool" },
        { name: "field_updated_at", type: "json" },
      ],
      indexes: ["CREATE UNIQUE INDEX idx_posts_source_external ON posts (source, external_id)"],
    },
    {
      name: COLLECTIONS.collections,
      fields: [
        { name: "name", type: "text", required: true },
        { name: "description", type: "text", max: 1000 },
        { name: "color", type: "select", values: COLLECTION_COLORS, maxSelect: 1 },
        { name: "icon", type: "select", values: COLLECTION_ICONS, maxSelect: 1 },
        { name: "field_updated_at", type: "json" },
        { name: "created", type: "autodate", onCreate: true, onUpdate: false },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
    },
    {
      name: COLLECTIONS.seenItems,
      fields: [
        { name: "source", type: "text", required: true },
        { name: "external_id", type: "text", required: true },
        { name: "seen_at", type: "date", required: true },
      ],
      indexes: ["CREATE UNIQUE INDEX idx_seen_source_external ON seen_items (source, external_id)"],
    },
    {
      name: COLLECTIONS.watchlistRules,
      fields: [
        { name: "slug", type: "text", required: true },
        { name: "user_intent", type: "text", required: true },
        { name: "jev_instructions", type: "text" },
        { name: "criteria_true", type: "text" },
        { name: "criteria_false", type: "text" },
        { name: "threshold", type: "number" },
        { name: "require_upcoming", type: "bool" },
        { name: "enabled", type: "bool" },
        { name: "field_updated_at", type: "json" },
      ],
      indexes: ["CREATE UNIQUE INDEX idx_watchlist_slug ON watchlist_rules (slug)"],
    },
    {
      name: COLLECTIONS.tasteProfile,
      fields: [
        { name: "version", type: "number", required: true },
        { name: "is_active", type: "bool" },
        { name: "human_summary", type: "text", required: true },
        { name: "telegraphic_instructions", type: "text", required: true },
        { name: "compile_mode", type: "select", values: COMPILE_MODES, maxSelect: 1 },
        { name: "audit_diff_note", type: "text" },
        { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      ],
    },
    {
      name: COLLECTIONS.briefs,
      fields: [
        { name: "brief_date", type: "text", required: true },
        {
          name: "session_id",
          type: "relation",
          collectionId: sessionCollectionId,
          cascadeDelete: false,
          maxSelect: 1,
        },
        { name: "main_focus", type: "json" },
        { name: "daily_summary_md", type: "text", max: 20000 },
        { name: "watchlist_highlights", type: "json" },
        { name: "corpus_count", type: "number" },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
      indexes: ["CREATE UNIQUE INDEX idx_briefs_date ON briefs (brief_date)"],
    },
    {
      name: COLLECTIONS.parserMappings,
      fields: [
        { name: "version", type: "number", required: true },
        { name: "is_active", type: "bool" },
        { name: "target_endpoint", type: "select", values: TARGET_ENDPOINTS, maxSelect: 1 },
        { name: "mapping_json", type: "json" },
        { name: "repair_source", type: "select", values: REPAIR_SOURCES, maxSelect: 1 },
        { name: "validated_sample_count", type: "number" },
        { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      ],
    },
    {
      name: COLLECTIONS.usageLogs,
      fields: [
        {
          name: "session_id",
          type: "relation",
          collectionId: sessionCollectionId,
          cascadeDelete: false,
          maxSelect: 1,
        },
        { name: "provider", type: "text", required: true },
        { name: "model", type: "text", required: true },
        { name: "operation", type: "select", values: USAGE_OPERATIONS, maxSelect: 1 },
        { name: "input_tokens", type: "number" },
        { name: "output_tokens", type: "number" },
        { name: "estimated_cost_usd", type: "number" },
        { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      ],
    },
    {
      name: COLLECTIONS.auditRuns,
      fields: [
        { name: "mode", type: "select", values: AUDIT_RUN_MODES, maxSelect: 1, required: true },
        { name: "status", type: "select", values: AUDIT_RUN_STATUSES, maxSelect: 1, required: true },
        { name: "batch_id", type: "text" },
        { name: "input_file_id", type: "text" },
        { name: "output_file_id", type: "text" },
        { name: "custom_id", type: "text" },
        { name: "model", type: "text" },
        { name: "base_url", type: "text" },
        { name: "post_ids", type: "json" },
        { name: "feedback_snapshot", type: "json" },
        { name: "request_payload", type: "json" },
        { name: "gate_result", type: "json" },
        { name: "should_update", type: "bool" },
        { name: "rationale", type: "text" },
        { name: "resulting_profile_version", type: "number" },
        { name: "submitted_at", type: "date" },
        { name: "last_polled_at", type: "date" },
        { name: "completed_at", type: "date" },
        { name: "estimated_cost_usd", type: "number" },
        { name: "error_message", type: "text" },
        { name: "created", type: "autodate", onCreate: true, onUpdate: false },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
    },
    {
      name: COLLECTIONS.settings,
      fields: [
        { name: "singleton_key", type: "text", required: true },
        { name: "schedule_windows", type: "json" },
        { name: "window_run_history", type: "json" },
        { name: "feed_mode", type: "select", values: FEED_MODES, maxSelect: 1 },
        { name: "session_post_cap", type: "number" },
        { name: "session_timeout_min", type: "number" },
        { name: "default_relevance_threshold", type: "number" },
        { name: "curated_feed_limit", type: "number" },
        { name: "post_ttl_days", type: "number" },
        { name: "seen_ttl_days", type: "number" },
        { name: "timezone", type: "text" },
        { name: "onboarding_completed", type: "bool" },
        { name: "onboarding_step", type: "select", values: ONBOARDING_STEPS, maxSelect: 1 },
        { name: "x_auth_status", type: "select", values: X_AUTH_STATUSES, maxSelect: 1 },
        { name: "last_bootstrap_at", type: "date" },
        { name: "kinematics_config", type: "json" },
        { name: "jev_model", type: "text" },
        { name: "llm_audit_model", type: "text" },
        { name: "llm_strong_model", type: "text" },
        { name: "llm_audit_reasoning_effort", type: "text" },
        { name: "llm_strong_reasoning_effort", type: "text" },
        { name: "llm_base_url", type: "text" },
        { name: "llm_audit_base_url", type: "text" },
        { name: "typesafe_api_key_enc", type: "text" },
        { name: "llm_api_key_enc", type: "text" },
        { name: "llm_audit_api_key_enc", type: "text" },
        { name: "model_pricing", type: "json" },
        { name: "field_updated_at", type: "json" },
      ],
      indexes: ["CREATE UNIQUE INDEX idx_settings_singleton ON settings (singleton_key)"],
    },
  ];
}

function isNotFoundError(err: unknown): boolean {
  if (typeof err === "object" && err !== null && "status" in err) {
    return (err as { status?: number }).status === 404;
  }
  return false;
}

async function upsertCollection(pb: PocketBase, def: CollectionDef): Promise<string> {
  let existing: { id: string; fields?: Record<string, unknown>[]; indexes?: string[] } | null =
    null;
  try {
    existing = (await pb.collections.getOne(def.name)) as {
      id: string;
      fields?: Record<string, unknown>[];
      indexes?: string[];
    };
  } catch (err) {
    if (!isNotFoundError(err)) {
      throw err;
    }
  }

  if (existing) {
    const existingFields = Array.isArray(existing.fields) ? existing.fields : [];
    const existingNames = new Set(
      existingFields.map((f: Record<string, unknown>) => String(f.name ?? "")),
    );
    const missingFields = def.fields.filter((f) => !existingNames.has(String(f.name ?? "")));
    let fieldsChanged = missingFields.length > 0;
    const defFieldMap = new Map(def.fields.map((f) => [f.name, f]));
    const updatedExistingFields = existingFields.map((field: Record<string, unknown>) => {
      const defField = defFieldMap.get(String(field.name ?? ""));
      if (
        defField &&
        defField.type === "select" &&
        Array.isArray(defField.values) &&
        Array.isArray(field.values)
      ) {
        const currentValues = field.values.map(String);
        const currentSet = new Set(currentValues);
        const missingValues = defField.values.filter((v) => !currentSet.has(v));
        if (missingValues.length > 0) {
          fieldsChanged = true;
          return { ...field, values: [...currentValues, ...missingValues] };
        }
      }
      if (
        defField &&
        defField.type === "text" &&
        defField.max !== undefined &&
        field.max !== defField.max
      ) {
        fieldsChanged = true;
        return { ...field, max: defField.max };
      }
      return field;
    });
    await pb.collections.update(existing.id, {
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      ...(fieldsChanged ? { fields: [...updatedExistingFields, ...missingFields] } : {}),
      indexes: def.indexes ?? existing.indexes ?? [],
    });
    return existing.id;
  }

  const created = await pb.collections.create({
    name: def.name,
    type: "base",
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: def.fields,
    indexes: def.indexes ?? [],
  });
  return created.id;
}

/**
 * Idempotently creates/verifies all 12 PocketBase collections with superuser-only (`null`) API rules.
 * Caller must already be authenticated as `_superusers`.
 */
export async function ensurePocketBaseSchema(pb: PocketBase): Promise<void> {
  const sessionDef = buildCollectionDefs("")[0];
  const sessionCollectionId = await upsertCollection(pb, sessionDef);
  const allDefs = buildCollectionDefs(sessionCollectionId);
  const collectionIds = new Map<string, string>();
  for (const def of allDefs.slice(1)) {
    const id = await upsertCollection(pb, def);
    collectionIds.set(def.name, id);
  }
  const postsId = collectionIds.get(COLLECTIONS.posts);
  const collectionsId = collectionIds.get(COLLECTIONS.collections);
  if (postsId && collectionsId) {
    await upsertCollection(pb, {
      name: COLLECTIONS.collectionItems,
      fields: [
        {
          name: "collection_id",
          type: "relation",
          collectionId: collectionsId,
          cascadeDelete: true,
          maxSelect: 1,
          required: true,
        },
        {
          name: "post_id",
          type: "relation",
          collectionId: postsId,
          cascadeDelete: true,
          maxSelect: 1,
          required: true,
        },
        { name: "added_at", type: "date", required: true },
      ],
      indexes: [
        "CREATE UNIQUE INDEX idx_collection_items_unique ON collection_items (collection_id, post_id)",
        "CREATE INDEX idx_collection_items_post ON collection_items (post_id)",
      ],
    });
  }
}
