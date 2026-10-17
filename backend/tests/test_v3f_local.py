"""Version 3F backend checks: staff & roles, activity log, cancelled invoices, backups. In-memory database."""
import os, sys, asyncio, json, base64
from datetime import datetime, timezone, timedelta
os.environ.update(MONGO_URL="mongodb://x", DB_NAME="t", OWNER_EMAIL="owner@x.com")
import mongomock_motor, motor.motor_asyncio as m
m.AsyncIOMotorClient = mongomock_motor.AsyncMongoMockClient
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import server
from gst import gstin_check_char
from fastapi.testclient import TestClient

c = TestClient(server.app); loop = asyncio.new_event_loop(); fails = []
now = datetime.now(timezone.utc); TODAY = now.date().isoformat()
def check(n, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + n + (f"  [{extra}]" if (extra and not cond) else ""))
    if not cond: fails.append(n)
db = lambda coro: loop.run_until_complete(coro)
async def mkuser(uid, plan=None, business=True, email=None):
    await server.db.users.insert_one({"user_id": uid, "email": email or f"{uid}@x.com", "name": uid.upper(), "role": "customer"})
    await server.db.user_sessions.insert_one({"session_token": "t_" + uid, "user_id": uid, "expires_at": now + timedelta(days=7)})
    if business:
        await server.db.businesses.insert_one({"user_id": uid, "name": "Shop " + uid, "type": "retail", "plan": plan or "pro", "language": "en",
                                               "trial_end": now + timedelta(days=14), "settings": {}})
for uid, plan in (("own", "pro"), ("std", "standard"), ("other", "pro")): db(mkuser(uid, plan))
for uid in ("mgr", "cash", "view", "s4", "s5"): db(mkuser(uid, business=False))
H = lambda u: {"Authorization": f"Bearer t_{u}"}
G = lambda p, u="own": c.get("/api" + p, headers=H(u)); P = lambda p, b=None, u="own": c.post("/api" + p, headers=H(u), json=b if b is not None else {})
PUT = lambda p, b, u="own": c.put("/api" + p, headers=H(u), json=b); D = lambda p, u="own": c.delete("/api" + p, headers=H(u))
base = {"unit": "pcs", "purchase_price": 50, "selling_price": 118, "quantity": 100, "low_stock_level": 1}

# ================= staff =================
check("Standard plan has no staff feature", G("/staff", "std").status_code == 403 and P("/staff", {"email": "a@x.com", "name": "A", "role": "cashier"}, "std").status_code == 403)
check("plan card honesty: Standard = 1 user, Pro = 5 users", G("/profile").json()["plans_config"]["standard"]["max_users"] == 1 and G("/profile").json()["plans_config"]["pro"]["max_users"] == 5)
r = P("/staff", {"email": "mgr@x.com", "name": "Manager Mona", "role": "manager"}); check("invite an existing Google user: active at once", r.status_code == 200 and r.json()["status"] == "active" and r.json()["member_user_id"] == "mgr", r.text)
m_id = r.json()["id"]
r = P("/staff", {"email": "newbie@x.com", "name": "Newbie", "role": "cashier"}); check("invite someone who has not signed in yet: invited", r.json()["status"] == "invited" and r.json()["member_user_id"] is None)
newbie = r.json()["id"]
db(mkuser("newbie", business=False, email="newbie@x.com")); db(server.link_staff_membership({"user_id": "newbie", "email": "newbie@x.com"}))
check("when they first sign in, the invite connects", db(server.db.staff.find_one({"id": newbie}))["status"] == "active" and db(server.db.staff.find_one({"id": newbie}))["member_user_id"] == "newbie")
c_id = P("/staff", {"email": "cash@x.com", "name": "Cashier Raj", "role": "cashier"}).json()["id"]
v_id = P("/staff", {"email": "view@x.com", "name": "Viewer Vik", "role": "viewer"}).json()["id"]
for label, body in {"the admin e-mail": {"email": "owner@x.com", "name": "x", "role": "viewer"}, "yourself": {"email": "own@x.com", "name": "x", "role": "viewer"},
                          "someone who owns a shop": {"email": "other@x.com", "name": "x", "role": "viewer"}, "a duplicate": {"email": "mgr@x.com", "name": "x", "role": "viewer"}}.items():
    r = P("/staff", body); check(f"cannot invite {label}", r.status_code == 400, r.text)
