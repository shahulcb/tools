import type { Pouch } from "./layout";

/** The only two lamination pouches stocked at the counter. */
export const POUCHES: Pouch[] = [
  { id: "65x95", label: "65x95 mm", size: { long: 95, short: 65 } },
  { id: "70x100", label: "70x100 mm", size: { long: 100, short: 70 } },
];
