import { getTodayDateString } from "$lib/format";
import { renderSafeMarkdown } from "$lib/markdown";
import { getRepo } from "$lib/server/repo";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async () => {
  const repo = await getRepo();
  const settings = await repo.getSettings();
  const briefDate = getTodayDateString(settings.timezone);

  const [brief, recentPosts] = await Promise.all([
    repo.getBriefByDate(briefDate),
    repo.listPosts({ limit: 80 }),
  ]);

  const postMap = new Map(recentPosts.map((p) => [p.id, p]));
  const focusPosts = (brief?.main_focus ?? [])
    .slice(0, 4)
    .map((item) => {
      const post = postMap.get(item.post_id);
      return post ? { ...item, post } : null;
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  return {
    briefDate,
    brief,
    briefHtml: brief ? renderSafeMarkdown(brief.daily_summary_md) : "",
    focusPosts,
    postCount: recentPosts.length,
    timeZone: settings.timezone,
  };
};
