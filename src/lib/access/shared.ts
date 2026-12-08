/** Safe to import in the browser: names and shapes only, no crypto. */
export const SESSION_COOKIE = "tools_session";
/** Readable by the page, so the shell can show the main site's name without a server round trip. */
export const BRAND_COOKIE = "tools_brand";

/** What the page may know about the session: no ids, no URLs, nothing worth stealing. */
export type BrandCookie = { n?: string; u?: string; l?: 1; v: number };