check("bad role / bad email rejected", P("/staff", {"email": "q@x.com", "name": "q", "role": "boss"}).status_code == 422 and P("/staff", {"email": "nope", "name": "q", "role": "viewer"}).status_code == 422)
P("/staff", {"email": "s4@x.com", "name": "S4", "role": "viewer"})
check("Pro allows owner + 4 staff, the 5th is refused", P("/staff", {"email": "s5@x.com", "name": "S5", "role": "viewer"}).json()["detail"] == "staff_limit")
lst = G("/staff").json(); check("staff list + limit", lst["limit"] == 4 and lst["used"] == 5 or lst["used"] == 4, lst["used"])

# ---- staff work INSIDE the owner's shop ----
pr = G("/profile", "mgr").json()
check("a manager's profile shows the OWNER's shop and their role", pr["business"]["name"] == "Shop own" and pr["staff_role"] == "manager" and pr["user"]["email"] == "mgr@x.com" and pr["can_edit"] is True)
prod = P("/products", {**base, "name": "Biscuit", "gst_rate": 18}, "mgr").json()
check("manager adds a product -> it is in the owner's shop", any(x["name"] == "Biscuit" for x in G("/products").json()["items"]))
check("a manager's /auth/me still shows the manager (not the owner)", G("/auth/me", "mgr").json()["email"] == "mgr@x.com")
check("a viewer's profile says read-only", G("/profile", "view").json()["can_edit"] is False and G("/profile", "view").json()["staff_role"] == "viewer")

# ---- role matrix ----
cust = P("/customers", {"name": "Ramu"}, "mgr").json()
sale = P("/sales", {"date": TODAY, "amount": 100, "payment_mode": "cash"}, "mgr").json()
def code(r): return r.status_code
matrix = [
 # label, call, manager, cashier, viewer
 ("read sales",              lambda u: G("/sales?filter=today", u),                                   200, 200, 200),
 ("read products",           lambda u: G("/products", u),                                             200, 200, 200),
 ("read monthly report",     lambda u: G(f"/reports/monthly?month={TODAY[:7]}", u),                    200, 403, 200),
 ("read cash flow",          lambda u: G("/cashflow", u),                                             200, 403, 200),
 ("read expenses",           lambda u: G("/expenses?filter=today", u),                                 200, 403, 200),
 ("read suppliers",          lambda u: G("/suppliers", u),                                            200, 403, 200),
 ("read budget",             lambda u: G("/budget", u),                                               200, 403, 200),
 ("add a sale",              lambda u: P("/sales", {"date": TODAY, "amount": 5, "payment_mode": "cash"}, u), 200, 200, 403),
 ("make a bill",             lambda u: P("/bills", {"date": TODAY, "items": [{"name": "x", "quantity": 1, "price": 10}], "payment_mode": "cash"}, u), 200, 200, 403),
 ("add a customer",          lambda u: P("/customers", {"name": "Z" + u}, u),                          200, 200, 403),
 ("receive udhaar payment",  lambda u: P(f"/customers/{cust['id']}/payments", {"date": TODAY, "amount": 1}, u), 400, 400, 403),  # 400 = no pending balance (allowed, but nothing to receive)
 ("edit a sale",             lambda u: PUT(f"/sales/{sale['id']}", {"date": TODAY, "amount": 100, "payment_mode": "cash"}, u), 200, 403, 403),
 ("add an expense",          lambda u: P("/expenses", {"date": TODAY, "amount": 5, "category": "Rent", "payment_mode": "cash"}, u), 200, 403, 403),
 ("add a product",           lambda u: P("/products", {**base, "name": "P" + u}, u),                   200, 403, 403),
 ("change shop settings",    lambda u: PUT("/profile/settings", {"batch_enabled": False, "expiry_enabled": False}, u), 403, 403, 403),
 ("change GST settings",     lambda u: PUT("/profile/gst", {"enabled": False}, u),                    403, 403, 403),
 ("see staff list",          lambda u: G("/staff", u),                                                403, 403, 403),
 ("see backups",             lambda u: G("/backups", u),                                              403, 403, 403),
 ("make a backup",           lambda u: P("/backups", {}, u),                                          403, 403, 403),
 ("see payments / plans",    lambda u: G("/payments/status", u),                                      403, 403, 403),
 ("start a payment",         lambda u: P("/payments/create-link", {"plan": "pro", "months": 1}, u),    403, 403, 403),
 ("see activity log",        lambda u: G("/activity", u),                                             403, 403, 403),
 ("close a month",           lambda u: P(f"/reports/monthly/close?month={TODAY[:7]}", None, u),       403, 403, 403),
 ("admin area",              lambda u: G("/admin/revenue", u),                                        403, 403, 403),
]
for label, call, wm, wc, wv in matrix:
    got = [code(call(u)) for u in ("mgr", "cash", "view")]
    check(f"matrix: {label:<24} manager/cashier/viewer = {got}", got == [wm, wc, wv], f"wanted {[wm, wc, wv]}")
