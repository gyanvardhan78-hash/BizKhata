"""Stage 4 backend checks: plan locks + Razorpay flow with a FAKE Razorpay. Run: python backend/tests/test_stage4_local.py"""
import os, sys, asyncio, hmac, hashlib, json
from datetime import datetime, timezone, timedelta
os.environ.update(MONGO_URL="mongodb://x", DB_NAME="t", OWNER_EMAIL="owner@x.com")
for k in ("RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"): os.environ.pop(k, None)
import mongomock_motor, motor.motor_asyncio as m
m.AsyncIOMotorClient = mongomock_motor.AsyncMongoMockClient
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import server
from fastapi.testclient import TestClient

now = datetime.now(timezone.utc); TODAY = now.date().isoformat()
loop = asyncio.new_event_loop()
async def seed():
    for uid, tok, email in (("u1", "tok", "c@x.com"), ("u2", "tok2", "d@x.com"), ("own", "tokown", "owner@x.com")):
        await server.db.users.insert_one({"user_id": uid, "email": email, "role": "owner" if uid == "own" else "customer", "name": uid})
        await server.db.user_sessions.insert_one({"session_token": tok, "user_id": uid, "expires_at": now + timedelta(days=7)})
        if uid != "own":
            await server.db.businesses.insert_one({"user_id": uid, "name": "Shop " + uid, "type": "retail", "plan": "trial", "language": "en", "trial_end": now + timedelta(days=14), "settings": {}})
loop.run_until_complete(seed())
c = TestClient(server.app); H = {"Authorization": "Bearer tok"}; H2 = {"Authorization": "Bearer tok2"}; HO = {"Authorization": "Bearer tokown"}
fails = []
def check(n, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + n + (f"  [{extra}]" if (extra and not cond) else ""))
    if not cond: fails.append(n)
def setplan(uid, plan, end=None):
    async def go():
        u = {"$set": {"plan": plan}}
        if end: u["$set"]["plan_end"] = end
        else: u["$unset"] = {"plan_end": ""}
        await server.db.businesses.update_one({"user_id": uid}, u)
    loop.run_until_complete(go())
G = lambda p, h=H: c.get("/api" + p, headers=h)
P = lambda p, b=None, h=H: c.post("/api" + p, headers=h, json=b if b is not None else {})
base = {"unit": "pcs", "purchase_price": 10, "selling_price": 15, "quantity": 5, "low_stock_level": 1}

# ---------- trial gets Standard features ----------
prof = G("/profile").json()
check("trial profile has bills + monthly reports", "bills" in prof["features"]["features"] and "monthly_reports" in prof["features"]["features"])
check("profile shows prices and months", prof["plan_prices"] == {"basic": 99, "standard": 199, "pro": 399} and prof["purchasable_plans"] == ["basic", "standard", "pro"] and prof["month_options"] == [1, 3, 12])
cust = P("/customers", {"name": "Ram"}).json()
check("trial can use udhaar", cust.get("id") is not None)

# ---------- Basic is locked out of Standard features ----------
setplan("u1", "basic")
locked = {"bills": P("/bills", {"date": TODAY, "items": [{"name": "x", "quantity": 1, "price": 5}], "payment_mode": "cash"}),
          "udhaar-list": G("/customers"), "udhaar-add": P("/customers", {"name": "Z"}), "cashflow": G("/cashflow"),
          "suppliers": G("/suppliers"), "monthly": G(f"/reports/monthly?month={TODAY[:7]}"), "export": G(f"/reports/monthly/export?month={TODAY[:7]}"),
          "barcode": G("/products/by-barcode/123"), "credit sale": P("/sales", {"date": TODAY, "amount": 50, "payment_mode": "credit", "customer_id": cust["id"]})}
for k, r in locked.items():
    check(f"basic blocked: {k}", r.status_code == 403 and str(r.json()["detail"]).startswith("feature_locked"), (r.status_code, r.text[:80]))
