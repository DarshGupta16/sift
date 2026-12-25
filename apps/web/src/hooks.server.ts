import { json, type Handle } from "@sveltejs/kit";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

export const handle: Handle = async ({ event, resolve }) => {
  if (MUTATING_METHODS.has(event.request.method) && event.url.pathname.startsWith("/api/")) {
    const originHeader = event.request.headers.get("origin");
    if (originHeader) {
      let originMatches = ALLOWED_ORIGINS.includes(originHeader);
      if (!originMatches) {
        try {
          originMatches = new URL(originHeader).origin === event.url.origin;
        } catch {
          originMatches = false;
        }
      }
      if (!originMatches) {
        return json({ error: "Cross-origin request denied." }, { status: 403 });
      }
    }
  }
  return resolve(event);
};
