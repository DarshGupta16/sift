import { type Handle, json } from "@sveltejs/kit";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * @arch-archetype policy
 * @arch-rule Accept only HTTP(S) origins and normalize equivalent URL spellings before comparison.
 * @arch-summary Converts a candidate origin to its canonical origin or rejects it as invalid.
 * @arch-assumes Browser Origin headers and configured allowlist entries are absolute URLs.
 */
function normalizeOrigin(value: string): string {
  // @arch-flow-step Parses and canonicalizes the URL while excluding non-web schemes.
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.origin : "";
  } catch {
    return "";
  }
}

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((s) => s.trim())
  .map(normalizeOrigin)
  .filter(Boolean);

/**
 * @arch-archetype security-guard
 * @arch-rule Allow mutations whose origin matches the allowlist, the forwarded proxy origin, or the request Host when no proxy protocol is set.
 * @arch-summary Validates a normalized HTTP(S) Origin header against configured allowlist entries, reverse-proxy forwarding headers, or the direct request Host.
 * @arch-assumes SvelteKit adapter-node defaults event.url.protocol to https: in production when ORIGIN/PROTOCOL_HEADER are unset, so direct HTTP access must compare by Host.
 */
function isSameOriginRequest(
  event: Parameters<Handle>[0]["event"],
  requestOrigin: string,
): boolean {
  // @arch-flow-step Reads the first forwarded values because proxies may append multiple hops.
  const forwardedHost = event.request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProtocol = event.request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const host = forwardedHost || event.request.headers.get("host") || event.url.host;

  // @arch-flow-step Requires an exact scheme+host match when a reverse proxy supplies x-forwarded-proto.
  if (forwardedProtocol) {
    return requestOrigin === normalizeOrigin(`${forwardedProtocol}://${host}`);
  }

  // @arch-flow-step Compares host directly when no proxy protocol header is sent, avoiding adapter-node's https: default on localhost HTTP.
  try {
    return new URL(requestOrigin).host === host;
  } catch {
    return false;
  }
}

/**
 * @arch-archetype security-guard
 * @arch-rule Reject cross-origin browser mutations to API routes while allowing configured origins and same-origin requests.
 * @arch-summary Protects mutating API requests from cross-site request forgery using the allowlist, proxy headers, or direct Host matching.
 * @arch-assumes Reverse proxies overwrite forwarded host and protocol headers before requests reach the app.
 */
export const handle: Handle = async ({ event, resolve }) => {
  // @arch-flow-step Limits origin validation to state-changing API requests.
  if (MUTATING_METHODS.has(event.request.method) && event.url.pathname.startsWith("/api/")) {
    const originHeader = event.request.headers.get("origin");
    if (originHeader) {
      // @arch-flow-step Normalizes the Origin header before allowlist or same-origin comparison.
      const requestOrigin = normalizeOrigin(originHeader);

      // @arch-flow-step Denies invalid or unrecognized origins before the API handler can mutate state.
      if (
        !requestOrigin ||
        (!ALLOWED_ORIGINS.includes(requestOrigin) && !isSameOriginRequest(event, requestOrigin))
      ) {
        return json({ error: "Cross-origin request denied." }, { status: 403 });
      }
    }
  }

  // @arch-flow-step Continues valid requests through the normal SvelteKit handler.
  return resolve(event);
};
