import type { TargetEndpoint } from "./constants";
import type { ParserMappingJson } from "./types";

const BASE_TWEET_FIELDS: Omit<ParserMappingJson, "entries_path" | "tweet_path"> = {
  id_path: "rest_id",
  text_path: "legacy.full_text",
  note_text_path: "note_tweet.note_tweet_results.result.text",
  author_handle_path: "core.user_results.result.legacy.screen_name",
  author_name_path: "core.user_results.result.legacy.name",
  posted_at_path: "legacy.created_at",
  is_promoted_path: "promotedMetadata",
  quoted_text_path: "quoted_status_result.result.legacy.full_text",
  quoted_note_text_path: "quoted_status_result.result.note_tweet.note_tweet_results.result.text",
  self_thread_path: "legacy.self_thread.id_str",
  external_urls_path: "legacy.entities.urls.*.expanded_url",
  conversation_id_path: "legacy.conversation_id_str",
  in_reply_to_status_id_path: "legacy.in_reply_to_status_id_str",
};

export const DEFAULT_PARSER_MAPPINGS: Record<TargetEndpoint, ParserMappingJson> = {
  HomeTimeline: {
    entries_path: "data.home.home_timeline_urt.instructions.*.entries.*",
    tweet_path: "content.itemContent.tweet_results.result",
    ...BASE_TWEET_FIELDS,
  },
  TweetDetail: {
    entries_path: "data.threaded_conversation_with_injections_v2.instructions.*.entries.*",
    tweet_path: "content.itemContent.tweet_results.result",
    ...BASE_TWEET_FIELDS,
  },
  Likes: {
    entries_path: "data.user.result.timeline_v2.timeline.instructions.*.entries.*",
    tweet_path: "content.itemContent.tweet_results.result",
    ...BASE_TWEET_FIELDS,
  },
  Bookmarks: {
    entries_path: "data.bookmark_timeline_v2.timeline.instructions.*.entries.*",
    tweet_path: "content.itemContent.tweet_results.result",
    ...BASE_TWEET_FIELDS,
  },
  UserTweets: {
    entries_path: "data.user.result.timeline_v2.timeline.instructions.*.entries.*",
    tweet_path: "content.itemContent.tweet_results.result",
    ...BASE_TWEET_FIELDS,
  },
};