dsale = P("/sales", {"date": TODAY, "amount": 7, "payment_mode": "cash"}).json()
check("cashier cannot delete, manager can", D(f"/sales/{dsale['id']}", "cash").status_code == 403 and D(f"/sales/{dsale['id']}", "view").status_code == 403 and D(f"/sales/{dsale['id']}", "mgr").status_code == 200)
check("owner can do everything the matrix blocked for staff", G("/staff").status_code == 200 and G("/backups").status_code == 200 and G("/activity").status_code == 200)

# ---- change role / remove ----
check("change a manager to viewer: takes effect at once", PUT(f"/staff/{m_id}", {"role": "viewer"}).status_code == 200 and P("/sales", {"date": TODAY, "amount": 5, "payment_mode": "cash"}, "mgr").status_code == 403)
check("staff cannot change roles or add staff", PUT(f"/staff/{m_id}", {"role": "manager"}, "cash").status_code == 403 and P("/staff", {"email": "z@x.com", "name": "z", "role": "viewer"}, "mgr").status_code == 403)
check("remove staff: they lose the shop immediately", D(f"/staff/{c_id}").status_code == 200 and G("/sales?filter=today", "cash").status_code == 400)
check("removing someone twice / unknown id -> 404", D(f"/staff/{c_id}").status_code == 404 and D("/staff/nope").status_code == 404)
check("a removed person can be invited again", P("/staff", {"email": "cash@x.com", "name": "Cashier Raj", "role": "cashier"}).status_code == 200)
check("staff of shop A cannot see shop B", G("/sales?filter=today", "other").json()["count"] == 0 and G("/products", "other").json()["count"] == 0)
check("another shop cannot touch my staff", D(f"/staff/{v_id}", "other").status_code == 404)

# ================= activity log =================
act = G("/activity").json(); items = act["items"]
acts = {(i["action"], i["role"]) for i in items}
check("log has who + what + role", ("product_added", "manager") in acts and ("sale_added", "manager") in acts and ("staff_added", "owner") in acts, acts)
check("log shows the staff member's NAME", any(i["actor_name"] == "MGR" and i["action"] == "product_added" for i in items))
check("amounts are recorded for sales", any(i["action"] == "sale_added" and i["amount"] == 100 for i in items))
check("newest first", [i["at"] for i in items] == sorted([i["at"] for i in items], reverse=True))
n0 = G("/activity").json()["count"]; P("/sales", {"date": TODAY, "amount": 5, "payment_mode": "cash"}, "view")   # refused (403)
check("refused attempts are NOT logged", G("/activity").json()["count"] == n0)
G("/sales?filter=today"); G("/profile")
check("reading is not logged", G("/activity").json()["count"] == n0)
check("Standard plan has no activity log", G("/activity", "std").status_code == 403)
check("another shop's log is separate", G("/activity", "other").json()["count"] == 0)

