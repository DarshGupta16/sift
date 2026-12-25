import type PocketBase from "pocketbase";
import { COLLECTIONS } from "../constants";
import type { TargetEndpoint } from "../constants";
import type { ParserMappingRecord } from "../types";
import { escapeFilterValue, isNotFoundError, isUniqueConstraintError } from "./helpers";

export async function getActiveParserMapping(pb: PocketBase, endpoint: TargetEndpoint): Promise<ParserMappingRecord | null> {
    try {
      return await pb
        .collection(COLLECTIONS.parserMappings)
        .getFirstListItem<ParserMappingRecord>(
          `target_endpoint = "${escapeFilterValue(endpoint)}" && is_active = true`,
          { sort: "-version" },
        );
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

export async function listParserMappings(pb: PocketBase, endpoint?: TargetEndpoint): Promise<ParserMappingRecord[]> {
    return pb.collection(COLLECTIONS.parserMappings).getFullList<ParserMappingRecord>({
      filter: endpoint ? `target_endpoint = "${escapeFilterValue(endpoint)}"` : undefined,
      sort: "-version",
    });
  }

