"""Version 3E backend checks: GST (Pro plan). In-memory database."""
import os, sys, asyncio, io, base64, random
from datetime import datetime, timezone, timedelta
os.environ.update(MONGO_URL="mongodb://x", DB_NAME="t", OWNER_EMAIL="owner@x.com")
import mongomock_motor, motor.motor_asyncio as m
m.AsyncIOMotorClient = mongomock_motor.AsyncMongoMockClient
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import server
from gst import compute_gst, amount_in_words, gstin_check_char, valid_gstin, gstin_state
from fastapi.testclient import TestClient

c = TestClient(server.app); loop = asyncio.new_event_loop(); fails = []
now = datetime.now(timezone.utc); TODAY = now.date().isoformat(); MONTH = TODAY[:7]
def check(n, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + n + (f"  [{extra}]" if (extra and not cond) else ""))
    if not cond: fails.append(n)
db = lambda coro: loop.run_until_complete(coro)
mk = lambda body: body + gstin_check_char(body)
GST_MH = "27AAPFU0939F1ZV"; GST_KA = mk("29AABCT1332L1Z"); GST_KA2 = mk("29AAACR5055K1Z")
assert valid_gstin(GST_MH) and valid_gstin(GST_KA)
async def seed():
    for uid, tok, plan in (("u1", "tok", "pro"), ("u2", "tok2", "standard"), ("u3", "tok3", "pro")):
        await server.db.users.insert_one({"user_id": uid, "email": uid + "@x.com", "role": "customer"})
        await server.db.user_sessions.insert_one({"session_token": tok, "user_id": uid, "expires_at": now + timedelta(days=7)})
        await server.db.businesses.insert_one({"user_id": uid, "name": "Shop " + uid, "type": "retail", "plan": plan, "language": "en", "trial_end": now + timedelta(days=14), "settings": {}})
db(seed())
H = {"Authorization": "Bearer tok"}; H2 = {"Authorization": "Bearer tok2"}; H3 = {"Authorization": "Bearer tok3"}
G = lambda p, h=H: c.get("/api" + p, headers=h); P = lambda p, b, h=H: c.post("/api" + p, headers=h, json=b); PUT = lambda p, b, h=H: c.put("/api" + p, headers=h, json=b)
base = {"unit": "pcs", "purchase_price": 50, "selling_price": 118, "quantity": 100, "low_stock_level": 1}

# ================= pure maths (random bills must always add up to the paisa) =================
random.seed(7); bad = 0
for _ in range(600):
    n = random.randint(1, 6)
    lines = [{"quantity": random.choice([1, 2, 3, 0.5, 2.5, 7]), "price": round(random.uniform(1, 999), 2), "gst_rate": random.choice([0, 0.25, 3, 5, 12, 18, 28])} for _ in range(n)]
    from decimal import Decimal as _D, ROUND_HALF_UP as _HU
    subtotal = float(sum((( _D(str(l["quantity"])) * _D(str(l["price"])) ).quantize(_D("0.01"), rounding=_HU) for l in lines), _D(0)))
    disc = round(random.uniform(0, subtotal * 0.5), 2)
    for incl in (True, False):
        for inter in (True, False):
            r = compute_gst(lines, disc, incl, "regular", inter); t = r["totals"]
            parts = round(sum(l["total"] for l in r["lines"]), 2)
            ok = abs(parts - t["total"]) < 0.005 and abs(t["taxable"] + t["cgst"] + t["sgst"] + t["igst"] - t["total"]) < 0.005
            ok &= abs(round(sum(l["discount"] for l in r["lines"]), 2) - disc) < 0.005
            ok &= (t["igst"] == 0) if not inter else (t["cgst"] == 0 and t["sgst"] == 0)
            ok &= (abs(t["total"] - (subtotal - disc)) < 0.005) if incl else (t["total"] >= subtotal - disc - 0.005)
            ok &= abs(t["cgst"] - t["sgst"]) <= 0.01 * n + 0.001
            if not ok: bad += 1