# ================= cancelled invoices =================
PUT("/profile/gst", {"enabled": True, "gstin": "27AAPFU0939F1ZV", "scheme": "regular", "prices_include_gst": True})
G("/products"); biscuit = next(x for x in G("/products").json()["items"] if x["name"] == "Biscuit")
stock0 = biscuit["quantity"]
kar = P("/customers", {"name": "Credit Cust"}).json()
bill = P("/bills", {"date": TODAY, "items": [{"product_id": biscuit["id"], "name": "Biscuit", "quantity": 3, "price": 118}], "payment_mode": "credit", "customer_id": kar["id"]}).json()
stock = lambda: next(x for x in G("/products").json()["items"] if x["id"] == biscuit["id"])["quantity"]
check("credit GST bill: stock down, udhaar up", stock() == stock0 - 3 and next(x for x in G("/customers").json()["items"] if x["id"] == kar["id"])["balance"] == 354)
check("a tax invoice cannot be deleted (neither directly nor through its sale row)", D(f"/bills/{bill['id']}").json()["detail"] == "gst_bill_use_cancel" and D(f"/sales/{[x for x in G('/sales?filter=today').json()['items'] if x.get('bill_id') == bill['id']][0]['id']}").status_code == 400)
check("cashier / viewer cannot cancel", P(f"/bills/{bill['id']}/cancel", {}, "cash").status_code in (400, 403) and P(f"/bills/{bill['id']}/cancel", {}, "view").status_code == 403)
r = P(f"/bills/{bill['id']}/cancel", {"reason": "customer returned goods"}); cb = r.json()
check("cancel: kept on record with the reason", r.status_code == 200 and cb["cancelled"] and cb["cancel_reason"] == "customer returned goods")
check("cancel: stock comes back and udhaar goes to zero", stock() == stock0 and next(x for x in G("/customers").json()["items"] if x["id"] == kar["id"])["balance"] == 0)
check("cancel: the sale disappears from sales", not any(x.get("bill_id") == bill["id"] for x in G("/sales?filter=today").json()["items"]))
check("the cancelled invoice can still be opened (number kept)", G(f"/bills/{bill['id']}").json()["bill"]["cancelled"] is True and G(f"/bills/{bill['id']}").json()["bill"]["bill_no"] == bill["bill_no"])
check("cancelling twice is refused", P(f"/bills/{bill['id']}/cancel", {}).json()["detail"] == "already_cancelled")
rep = G(f"/gst/report?month={TODAY[:7]}").json()
check("GST report: cancelled invoice is out of the figures but listed", all(x["bill_no"] != bill["bill_no"] for x in rep["b2b"]) and any(x["bill_no"] == bill["bill_no"] and x["reason"] == "customer returned goods" for x in rep["cancelled"]))
nxt = P("/bills", {"date": TODAY, "items": [{"name": "y", "quantity": 1, "price": 10}], "payment_mode": "cash"}).json()
check("the next invoice number carries on (no number is reused)", int(nxt["bill_no"][4:]) == int(bill["bill_no"][4:]) + 1, (bill["bill_no"], nxt["bill_no"]))
PUT("/profile/gst", {"enabled": False})
plain = P("/bills", {"date": TODAY, "items": [{"name": "z", "quantity": 1, "price": 10}], "payment_mode": "cash"}).json()
check("a plain (non-GST) bill can still be deleted as before", D(f"/bills/{plain['id']}").status_code == 200)
check("the cancel action is in the activity log", any(i["action"] == "bill_cancelled" for i in G("/activity").json()["items"]))

