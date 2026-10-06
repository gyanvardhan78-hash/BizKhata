"""Stage 3 backend checks (barcode). Run: python backend/tests/test_stage3_local.py"""
import os, sys, asyncio
from datetime import datetime, timezone, timedelta
os.environ.update(MONGO_URL="mongodb://x", DB_NAME="t", OWNER_EMAIL="owner@x.com")
import mongomock_motor, motor.motor_asyncio as m
m.AsyncIOMotorClient = mongomock_motor.AsyncMongoMockClient
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import server
from fastapi.testclient import TestClient
now = datetime.now(timezone.utc); TODAY = now.date().isoformat()
loop = asyncio.new_event_loop()
async def seed():
    for uid, tok in (("u1", "tok"), ("u2", "tok2")):
        await server.db.users.insert_one({"user_id": uid, "email": uid + "@x.com", "role": "customer"})
        await server.db.user_sessions.insert_one({"session_token": tok, "user_id": uid, "expires_at": now + timedelta(days=7)})
        await server.db.businesses.insert_one({"user_id": uid, "name": uid, "type": "retail", "plan": "trial", "language": "en", "trial_end": now + timedelta(days=14), "settings": {}})
loop.run_until_complete(seed())
c = TestClient(server.app); H = {"Authorization": "Bearer tok"}; H2 = {"Authorization": "Bearer tok2"}
fails = []
def check(n, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + n + (f"  [{extra}]" if (extra and not cond) else ""))
    if not cond: fails.append(n)
P = lambda p, b, h=H: c.post("/api" + p, headers=h, json=b)
base = {"unit": "pcs", "purchase_price": 10, "selling_price": 15, "quantity": 5, "low_stock_level": 1}
r = P("/products", {**base, "name": "Parle-G", "barcode": " 8901719100475 "}); check("create with barcode (trimmed)", r.status_code == 200 and r.json()["barcode"] == "8901719100475", r.text)
pid = r.json()["id"]
check("duplicate barcode rejected", P("/products", {**base, "name": "Other", "barcode": "8901719100475"}).status_code == 400)
check("same barcode OK for another shop", P("/products", {**base, "name": "Parle-G", "barcode": "8901719100475"}, H2).status_code == 200)
check("barcode with spaces rejected", P("/products", {**base, "name": "X", "barcode": "89 017"}).status_code == 422)
check("blank barcode becomes none", P("/products", {**base, "name": "NoCode", "barcode": "  "}).json()["barcode"] is None)
check("two products without barcode allowed", P("/products", {**base, "name": "NoCode2"}).status_code == 200)
r = c.get("/api/products/by-barcode/8901719100475", headers=H); check("lookup by barcode", r.status_code == 200 and r.json()["name"] == "Parle-G")
check("unknown barcode 404", c.get("/api/products/by-barcode/000", headers=H).status_code == 404)
check("other shop cannot see my barcode lookup result", c.get("/api/products/by-barcode/8901719100475", headers=H2).json()["id"] != pid)
check("search by barcode", [p["name"] for p in c.get("/api/products?search=89017191", headers=H).json()["items"]] == ["Parle-G"])
r = c.put(f"/api/products/{pid}", headers=H, json={**base, "name": "Parle-G", "barcode": "8901719100475", "quantity": 9}); check("editing keeps own barcode", r.status_code == 200)
other = P("/products", {**base, "name": "Tata Salt", "barcode": "8901030000000"}).json()
check("edit to a barcode used elsewhere rejected", c.put(f"/api/products/{other['id']}", headers=H, json={**base, "name": "Tata Salt", "barcode": "8901719100475"}).status_code == 400)
check("csv export has Barcode column", "Barcode" in c.get("/api/export?kind=inventory", headers=H).text.splitlines()[0])
# a scanned product sold on a bill
cust_bill = P("/bills", {"date": TODAY, "items": [{"product_id": pid, "name": "Parle-G", "quantity": 3, "price": 15}], "payment_mode": "cash", "discount": 0})
check("bill with scanned product reduces stock", cust_bill.status_code == 200 and next(p["quantity"] for p in c.get("/api/products", headers=H).json()["items"] if p["id"] == pid) == 6)
print(f"\n{len(fails)} failed: {fails}" if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
