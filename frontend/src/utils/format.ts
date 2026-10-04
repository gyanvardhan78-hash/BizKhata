// Indian number + date formatting helpers.

function groupIndian(intStr: string): string {
  if (intStr.length <= 3) return intStr;
  const last3 = intStr.slice(-3);
  const rest = intStr.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${rest},${last3}`;
}

export function formatRupee(amount: number, withDecimals = false): string {
  const neg = amount < 0;
  const abs = Math.abs(amount);
  const fixed = withDecimals ? abs.toFixed(2) : String(Math.round(abs));
  const [intPart, decPart] = fixed.split(".");
  const grouped = groupIndian(intPart);
  const body = decPart ? `${grouped}.${decPart}` : grouped;
  return `${neg ? "-" : ""}₹${body}`;
}

// amount may have paise; show decimals only when non-zero.
export function formatMoney(amount: number): string {
  const rounded = Math.round(amount * 100) / 100;
  const hasPaise = Math.abs(rounded % 1) > 0.0001;
  return formatRupee(rounded, hasPaise);
}

// "YYYY-MM-DD" -> "DD/MM/YYYY"
export function formatDate(iso?: string | null): string {
  if (!iso) return "";
  const datePart = iso.length > 10 ? iso.slice(0, 10) : iso;
  const parts = datePart.split("-");
  if (parts.length !== 3) return iso;
  const [y, m, d] = parts;
  return `${d}/${m}/${y}`;
}

// local today's date as YYYY-MM-DD
export function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function isoFromDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