# ================= backups =================
check("Standard plan has no backups", G("/backups", "std").status_code == 403)
snap_products = sorted((x["name"], x["quantity"]) for x in G("/products").json()["items"])
snap_bill_no = int(P("/bills", {"date": TODAY, "items": [{"name": "k", "quantity": 1, "price": 10}], "payment_mode": "cash"}).json()["bill_no"][4:])
snap_sales = G("/sales?filter=all").json()["count"]
r = P("/backups"); b1 = r.json(); check("manual backup made with counts", r.status_code == 200 and b1["kind"] == "manual" and b1["counts"]["products"] >= 1 and b1["size"] > 0 and "data" not in b1, r.text)
check("list shows it (without the data)", any(x["id"] == b1["id"] for x in G("/backups").json()["items"]) and all("data" not in x for x in G("/backups").json()["items"]))
# damage the shop
for pr_ in G("/products").json()["items"]: D(f"/products/{pr_['id']}")
P("/sales", {"date": TODAY, "amount": 999, "payment_mode": "cash"}); newbill = P("/bills", {"date": TODAY, "items": [{"name": "later", "quantity": 1, "price": 10}], "payment_mode": "cash"}).json()
check("(shop is now changed)", G("/products").json()["count"] == 0)
check("restore needs an explicit confirm", P(f"/backups/{b1['id']}/restore", {}).json()["detail"] == "confirm_required" and P(f"/backups/{b1['id']}/restore", {"confirm": False}).status_code == 400)
check("staff cannot restore", P(f"/backups/{b1['id']}/restore", {"confirm": True}, "mgr").status_code == 403)
check("someone else's backup id is not found", P(f"/backups/{b1['id']}/restore", {"confirm": True}, "other").status_code in (403, 404))
r = P(f"/backups/{b1['id']}/restore", {"confirm": True}); check("restore works", r.status_code == 200 and r.json()["restored"]["products"] == len(snap_products), r.text)
check("products are back exactly (names + stock)", sorted((x["name"], x["quantity"]) for x in G("/products").json()["items"]) == snap_products)
check("sales are back to the snapshot (the later sale is gone)", G("/sales?filter=all").json()["count"] == snap_sales)
nb = P("/bills", {"date": TODAY, "items": [{"name": "after", "quantity": 1, "price": 10}], "payment_mode": "cash"}).json()
check("bill numbers never go backwards after a restore", int(nb["bill_no"][4:]) > int(newbill["bill_no"][4:]), (newbill["bill_no"], nb["bill_no"]))
kinds = {x["kind"] for x in G("/backups").json()["items"]}; check("a safety copy of the 'before restore' state was kept", "before_restore" in kinds)
check("restore did not change the plan or settings", G("/profile").json()["plan"] == "pro")
check("another shop's data was never touched", G("/products", "other").json()["count"] == 0 and G("/activity", "other").json()["count"] == 0)
dl = G(f"/backups/{b1['id']}/download").json(); body = json.loads(base64.b64decode(dl["content_base64"]))
check("download gives a readable JSON file", dl["filename"].startswith("DhanRakshak-backup-") and dl["filename"].endswith(".json") and len(body["products"]) == len(snap_products) and "bill_counter" in body)
check("a backup can only write into its own shop", all(d["user_id"] == "own" for d in body["products"]))
# tampered backup cannot leak into another shop
row = db(server.db.backups.find_one({"id": b1["id"]}))
import gzip
evil = json.loads(gzip.decompress(row["data"])); evil["products"][0]["user_id"] = "other"
db(server.db.backups.update_one({"id": b1["id"]}, {"$set": {"data": gzip.compress(json.dumps(evil).encode())}}))
P(f"/backups/{b1['id']}/restore", {"confirm": True})
check("even a tampered backup restores only into its own shop", G("/products", "other").json()["count"] == 0 and G("/products").json()["count"] == len(snap_products))
check("delete a backup", D(f"/backups/{b1['id']}").status_code == 200 and D(f"/backups/{b1['id']}").status_code == 404)
# auto backups
db(server.db.backups.delete_many({"user_id": "own", "kind": "auto"}))
G("/dashboard"); G("/dashboard"); G("/dashboard")
check("the Home screen makes exactly ONE automatic backup a day", db(server.db.backups.count_documents({"user_id": "own", "kind": "auto"})) == 1)
check("a Standard shop gets no automatic backup", (G("/dashboard", "std"), db(server.db.backups.count_documents({"user_id": "std"})))[1] == 0)
for _ in range(9): db(server.make_backup("own", "auto"))
check("only the newest 7 automatic backups are kept", db(server.db.backups.count_documents({"user_id": "own", "kind": "auto"})) == 7)
for _ in range(12): P("/backups")
check("only the newest 10 manual backups are kept", db(server.db.backups.count_documents({"user_id": "own", "kind": "manual"})) == 10)
check("backup actions are in the activity log", {"backup_created", "backup_restored"} <= {i["action"] for i in G("/activity").json()["items"]})
print(f"\n{len(fails)} failed: {fails}" if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
