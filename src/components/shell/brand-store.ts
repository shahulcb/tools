"use client";

import { useSyncExternalStore } from "react";
import { brand as fallback } from "@/config/brand";
import { BRAND_COOKIE, type BrandCookie } from "@/lib/access/shared";

export type ClientBrand = {
  name: string;
  userName?: string;
  /** Path of the logo served from this site, when the main website sent one. */
  logoSrc?: string;
  /** True when the user arrived from the main website, so "Back to …" has somewhere to go. */
  fromMainSite: boolean;
};

const FALLBACK: ClientBrand = { name: fallback.name, fromMainSite: false };
let cached: { raw: string | undefined; brand: ClientBrand } | undefined;

function read(): ClientBrand {
  const raw = document.cookie
    .split("; ")
    .find((part) => part.startsWith(`${BRAND_COOKIE}=`))
    ?.slice(BRAND_COOKIE.length + 1);
  if (cached && cached.raw === raw) return cached.brand;

  let brand = FALLBACK;
  if (raw) {
    try {
      const value = JSON.parse(decodeURIComponent(raw)) as BrandCookie;
      brand = {
        name: typeof value.n === "string" && value.n ? value.n : fallback.name,
        userName: typeof value.u === "string" && value.u ? value.u : undefined,
        logoSrc: value.l ? `/brand/logo?v=${Number(value.v) || 0}` : undefined,
        fromMainSite: true,
      };
    } catch {
      // A damaged cookie just means the default name.
    }
  }
  cached = { raw, brand };
  return brand;
}

const subscribe = () => () => {};

/** `null` during server rendering: the brand is only known in the browser, from the session cookie. */
export function useBrand(): ClientBrand | null {
  return useSyncExternalStore(subscribe, read, () => null);
}
