// No imports, so it can be used anywhere.

/** A short, readable "Chrome on macOS" from a browser's user-agent text, for the login activity list. */
export function describeDevice(userAgent: string): string {
  if (!userAgent) return "Unknown device";
  const browser =
    /Edg(?:e|A|iOS)?\//.test(userAgent) ? "Edge" :
    /OPR\/|Opera/.test(userAgent) ? "Opera" :
    /SamsungBrowser\//.test(userAgent) ? "Samsung Internet" :
    /Firefox\/|FxiOS\//.test(userAgent) ? "Firefox" :
    /Chrome\/|CriOS\//.test(userAgent) ? "Chrome" :
    /Safari\//.test(userAgent) && /Version\//.test(userAgent) ? "Safari" :
    /curl\//i.test(userAgent) ? "curl" :
    /bot|crawler|spider/i.test(userAgent) ? "A bot" :
    null;
  const system =
    /Windows/.test(userAgent) ? "Windows" :
    /Android/.test(userAgent) ? "Android" :
    /iPhone|iPad|iPod/.test(userAgent) ? "iOS" :
    /Mac OS X|Macintosh/.test(userAgent) ? "macOS" :
    /CrOS/.test(userAgent) ? "ChromeOS" :
    /Linux|X11/.test(userAgent) ? "Linux" :
    null;
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? "Unknown device";
}
