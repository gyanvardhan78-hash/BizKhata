"""Stage 1 backend checks using an in-memory database (no Render/Mongo needed).
Run:  pip install mongomock-motor httpx  &&  python backend/tests/test_stage1_local.py
"""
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
    await server.db.users.insert_one({"user_id":"u1","email":"c@x.com","role":"customer"})
    await server.db.user_sessions.insert_one({"session_token":"tok","user_id":"u1","expires_at":now+timedelta(days=7)})
    await server.db.businesses.insert_one({"user_id":"u1","name":"Test Kirana","type":"retail","plan":"trial","language":"en",
        "trial_end":now+timedelta(days=14),"settings":{"batch_enabled":False,"expiry_enabled":False}})
loop.run_until_complete(seed())
c = TestClient(server.app); H = {"Authorization":"Bearer tok","Content-Type":"application/json"}
fails = []
def check(name, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if (extra and not cond) else ""))
    if not cond: fails.append(name)
def post(path, body): return c.post("/api"+path, headers=H, json=body)
def get(path): return c.get("/api"+path, headers=H)
def put(path, body): return c.put("/api"+path, headers=H, json=body)
def delete(path): return c.delete("/api"+path, headers=H)

# --- setup products
rice = post("/products", {"name":"Rice","unit":"kg","purchase_price":40,"selling_price":50,"quantity":100,"low_stock_level":10}).json()
sugar = post("/products", {"name":"Sugar","unit":"kg","purchase_price":38,"selling_price":45,"quantity":20,"low_stock_level":10}).json()
def qty(pid): return next(p["quantity"] for p in get("/products").json()["items"] if p["id"]==pid)

# --- customers
r = post("/customers", {"name":"Ramesh","phone":"9999999999"}); check("create customer", r.status_code==200); ramesh = r.json()
check("duplicate customer blocked", post("/customers", {"name":"ramesh","phone":"9999999999"}).status_code==400)
check("same name different phone allowed", post("/customers", {"name":"Ramesh","phone":"8888888888"}).status_code==200)
check("empty name rejected", post("/customers", {"name":"  "}).status_code==422)

# --- credit sale rules
check("credit sale without customer rejected", post("/sales", {"date":TODAY,"amount":100,"payment_mode":"credit"}).status_code==400)
check("unknown customer rejected", post("/sales", {"date":TODAY,"amount":100,"payment_mode":"credit","customer_id":"nope"}).status_code==400)
r = post("/sales", {"date":TODAY,"amount":1250,"payment_mode":"credit","customer_id":ramesh["id"]}); check("credit sale created", r.status_code==200 and r.json()["customer_name"]=="Ramesh")
sale1 = r.json()
post("/sales", {"date":TODAY,"amount":500,"payment_mode":"cash","customer_id":ramesh["id"]})
bal = get("/customers").json()
check("cash sale does not add udhaar", bal["total_outstanding"]==1250, bal["total_outstanding"])

# --- payments
check("payment above balance rejected", post(f"/customers/{ramesh['id']}/payments", {"date":TODAY,"amount":1300,"payment_mode":"cash"}).status_code==400)
r = post(f"/customers/{ramesh['id']}/payments", {"date":TODAY,"amount":400,"payment_mode":"upi"}); check("payment accepted", r.status_code==200 and r.json()["balance"]==850, r.text)
pay1 = r.json()
check("zero payment rejected", post(f"/customers/{ramesh['id']}/payments", {"date":TODAY,"amount":0}).status_code==422)
led = get(f"/customers/{ramesh['id']}/ledger").json()
check("ledger balance 850", led["balance"]==850 and led["credit_total"]==1250 and led["paid_total"]==400, led)
check("ledger newest first with running balance", led["entries"][0]["type"]=="payment" and led["entries"][0]["running_balance"]==850 and led["entries"][1]["running_balance"]==1250)
check("dashboard shows udhaar", get("/dashboard").json()["udhaar_total"]==850 and get("/dashboard").json()["udhaar_customers"]==1)
check("cannot delete customer with balance", delete(f"/customers/{ramesh['id']}").status_code==400)
check("delete payment", delete(f"/customer-payments/{pay1['id']}").status_code==200 and get("/customers").json()["total_outstanding"]==1250)
check("delete credit sale lowers udhaar", delete(f"/sales/{sale1['id']}").status_code==200 and get("/customers").json()["total_outstanding"]==0)
check("rename updates old sales", put(f"/customers/{ramesh['id']}", {"name":"Ramesh Kumar","phone":"9999999999"}).status_code==200
      and any(s["customer_name"]=="Ramesh Kumar" for s in get("/sales?filter=today").json()["items"]))

# --- oversell: warn mode (default) allows, block mode rejects
r = post("/sales", {"date":TODAY,"amount":9000,"payment_mode":"cash","product_id":rice["id"],"quantity":150})
check("default mode allows overselling", r.status_code==200 and qty(rice["id"])==-50, qty(rice["id"])); delete(f"/sales/{r.json()['id']}")
check("stock restored", qty(rice["id"])==100)
check("settings accepts block_oversell", put("/profile/settings", {"batch_enabled":False,"expiry_enabled":False,"block_oversell":True}).status_code==200)
r = post("/sales", {"date":TODAY,"amount":9000,"payment_mode":"cash","product_id":rice["id"],"quantity":150}); check("block mode rejects oversell", r.status_code==400 and r.json()["detail"]=="insufficient_stock")
check("stock untouched after rejection", qty(rice["id"])==100)
ok = post("/sales", {"date":TODAY,"amount":500,"payment_mode":"cash","product_id":rice["id"],"quantity":10}).json()
check("normal sale reduces stock", qty(rice["id"])==90)
check("edit to 95 (needs +5 over 90 but own 10 returns) allowed", put(f"/sales/{ok['id']}", {"date":TODAY,"amount":475,"payment_mode":"cash","product_id":rice["id"],"quantity":95}).status_code==200 and qty(rice["id"])==5, qty(rice["id"]))
check("edit to 120 rejected and stock unchanged", put(f"/sales/{ok['id']}", {"date":TODAY,"amount":600,"payment_mode":"cash","product_id":rice["id"],"quantity":120}).status_code==400 and qty(rice["id"])==5)
delete(f"/sales/{ok['id']}"); check("stock back to 100", qty(rice["id"])==100)