check("600 random bills x 4 modes: parts add up exactly, discount fully used, tax split right", bad == 0, bad)
check("composition scheme charges no tax", compute_gst([{"quantity": 2, "price": 100, "gst_rate": 18}], 0, True, "regular" if False else "composition", False)["total_tax"] == 0)
check("amount in words (Indian grouping)", amount_in_words(118) == "Rupees One Hundred Eighteen Only" and amount_in_words(100000) == "Rupees One Lakh Only" and amount_in_words(12345678.09).startswith("Rupees One Crore Twenty Three Lakh") and amount_in_words(0.5) == "Rupees Zero and Fifty Paise Only")
check("GSTIN: sample valid, wrong check letter / state / length invalid", valid_gstin(GST_MH) and not valid_gstin(GST_MH[:-1] + "X") and not valid_gstin("99" + GST_MH[2:]) and not valid_gstin("27AAPFU0939F1Z") and gstin_state(GST_MH) == "27")

# ================= settings =================
check("standard plan cannot switch GST on", PUT("/profile/gst", {"enabled": True, "gstin": GST_MH}, H2).status_code == 403)
check("enabling with a bad GSTIN is refused", PUT("/profile/gst", {"enabled": True, "gstin": "27AAPFU0939F1ZX"}, H).json()["detail"] == "gstin_invalid")
check("enabling without a GSTIN is refused", PUT("/profile/gst", {"enabled": True}, H).status_code == 400)
check("valid GSTIN accepted (lower-case is fixed)", PUT("/profile/gst", {"enabled": True, "gstin": GST_MH.lower(), "scheme": "regular", "prices_include_gst": True}).json()["gstin"] == GST_MH)
check("profile shows the GST settings", G("/profile").json()["business"]["gst"]["enabled"] is True)

# ================= products & customers =================
check("bad GST rate rejected", P("/products", {**base, "name": "x", "gst_rate": 7}).status_code == 422)
check("bad HSN rejected", P("/products", {**base, "name": "x", "hsn": "12"}).status_code == 422 and P("/products", {**base, "name": "x", "hsn": "ab12"}).status_code == 422)
biscuit = P("/products", {**base, "name": "Biscuit", "gst_rate": 18, "hsn": "1905"}).json(); check("product keeps rate + HSN", biscuit["gst_rate"] == 18 and biscuit["hsn"] == "1905")
rice = P("/products", {**base, "name": "Rice", "selling_price": 105, "gst_rate": 5, "hsn": "1006"}).json()
plain = P("/products", {**base, "name": "Plain"}).json(); check("rate defaults to 0, blank HSN ok", plain["gst_rate"] == 0 and plain["hsn"] is None)
check("bad customer GSTIN rejected", P("/customers", {"name": "X", "gstin": "123"}).status_code == 422)
b2b = P("/customers", {"name": "Bangalore Traders", "gstin": GST_KA.lower()}).json(); check("valid customer GSTIN saved in capitals", b2b["gstin"] == GST_KA)
local = P("/customers", {"name": "Local Trader", "gstin": mk("27AABCT1332L1Z")}).json()

