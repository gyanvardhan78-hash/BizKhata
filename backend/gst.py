"""GST helpers: GSTIN check, tax split, amount in words. Pure Python (no database), so it is easy to test."""
import re
from decimal import Decimal, ROUND_HALF_UP
from typing import List, Optional

D = Decimal
GST_RATES = [0, 0.25, 3, 5, 12, 18, 28]

GST_STATES = {
    "01": "Jammu & Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand",
    "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim",
    "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura",
    "17": "Meghalaya", "18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh",
    "23": "Madhya Pradesh", "24": "Gujarat", "26": "Dadra & Nagar Haveli and Daman & Diu", "27": "Maharashtra",
    "29": "Karnataka", "30": "Goa", "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry",
    "35": "Andaman & Nicobar Islands", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh",
}

_GSTIN_RE = re.compile(r"^[0-3][0-9][A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")
_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"


def gstin_check_char(first14: str) -> str:
    total = 0
    for i, ch in enumerate(first14):
        v = _CHARS.index(ch) * (1 if i % 2 == 0 else 2)
        total += v // 36 + v % 36
    return _CHARS[(36 - total % 36) % 36]


def valid_gstin(g: Optional[str]) -> bool:
    g = (g or "").strip().upper()
    return bool(_GSTIN_RE.match(g)) and g[:2] in GST_STATES and gstin_check_char(g[:14]) == g[14]


def gstin_state(g: Optional[str]) -> Optional[str]:
    g = (g or "").strip().upper()
    return g[:2] if len(g) >= 2 and g[:2] in GST_STATES else None


def q2(x: Decimal) -> Decimal:
    return x.quantize(D("0.01"), rounding=ROUND_HALF_UP)


def compute_gst(lines: List[dict], discount: float, inclusive: bool, scheme: str, inter_state: bool) -> dict:
    """lines: [{quantity, price, gst_rate}]. Returns per-line tax and the totals.

    * The discount is spread over the lines in proportion to their value, BEFORE tax.
    * inclusive=True: prices already contain GST (usual for shop prices), so tax is carved out of the price.
    * scheme 'composition' charges no GST (a "bill of supply").
    * Inside one state tax is CGST + SGST (half each); between states it is IGST.
    * All money uses exact decimals and rounds half-up to paise, so the parts always add up to the total.
    """
    gross = [q2(D(str(l["quantity"])) * D(str(l["price"]))) for l in lines]
    subtotal = sum(gross, D(0))
    disc = D(str(discount))
    alloc, remaining = [], disc
    for i, g in enumerate(gross):
        if i == len(gross) - 1:
            a = remaining
        else:
            a = q2(disc * g / subtotal) if subtotal > 0 else D(0)
            remaining -= a
        alloc.append(a)
    out, tot = [], {"taxable": D(0), "cgst": D(0), "sgst": D(0), "igst": D(0), "total": D(0)}
    for line, g, a in zip(lines, gross, alloc):
        net = g - a
        rate = D(str(line.get("gst_rate") or 0)) if scheme == "regular" else D(0)
        if inclusive:
            taxable = q2(net / (1 + rate / 100))
            tax = net - taxable
        else:
            taxable = net
            tax = q2(taxable * rate / 100)
        if inter_state:
            cgst, sgst, igst = D(0), D(0), tax
        else:
            cgst = q2(tax / 2)
            sgst, igst = tax - cgst, D(0)
        row = {"gross": g, "discount": a, "taxable": taxable, "gst_rate": float(rate), "cgst": cgst, "sgst": sgst, "igst": igst,
               "total": taxable + cgst + sgst + igst}
        out.append({k: (float(v) if isinstance(v, Decimal) else v) for k, v in row.items()})
        for k in ("taxable", "cgst", "sgst", "igst"):
            tot[k] += row[k]
        tot["total"] += row["total"]
    return {"lines": out, "subtotal": float(subtotal), "discount": float(disc),
            "totals": {k: float(v) for k, v in tot.items()}, "total_tax": float(tot["cgst"] + tot["sgst"] + tot["igst"])}


_ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen",
         "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"]
_TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]


def _below_1000(n: int) -> str:
    parts = []
    if n >= 100:
        parts.append(_ONES[n // 100] + " Hundred")
        n %= 100
    if n >= 20:
        parts.append(_TENS[n // 10] + ((" " + _ONES[n % 10]) if n % 10 else ""))
    elif n > 0:
        parts.append(_ONES[n])
    return " ".join(parts)


def amount_in_words(amount: float) -> str:
    """1234.5 -> 'Rupees One Thousand Two Hundred Thirty Four and Fifty Paise Only' (Indian lakh/crore grouping)."""
    paise_total = int((D(str(amount)) * 100).quantize(D("1"), rounding=ROUND_HALF_UP))
    rupees, paise = divmod(paise_total, 100)
    if rupees == 0 and paise == 0:
        return "Rupees Zero Only"
    parts = []
    crore, rupees = divmod(rupees, 10_000_000)
    lakh, rupees = divmod(rupees, 100_000)
    thousand, rest = divmod(rupees, 1000)
    for n, name in ((crore, "Crore"), (lakh, "Lakh"), (thousand, "Thousand")):
        if n:
            parts.append(_below_1000(n) + " " + name)
    if rest:
        parts.append(_below_1000(rest))
    words = "Rupees " + " ".join(parts) if parts else "Rupees Zero"
    if paise:
        words += f" and {_below_1000(paise)} Paise"
    return words + " Only"