check("basic cash sale works", P("/sales", {"date": TODAY, "amount": 100, "payment_mode": "cash"}).status_code == 200)
check("basic expense works", P("/expenses", {"date": TODAY, "amount": 20, "category": "Rent", "payment_mode": "cash"}).status_code == 200)
check("basic dashboard + reports + alerts work", G("/dashboard").status_code == 200 and G("/reports?filter=month").status_code == 200 and G("/alerts").status_code == 200)
check("basic profile hides standard features", "bills" not in G("/profile").json()["features"]["features"])
for i in range(100): P("/products", {**base, "name": f"P{i}"})
check("basic product limit 100", P("/products", {**base, "name": "one-too-many"}).status_code in (400, 403, 409))
setplan("u1", "standard")
check("standard unlocks bills/udhaar/cashflow", G("/customers").status_code == 200 and G("/cashflow").status_code == 200 and G("/suppliers").status_code == 200)

# ---------- payments: not configured ----------
r = P("/payments/create-link", {"plan": "standard", "months": 1})
check("create-link without keys -> 503 payments_not_configured", r.status_code == 503 and r.json()["detail"] == "payments_not_configured")

# ---------- fake Razorpay ----------
os.environ["RAZORPAY_KEY_ID"] = "rzp_test_abc"; os.environ["RAZORPAY_KEY_SECRET"] = "secret123"; os.environ["RAZORPAY_WEBHOOK_SECRET"] = "whsec"
calls = []; state = {"paid": False, "amount_paid": 0}
async def fake(method, path, body=None):
    calls.append((method, path, body))
    if method == "POST": return {"id": f"plink_{len(calls)}", "short_url": "https://rzp.io/i/test"}
    return {"id": path.split("/")[-1], "status": "paid" if state["paid"] else "created", "amount_paid": state["amount_paid"], "payments": [{"payment_id": "pay_rzp_1"}]}
server.razorpay_request = fake
setplan("u1", "trial")
check("pro can now be bought", P("/payments/create-link", {"plan": "pro", "months": 1}).status_code == 200)
check("bad months rejected", P("/payments/create-link", {"plan": "standard", "months": 2}).status_code == 400)
r = P("/payments/create-link", {"plan": "standard", "months": 3}); d = r.json()
body = calls[-1][2]
check("link created, price 199 x 3 = 597", r.status_code == 200 and d["amount"] == 597 and d["short_url"].startswith("https://rzp.io") and d["mode"] == "test", r.text)
check("sent amount in paise + reference + callback", body["amount"] == 59700 and body["reference_id"] == d["payment_id"] and body["callback_url"].endswith("/api/payments/callback") and body["callback_url"].startswith("https://"), body)
pid = d["payment_id"]
check("status unpaid stays created", G(f"/payments/{pid}/status").json()["status"] == "created")
check("plan unchanged while unpaid", G("/profile").json()["plan"] == "trial")
check("another user cannot read my payment", G(f"/payments/{pid}/status", H2).status_code == 404)
state.update(paid=True, amount_paid=100)    # too little
check("underpaid link does NOT activate", G(f"/payments/{pid}/status").json()["status"] == "created")
state.update(paid=True, amount_paid=59700)
st = G(f"/payments/{pid}/status").json()
check("paid link activates standard", st["status"] == "paid" and st["subscription"]["plan"] == "standard" and st["subscription"]["paid"], st)
end1 = G("/profile").json()["subscription"]["plan_end"]
days = (datetime.fromisoformat(end1) - now).days
check("plan_end is ~90 days away", 88 <= days <= 90, days)
G(f"/payments/{pid}/status"); G(f"/payments/{pid}/status")
check("repeated checks do not extend again (idempotent)", G("/profile").json()["subscription"]["plan_end"] == end1)

# ---------- renewal adds on top ----------
state.update(paid=False, amount_paid=0)
d2 = P("/payments/create-link", {"plan": "standard", "months": 1}).json(); state.update(paid=True, amount_paid=19900)
G(f"/payments/{d2['payment_id']}/status")
days2 = (datetime.fromisoformat(G("/profile").json()["subscription"]["plan_end"]) - now).days
check("renewal adds 30 days on top of remaining time", 118 <= days2 <= 120, days2)