# ================= bills =================
def bill(items, h=H, **kw): return P("/bills", {"date": TODAY, "items": items, "payment_mode": kw.pop("payment_mode", "cash"), **kw}, h)
r = bill([{"product_id": biscuit["id"], "name": "Biscuit", "quantity": 1, "price": 118}]); b1 = r.json()
check("tax invoice: 118 incl. 18% -> taxable 100, CGST 9, SGST 9", r.status_code == 200 and b1["invoice_type"] == "tax_invoice" and b1["gst"]["taxable"] == 100 and b1["gst"]["cgst"] == 9 and b1["gst"]["sgst"] == 9 and b1["gst"]["igst"] == 0 and b1["total"] == 118, r.text)
check("bill has amount in words + our GSTIN", b1["total_words"] == "Rupees One Hundred Eighteen Only" and b1["business_gstin"] == GST_MH)
check("the sale row (dashboard) carries the same total", any(x["amount"] == 118 and x["bill_no"] == b1["bill_no"] for x in G("/sales?filter=today").json()["items"]))
r = bill([{"product_id": biscuit["id"], "name": "Biscuit", "quantity": 1, "price": 118, "gst_rate": 28}]); check("a stocked product uses ITS rate, not what the app sends", r.json()["items"][0]["gst_rate"] == 18)
two = [{"product_id": biscuit["id"], "name": "Biscuit", "quantity": 3, "price": 118}, {"product_id": rice["id"], "name": "Rice", "quantity": 2, "price": 105}]
pv = P("/gst/preview", {"items": [{"product_id": i["product_id"], "quantity": i["quantity"], "price": i["price"]} for i in two], "discount": 37.5}).json()
r = bill(two, discount=37.5); b2 = r.json()
check("discount reduces the total; lines add up", b2["total"] == round(3 * 118 + 2 * 105 - 37.5, 2) and abs(sum(i["line_total"] for i in b2["items"]) - b2["total"]) < 0.005, b2["total"])
check("PREVIEW matches the saved bill exactly", pv["totals"]["total"] == b2["total"] and pv["totals"]["taxable"] == b2["gst"]["taxable"] and pv["totals"]["cgst"] == b2["gst"]["cgst"] and pv["total_tax"] == b2["gst"]["total_tax"], (pv["totals"], b2["gst"]))
check("custom item takes the rate and HSN typed in", bill([{"name": "Repair work", "quantity": 1, "price": 112, "gst_rate": 12, "hsn": "9987"}]).json()["items"][0]["hsn"] == "9987")
r = bill([{"product_id": biscuit["id"], "name": "Biscuit", "quantity": 1, "price": 118}], customer_id=b2b["id"]); bi = r.json()
check("customer in ANOTHER state -> IGST only, place of supply 29", bi["gst"]["inter_state"] and bi["gst"]["igst"] == 18 and bi["gst"]["cgst"] == 0 and bi["gst"]["place_of_supply"] == "29" and bi["customer_gstin"] == GST_KA, bi["gst"])
r = bill([{"product_id": biscuit["id"], "name": "Biscuit", "quantity": 1, "price": 118}], customer_id=local["id"]); bl = r.json()
check("customer in the SAME state -> CGST + SGST", not bl["gst"]["inter_state"] and bl["gst"]["cgst"] == 9 and bl["customer_gstin"] is not None)
check("bill detail shows our GSTIN, state name and place of supply", (lambda d: d["business"]["gstin"] == GST_MH and d["business"]["state"] == "Maharashtra" and d["place_of_supply_name"] == "Karnataka")(G(f"/bills/{bi['id']}").json()))
check("discount larger than the bill refused", bill(two, discount=99999).status_code == 400)
# exclusive prices
PUT("/profile/gst", {"enabled": True, "gstin": GST_MH, "prices_include_gst": False})
b3 = bill([{"product_id": biscuit["id"], "name": "Biscuit", "quantity": 1, "price": 100}]).json()
check("prices WITHOUT tax: 100 + 18% = 118 total", b3["total"] == 118 and b3["subtotal"] == 100 and b3["gst"]["taxable"] == 100 and not b3["gst"]["inclusive"], b3)
# composition
PUT("/profile/gst", {"enabled": True, "gstin": GST_MH, "scheme": "composition", "prices_include_gst": True})
b4 = bill([{"product_id": biscuit["id"], "name": "Biscuit", "quantity": 1, "price": 118}]).json()
check("composition shop: bill of supply, NO tax, total unchanged", b4["invoice_type"] == "bill_of_supply" and b4["total"] == 118 and b4["gst"]["total_tax"] == 0)
PUT("/profile/gst", {"enabled": True, "gstin": GST_MH, "scheme": "regular", "prices_include_gst": True})

