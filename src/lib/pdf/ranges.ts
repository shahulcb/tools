/** Parses page lists like "1-3, 5, 8-" into 0-based page groups. Throws RangeError with a readable message. */
export function parseRanges(text: string, pageCount: number): number[][] {
  const parts = text.split(",").map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) throw new RangeError("Enter the pages, for example 1-3, 5.");
  return parts.map((part) => {
    const match = /^(\d*)\s*(?:(-)\s*(\d*))?$/.exec(part);
    if (!match || (match[1] === "" && match[3] === "")) throw new RangeError(`"${part}" isn't a page or range.`);
    const start = match[1] === "" ? 1 : Number(match[1]);
    const end = match[2] ? (match[3] === "" ? pageCount : Number(match[3])) : start;
    if (start < 1 || end < 1) throw new RangeError("Page numbers start at 1.");
    if (start > pageCount || end > pageCount) {
      throw new RangeError(`This PDF has ${pageCount} ${pageCount === 1 ? "page" : "pages"}, so "${part}" is out of range.`);
    }
    if (end < start) throw new RangeError(`"${part}" runs backwards. Use ${end}-${start}.`);
    return Array.from({ length: end - start + 1 }, (_, i) => start - 1 + i);
  });
}

/** The reverse of parseRanges for a single sorted list, so "1, 2, 3, 5" becomes "1-3, 5". */
export function formatRanges(pages: number[]): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    parts.push(i === j ? `${sorted[i] + 1}` : `${sorted[i] + 1}-${sorted[j] + 1}`);
    i = j;
  }
  return parts.join(", ");
}
