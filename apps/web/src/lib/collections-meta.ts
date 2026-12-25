import type { CollectionColor, CollectionIconName } from "@sift/core";

export const COLLECTION_COLOR_LIST: readonly CollectionColor[] = [
  "slate",
  "blue",
  "emerald",
  "amber",
  "rose",
  "violet",
  "cyan",
  "orange",
];

export const COLLECTION_ICON_LIST: readonly CollectionIconName[] = [
  "bookmark",
  "folder",
  "star",
  "sparkles",
  "book",
  "code",
  "bulb",
  "flame",
  "heart",
  "tag",
  "archive",
  "compass",
];

export const COLLECTION_COLOR_META: Record<
  CollectionColor,
  { label: string; dot: string; softBg: string; border: string }
> = {
  slate: {
    label: "Slate",
    dot: "#64748b",
    softBg: "rgba(100, 116, 139, 0.14)",
    border: "rgba(100, 116, 139, 0.35)",
  },
  blue: {
    label: "Blue",
    dot: "#3b82f6",
    softBg: "rgba(59, 130, 246, 0.14)",
    border: "rgba(59, 130, 246, 0.35)",
  },
  emerald: {
    label: "Emerald",
    dot: "#10b981",
    softBg: "rgba(16, 185, 129, 0.14)",
    border: "rgba(16, 185, 129, 0.35)",
  },
  amber: {
    label: "Amber",
    dot: "#f59e0b",
    softBg: "rgba(245, 158, 11, 0.14)",
    border: "rgba(245, 158, 11, 0.35)",
  },
  rose: {
    label: "Rose",
    dot: "#f43f5e",
    softBg: "rgba(244, 63, 94, 0.14)",
    border: "rgba(244, 63, 94, 0.35)",
  },
  violet: {
    label: "Violet",
    dot: "#8b5cf6",
    softBg: "rgba(139, 92, 246, 0.14)",
    border: "rgba(139, 92, 246, 0.35)",
  },
  cyan: {
    label: "Cyan",
    dot: "#06b6d4",
    softBg: "rgba(6, 182, 212, 0.14)",
    border: "rgba(6, 182, 212, 0.35)",
  },
  orange: {
    label: "Orange",
    dot: "#f97316",
    softBg: "rgba(249, 115, 22, 0.14)",
    border: "rgba(249, 115, 22, 0.35)",
  },
};

export const COLLECTION_ICON_LABELS: Record<CollectionIconName, string> = {
  bookmark: "Bookmark",
  folder: "Folder",
  star: "Star",
  sparkles: "Sparkles",
  book: "Book",
  code: "Code",
  bulb: "Idea",
  flame: "Hot",
  heart: "Favorite",
  tag: "Tag",
  archive: "Archive",
  compass: "Explore",
};