# ---------- callback signature ----------
def sig(link, ref, status, pay): return hmac.new(b"secret123", f"{link}|{ref}|{status}|{pay}".encode(), hashlib.sha256).hexdigest()
state.update(paid=False, amount_paid=0)
d3 = P("/payments/create-link", {"plan": "basic", "months": 1}, H2).json(); link3 = calls[-1][2]; pid3 = d3["payment_id"]
async def link_id(pid): return (await server.db.payments.find_one({"id": pid}))["razorpay_link_id"]
lid3 = loop.run_until_complete(link_id(pid3))
q = lambda **kw: "&".join(f"{k}={v}" for k, v in kw.items())
bad = c.get("/api/payments/callback?" + q(razorpay_payment_id="pay_x", razorpay_payment_link_id=lid3, razorpay_payment_link_reference_id=pid3, razorpay_payment_link_status="paid", razorpay_signature="wrong"))
check("callback with bad signature rejected", "could not be verified" in bad.text and G("/profile", H2).json()["plan"] == "trial")
unpaid = c.get("/api/payments/callback?" + q(razorpay_payment_id="pay_x", razorpay_payment_link_id=lid3, razorpay_payment_link_reference_id=pid3, razorpay_payment_link_status="cancelled", razorpay_signature=sig(lid3, pid3, "cancelled", "pay_x")))
check("callback with non-paid status does not activate", "not completed" in unpaid.text and G("/profile", H2).json()["plan"] == "trial")
good = c.get("/api/payments/callback?" + q(razorpay_payment_id="pay_x", razorpay_payment_link_id=lid3, razorpay_payment_link_reference_id=pid3, razorpay_payment_link_status="paid", razorpay_signature=sig(lid3, pid3, "paid", "pay_x")))
check("valid callback activates basic + returns deep link", "Payment successful" in good.text and "dhanrakshak://payment-result" in good.text and G("/profile", H2).json()["plan"] == "basic")

# ---------- webhook ----------
d4 = P("/payments/create-link", {"plan": "standard", "months": 1}, H2).json()
evt = json.dumps({"event": "payment_link.paid", "payload": {"payment_link": {"entity": {"reference_id": d4["payment_id"], "amount_paid": 19900}}, "payment": {"entity": {"id": "pay_wh"}}}}).encode()
check("webhook with bad signature rejected", c.post("/api/payments/webhook", content=evt, headers={"X-Razorpay-Signature": "nope"}).status_code == 400)
okw = c.post("/api/payments/webhook", content=evt, headers={"X-Razorpay-Signature": hmac.new(b"whsec", evt, hashlib.sha256).hexdigest()})
check("signed webhook activates upgrade basic -> standard", okw.status_code == 200 and G("/profile", H2).json()["plan"] == "standard")

# ---------- expiry makes the shop read-only, but it can still pay ----------
setplan("u2", "standard", end=(now - timedelta(days=1)).isoformat())
pr = G("/profile", H2).json()
check("expired paid plan: subscription.expired and can_edit false", pr["subscription"]["expired"] and pr["can_edit"] is False, pr["subscription"])
check("expired: writes blocked", c.post("/api/sales", headers=H2, json={"date": TODAY, "amount": 5, "payment_mode": "cash"}).status_code == 403)
check("expired: can still read", G("/sales?filter=today", H2).status_code == 200)
check("expired: can still start a payment", P("/payments/create-link", {"plan": "standard", "months": 1}, H2).status_code == 200)
setplan("u2", "pro"); check("hand-set plan (no end date) never expires", G("/profile", H2).json()["can_edit"] is True)

# ---------- admin ----------
state.update(paid=False)
rev = G("/admin/revenue", HO).json()
check("admin revenue: test-mode money is kept separate", rev["revenue_all_time"] == 0 and rev["test_payments_total"] == 597 + 199 + 99 + 199 and rev["active_by_plan"]["standard"] >= 1, rev)
check("customer cannot read admin revenue", G("/admin/revenue").status_code == 403)
# live mode counts as revenue
os.environ["RAZORPAY_KEY_ID"] = "rzp_live_abc"
d5 = P("/payments/create-link", {"plan": "basic", "months": 1}).json(); state.update(paid=True, amount_paid=9900); G(f"/payments/{d5['payment_id']}/status")
rev = G("/admin/revenue", HO).json()
check("live payment counts as revenue", rev["revenue_all_time"] == 99 and rev["revenue_this_month"] == 99 and rev["payments_count"] == 1, rev)
print(f"\n{len(fails)} failed: {fails}" if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