# --- bills
cust = post("/customers", {"name":"Sunita"}).json()
body = {"date":TODAY,"items":[{"product_id":rice["id"],"name":"Rice","unit":"kg","quantity":10,"price":50},
                              {"product_id":sugar["id"],"name":"Sugar","unit":"kg","quantity":4,"price":45},
                              {"product_id":None,"name":"Carry bag","quantity":1,"price":5}],
        "discount":15,"payment_mode":"credit","customer_id":cust["id"]}
r = post("/bills", body); check("bill created", r.status_code==200, r.text); bill = r.json()
check("bill math: subtotal 685, total 670", bill["subtotal"]==685 and bill["total"]==670, (bill.get("subtotal"),bill.get("total")))
check("bill number INV-0001", bill["bill_no"]=="INV-0001")
check("bill reduced stock for both products", qty(rice["id"])==90 and qty(sugar["id"])==16)
check("bill appears as one sale of 670", any(s["amount"]==670 and s["bill_no"]=="INV-0001" for s in get("/sales?filter=today").json()["items"]))
check("credit bill adds udhaar", get("/customers").json()["total_outstanding"]==670)
check("ledger shows bill number", get(f"/customers/{cust['id']}/ledger").json()["entries"][0]["bill_no"]=="INV-0001")
check("get bill detail has business header", get(f"/bills/{bill['id']}").json()["business"]["name"]=="Test Kirana")
sale_row = next(s for s in get("/sales?filter=today").json()["items"] if s.get("bill_id")==bill["id"])
check("bill-linked sale cannot be edited", put(f"/sales/{sale_row['id']}", {"date":TODAY,"amount":1,"payment_mode":"cash"}).status_code==400)
r2 = post("/bills", {**body, "payment_mode":"cash", "customer_id":None}); check("second bill gets INV-0002", r2.json()["bill_no"]=="INV-0002")
check("credit bill without customer rejected", post("/bills", {**body,"customer_id":None}).status_code==400)
check("discount above subtotal rejected", post("/bills", {**body,"discount":9999}).status_code==400)
check("empty items rejected", post("/bills", {**body,"items":[]}).status_code==422)
check("zero qty rejected", post("/bills", {**body,"items":[{"name":"x","quantity":0,"price":5}]}).status_code==422)
check("block mode rejects oversell bill and keeps stock", post("/bills", {**body,"items":[{"product_id":sugar["id"],"name":"Sugar","quantity":999,"price":45}],"payment_mode":"cash","customer_id":None}).status_code==400 and qty(sugar["id"])==12 )
# sugar: 20 -4 (bill1) -4 (bill2) = 12
check("delete bill via sales row restores stock + udhaar", delete(f"/sales/{sale_row['id']}").status_code==200
      and qty(rice["id"])==90 and qty(sugar["id"])==16 and get("/customers").json()["total_outstanding"]==0, (qty(rice["id"]),qty(sugar["id"])))
check("deleted bill is gone", get(f"/bills/{bill['id']}").status_code==404)
check("delete other bill directly", delete(f"/bills/{r2.json()['id']}").status_code==200 and qty(rice["id"])==100 and qty(sugar["id"])==20)
# --- dashboard & reports totals still consistent
check("reports endpoint still works", get("/reports?filter=month").status_code==200)
check("export customers csv", get("/export?kind=customers").status_code==200)
check("export sales csv", get("/export?kind=sales").status_code==200)
# --- razorpay status never leaks secret
os.environ["RAZORPAY_KEY_ID"]="rzp_test_abc123"; os.environ["RAZORPAY_KEY_SECRET"]="supersecret"
st = get("/payments/status").json()
check("razorpay test mode detected, no secret in response", st["configured"] and st["mode"]=="test" and "supersecret" not in str(st), st)
os.environ["RAZORPAY_KEY_ID"]="rzp_live_zzz"; check("razorpay live mode detected", get("/payments/status").json()["mode"]=="live")
os.environ.pop("RAZORPAY_KEY_ID"); os.environ.pop("RAZORPAY_KEY_SECRET")
check("razorpay unset => not configured", get("/payments/status").json()["configured"] is False)
# --- another user cannot see these customers
async def seed2():
    await server.db.users.insert_one({"user_id":"u2","email":"d@x.com","role":"customer"})
    await server.db.user_sessions.insert_one({"session_token":"tok2","user_id":"u2","expires_at":now+timedelta(days=7)})
    await server.db.businesses.insert_one({"user_id":"u2","name":"Other","type":"retail","plan":"trial","trial_end":now+timedelta(days=14)})
loop.run_until_complete(seed2())
H2 = {"Authorization":"Bearer tok2","Content-Type":"application/json"}
check("other user sees no customers", c.get("/api/customers", headers=H2).json()["count"]==0)
check("other user cannot read my ledger", c.get(f"/api/customers/{cust['id']}/ledger", headers=H2).status_code==404)
check("other user cannot bill with my customer", c.post("/api/bills", headers=H2, json={**body,"items":[{"name":"x","quantity":1,"price":5}],"payment_mode":"credit","customer_id":cust["id"]}).status_code==400)
print(f"\n{len(fails)} failed" if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
