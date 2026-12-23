import { getUtcRangeForLocalDate, type PostRecord } from "@sift/core";
import { getTodayDateString } from "$lib/format";
import { renderSafeMarkdown } from "$lib/markdown";
import { getRepo } from "$lib/server/repo";
import type { PageServerLoad } from "./$types";

function formatBriefDate(dateStr: string): string {
  const date = new Date(`${dateStr}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return dateStr;
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function estimateReadMinutes(markdown: string): number {
  const plain = markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/[#>*_`~-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = plain ? plain.split(" ").length : 0;
  return Math.max(1, Math.round(words / 220));
}

function tweetStatusId(url: string): string | null {
  const match = url.match(/(?:x|twitter)\.com\/[^/]+\/status\/(\d+)/i);
  return match ? match[1] : null;
}

function buildTweetPreviews(posts: PostRecord[]) {
  const previews: Record<
    string,
    { author_name: string; author_handle: string; text: string; posted_at: string }
  > = {};
  for (const post of posts) {
    const id = tweetStatusId(post.url);
    if (!id || previews[id]) continue;
    previews[id] = {
      author_name: post.author_name || post.author_handle,
      author_handle: post.author_handle,
      text: post.text.length > 400 ? `${post.text.slice(0, 400).trimEnd()}…` : post.text,
      posted_at: post.posted_at,
    };
  }
  return previews;
}

export const load: PageServerLoad = async () => {
  const repo = await getRepo();
  const settings = await repo.getSettings();
  const briefDate = getTodayDateString(settings.timezone);
  const { sinceIso, untilIso } = getUtcRangeForLocalDate(briefDate, settings.timezone);

  const [brief, recentPosts, dayPosts] = await Promise.all([
    repo.getBriefByDate(briefDate),
    repo.listPosts({ limit: 80 }),
    repo.listPosts({ since_iso: sinceIso, until_iso: untilIso, limit: 500 }),
  ]);

  const postMap = new Map(recentPosts.map((p) => [p.id, p]));
  const focusPosts = (brief?.main_focus ?? [])
    .slice(0, 4)
    .map((item) => {
      const post = postMap.get(item.post_id);
      return post ? { ...item, post } : null;
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  const previewPosts = new Map<string, PostRecord>();
  for (const post of [...recentPosts, ...dayPosts]) {
    previewPosts.set(post.id, post);
  }

  return {
    briefDate,
    briefDateLabel: formatBriefDate(briefDate),
    brief,
    briefHtml: brief ? renderSafeMarkdown(brief.daily_summary_md) : "",
    briefReadMinutes: brief ? estimateReadMinutes(brief.daily_summary_md) : 0,
    tweetPreviews: buildTweetPreviews([...previewPosts.values()]),
    focusPosts,
    postCount: recentPosts.length,
    timeZone: settings.timezone,
  };
};
