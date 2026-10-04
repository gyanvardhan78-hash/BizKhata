export const PAYMENT_MODES = ["cash", "upi", "card", "credit"] as const;
export const UNITS = ["pcs", "kg", "litre", "box", "dozen", "pack", "gram", "meter"] as const;
export const BUSINESS_TYPES = [
  "retail",
  "wholesale",
  "medical",
  "restaurant",
  "service",
  "manufacturing",
  "other",
] as const;
export const DEFAULT_CATEGORIES = [
  "rent",
  "salary",
  "electricity",
  "purchase_of_goods",
  "transport",
  "marketing",
  "repairs",
  "other",
] as const;

export const DATE_FILTERS = ["today", "week", "month", "custom"] as const;
export type DateFilter = (typeof DATE_FILTERS)[number];