# ================= report =================
P("/sales", {"date": TODAY, "amount": 500, "payment_mode": "cash"}); P("/sales", {"date": TODAY, "amount": 250, "payment_mode": "upi"})
rep = G(f"/gst/report?month={MONTH}").json()
all_bills = db(server.db.bills.find({"user_id": "u1", "deleted_at": None, "gst": {"$exists": True}}).to_list(100))
exp_taxable = round(sum(b["gst"]["taxable"] for b in all_bills), 2); exp_total = round(sum(b["total"] for b in all_bills), 2)
check("report totals equal the sum of the bills", rep["invoices"] == len(all_bills) and rep["totals"]["taxable"] == exp_taxable and rep["totals"]["total"] == exp_total, (rep["totals"], exp_taxable, exp_total))
check("taxable + tax = invoice value", abs(rep["totals"]["taxable"] + rep["total_tax"] - rep["totals"]["total"]) < 0.02, rep["totals"])
check("by-rate rows add up to the totals", abs(sum(x["taxable"] for x in rep["by_rate"]) - rep["totals"]["taxable"]) < 0.005 and {x["rate"] for x in rep["by_rate"]} >= {5, 12, 18})
check("B2B list holds only bills with a customer GSTIN (and the right IGST/CGST)", len(rep["b2b"]) == 2 and {x["gstin"] for x in rep["b2b"]} == {GST_KA, local["gstin"]})
check("B2C summary counts the rest", rep["b2c"]["count"] == rep["invoices"] - 2)
h = {(x["hsn"], x["rate"]): x for x in rep["hsn"]}
check("HSN summary groups by code and rate", h[("1905", 18)]["quantity"] >= 7 and ("1006", 5) in h and ("9987", 12) in h and ("-", 0) in h or ("9987", 12) in h)
check("quick sales (no tax split) are counted but kept out", rep["quick_sales_excluded"] == {"count": 2, "amount": 750})
check("another month is empty", G("/gst/report?month=2020-01").json()["invoices"] == 0)
check("bad month rejected", G("/gst/report?month=2026-13").status_code == 400)
n_before = rep["invoices"]; db_bill = bi["id"]
check("a tax invoice cannot be deleted; cancelling it removes it from the figures", c.delete(f"/api/bills/{db_bill}", headers=H).json()["detail"] == "gst_bill_use_cancel" and c.post(f"/api/bills/{db_bill}/cancel", headers=H, json={"reason": "wrong item"}).status_code == 200 and G(f"/gst/report?month={MONTH}").json()["invoices"] == n_before - 1)
import openpyxl
ex = G(f"/gst/report/export?month={MONTH}").json(); wb = openpyxl.load_workbook(io.BytesIO(base64.b64decode(ex["content_base64"])))
sm = {r_[0].value: r_[1].value for r_ in wb["Summary"].iter_rows()}
rep = G(f"/gst/report?month={MONTH}").json()
check("Excel opens, 4 sheets, numbers match the report", wb.sheetnames == ["Summary", "By rate", "B2B invoices", "HSN summary"] and sm["Taxable value"] == rep["totals"]["taxable"] and sm["GSTIN"] == GST_MH and ex["filename"].endswith(f"GST-{MONTH}.xlsx"), (wb.sheetnames, sm))

# ================= switched off / locks / isolation =================
PUT("/profile/gst", {"enabled": False})
b5 = bill([{"product_id": biscuit["id"], "name": "Biscuit", "quantity": 1, "price": 118}]).json()
check("GST switched off: plain bill exactly as before (no tax block)", "gst" not in b5 and b5["invoice_type"] == "simple" and b5["total"] == 118)
for label, call in {"report": lambda: G(f"/gst/report?month={MONTH}", H2), "export": lambda: G(f"/gst/report/export?month={MONTH}", H2),
                    "preview": lambda: P("/gst/preview", {"items": [{"quantity": 1, "price": 10}]}, H2)}.items():
    check(f"standard plan locked out of GST {label}", call().status_code == 403)
check("other Pro shop sees nothing of mine", G(f"/gst/report?month={MONTH}", H3).json()["invoices"] == 0)
db(server.db.businesses.update_one({"user_id": "u1"}, {"$set": {"plan": "standard", "gst.enabled": True}}))
b6 = bill([{"product_id": biscuit["id"], "name": "Biscuit", "quantity": 1, "price": 118}]).json()
check("if a shop drops to Standard, bills stop charging GST (no tax block)", "gst" not in b6)
print(f"\n{len(fails)} failed: {fails}" if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
