"""Stage 2 backend checks (in-memory database). Run: python backend/tests/test_stage2_local.py
Needs: pip install mongomock-motor httpx openpyxl   (openpyxl is only used here to prove the .xlsx opens)"""
import os, sys, asyncio, io, base64
from datetime import datetime, timezone, timedelta
os.environ.update(MONGO_URL="mongodb://x", DB_NAME="t", OWNER_EMAIL="owner@x.com")
import mongomock_motor, motor.motor_asyncio as m
m.AsyncIOMotorClient = mongomock_motor.AsyncMongoMockClient
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import server
from fastapi.testclient import TestClient

now = datetime.now(timezone.utc); T = now.date()
iso = lambda d: d.isoformat()
TODAY, D10, D40, D70 = iso(T), iso(T - timedelta(days=10)), iso(T - timedelta(days=40)), iso(T - timedelta(days=70))
MONTH = TODAY[:7]
loop = asyncio.new_event_loop()
async def seed():
    await server.db.users.insert_one({"user_id":"u1","email":"c@x.com","role":"customer"})
    await server.db.user_sessions.insert_one({"session_token":"tok","user_id":"u1","expires_at":now+timedelta(days=7)})
    await server.db.businesses.insert_one({"user_id":"u1","name":"Test Kirana","type":"retail","plan":"trial","language":"en",
        "trial_end":now+timedelta(days=14),"settings":{}})
loop.run_until_complete(seed())
c = TestClient(server.app); H = {"Authorization":"Bearer tok","Content-Type":"application/json"}
fails = []
def check(name, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if (extra and not cond) else ""))
    if not cond: fails.append(name)
P = lambda p, b=None: c.post("/api"+p, headers=H, json=b or {})
G = lambda p: c.get("/api"+p, headers=H)
D = lambda p: c.delete("/api"+p, headers=H)
PUT = lambda p, b: c.put("/api"+p, headers=H, json=b)

# ---------- udhaar ageing (FIFO) ----------
ram = P("/customers", {"name":"Ramesh","phone":"9999900000"}).json()
sun = P("/customers", {"name":"Sunita"}).json()
P("/sales", {"date":D70,"amount":1000,"payment_mode":"credit","customer_id":ram["id"]})   # 70 days old
P("/sales", {"date":D10,"amount":500,"payment_mode":"credit","customer_id":ram["id"]})    # 10 days old
P("/sales", {"date":D10,"amount":300,"payment_mode":"credit","customer_id":sun["id"]})
ag = asyncio.new_event_loop().run_until_complete(server.udhaar_aging("u1")) if False else None
cl = G("/customers").json(); row = {r["name"]: r for r in cl["items"]}
check("oldest unpaid age = 70 days", row["Ramesh"]["oldest_days"] == 70, row["Ramesh"].get("oldest_days"))
check("Sunita 10 days", row["Sunita"]["oldest_days"] == 10)
P(f"/customers/{ram['id']}/payments", {"date":TODAY,"amount":1000,"payment_mode":"cash"})
row = {r["name"]: r for r in G("/customers").json()["items"]}
check("paying 1000 clears the OLD sale first -> oldest becomes 10 days", row["Ramesh"]["oldest_days"] == 10 and row["Ramesh"]["balance"] == 500, row["Ramesh"])
P(f"/customers/{ram['id']}/payments", {"date":TODAY,"amount":500,"payment_mode":"cash"})
check("fully paid customer has no age", {r["name"]: r for r in G("/customers").json()["items"]}["Ramesh"]["oldest_days"] is None)
check("ledger returns oldest_days", G(f"/customers/{sun['id']}/ledger").json()["oldest_days"] == 10)

# ---------- reminder date + overdue setting + alerts ----------
check("bad reminder date rejected", PUT(f"/customers/{sun['id']}", {"name":"Sunita","remind_on":"31-12-2026"}).status_code == 422)
check("set reminder date", PUT(f"/customers/{sun['id']}", {"name":"Sunita","remind_on":D10}).status_code == 200)
a = G("/alerts").json()
check("default overdue 7 days flags Sunita", a["overdue_days"] == 7 and [r["name"] for r in a["udhaar_overdue"]] == ["Sunita"], a["udhaar_overdue"])
check("reminder due appears", [r["name"] for r in a["reminders_due"]] == ["Sunita"])
check("count does not double count same customer", a["count"] == 1, a["count"])
check("set overdue days 30", P("/profile/settings", {"batch_enabled":False,"expiry_enabled":False,"udhaar_overdue_days":30}).status_code == 200 or c.put("/api/profile/settings", headers=H, json={"batch_enabled":False,"expiry_enabled":False,"udhaar_overdue_days":30}).status_code == 200)
a = G("/alerts").json()
check("after 30-day threshold Sunita is not overdue but reminder still shows", a["overdue_days"] == 30 and a["udhaar_overdue"] == [] and len(a["reminders_due"]) == 1 and a["count"] == 1)
check("overdue days 0 rejected", c.put("/api/profile/settings", headers=H, json={"batch_enabled":False,"expiry_enabled":False,"udhaar_overdue_days":0}).status_code == 422)
P("/products", {"name":"Salt","unit":"pcs","purchase_price":10,"selling_price":14,"quantity":2,"low_stock_level":5})
P("/products", {"name":"Old milk","unit":"pcs","purchase_price":10,"selling_price":14,"quantity":20,"low_stock_level":1,"expiry_date":D10})
a = G("/alerts").json()
check("low stock + expired in alerts", [p["name"] for p in a["low_stock"]] == ["Salt"] and [p["name"] for p in a["expired"]] == ["Old milk"], a)

# ---------- suppliers ----------
s1 = P("/suppliers", {"name":"Agro Traders","phone":"8888800000"}); check("create supplier", s1.status_code == 200); s1 = s1.json()
check("duplicate supplier blocked", P("/suppliers", {"name":"agro traders"}).status_code == 400)
r = P(f"/suppliers/{s1['id']}/entries", {"type":"purchase","date":TODAY,"amount":5000}); check("credit purchase saved", r.status_code == 200); pur = r.json()
check("purchase becomes a credit expense", any(e["amount"] == 5000 and e["payment_mode"] == "credit" and e["category"] == "Purchase of goods" for e in G("/expenses?filter=today").json()["items"]))
check("payable 5000", G("/suppliers").json()["total_payable"] == 5000)
check("payment above balance rejected", P(f"/suppliers/{s1['id']}/entries", {"type":"payment","date":TODAY,"amount":6000,"payment_mode":"cash"}).status_code == 400)
r = P(f"/suppliers/{s1['id']}/entries", {"type":"payment","date":TODAY,"amount":2000,"payment_mode":"upi"}); check("payment saved", r.status_code == 200); pay = r.json()
led = G(f"/suppliers/{s1['id']}/ledger").json()
check("supplier ledger balance 3000, newest first", led["balance"] == 3000 and led["entries"][0]["type"] == "payment" and led["entries"][0]["running_balance"] == 3000, led["balance"])
check("cannot delete supplier with balance", D(f"/suppliers/{s1['id']}").status_code == 400)
check("cannot delete purchase if payments would exceed it", P(f"/suppliers/{s1['id']}/entries", {"type":"purchase","date":TODAY,"amount":1000}).status_code == 200
      and D(f"/supplier-entries/{pur['id']}").status_code == 400)  # 6000 purchases - 5000 = 1000 < paid 2000

# ---------- cash flow ----------
P("/sales", {"date":TODAY,"amount":1000,"payment_mode":"cash"}); P("/sales", {"date":TODAY,"amount":400,"payment_mode":"upi"})
P("/expenses", {"date":TODAY,"amount":300,"category":"Rent","payment_mode":"cash"})
cf = G(f"/cashflow?filter=custom&from={TODAY}&to={TODAY}").json()
# in: sales cash1000 + upi400 + udhaar received today (1000+500 cash); credit sales excluded. out: expense 300 cash + supplier pay 2000 upi (credit purchase expenses excluded)
check("money in cash 2500 / upi 400", cf["in_by_mode"]["cash"] == 2500 and cf["in_by_mode"]["upi"] == 400, cf["in_by_mode"])
check("money out cash 300 / upi 2000 (credit purchase not counted)", cf["out_by_mode"]["cash"] == 300 and cf["out_by_mode"]["upi"] == 2000, cf["out_by_mode"])
check("net = in - out", cf["net"] == round(2900 - 2300, 2) and cf["net_by_mode"]["cash"] == 2200 and cf["net_by_mode"]["upi"] == -1600, (cf["net"], cf["net_by_mode"]))
check("lines add up", cf["lines"]["udhaar_received"] == 1500 and cf["lines"]["supplier_payments"] == 2000)
check("daily series present", cf["series"][0]["date"] == TODAY and cf["series"][0]["in"] == 2900)
check("credit sale is not cash", all(cf["in_by_mode"].get(k, 0) >= 0 for k in cf["in_by_mode"]) and cf["lines"]["sales"] == 1400)

# ---------- monthly report ----------
mr = G(f"/reports/monthly?month={MONTH}").json()
check("monthly report loads, not closed", mr["month"] == MONTH and mr["closed"] is False)
exp_total = 5000 + 1000 + 300   # two credit purchases + rent
check("expenses total & category", mr["expenses"]["total"] == exp_total and mr["expenses"]["by_category"][0]["category"] == "Purchase of goods", mr["expenses"])
check("sales by mode has today cash+upi", mr["sales"]["by_mode"]["cash"] >= 1000 and mr["sales"]["by_mode"]["upi"] >= 400, mr["sales"]["by_mode"])
check("profit = sales - expenses", mr["profit"]["net"] == round(mr["sales"]["total"] - exp_total, 2))
check("udhaar block: pending at month end 300 for Sunita", mr["udhaar"]["pending_at_month_end"] == 300 and mr["udhaar"]["top_owing"][0]["name"] == "Sunita", mr["udhaar"])
check("payables block", mr["payables"]["purchases_in_month"] == 6000 and mr["payables"]["paid_in_month"] == 2000 and mr["payables"]["pending_at_month_end"] == 4000, mr["payables"])
check("stock block", mr["stock"]["items"] == 2 and mr["stock"]["low_stock"] == 1 and mr["stock"]["expired"] == 1)
check("bad month rejected", G("/reports/monthly?month=2026-13").status_code == 400 and G("/reports/monthly?month=abc").status_code == 400)
# old month with only a credit sale: pending as of that month end
mold = G(f"/reports/monthly?month={D70[:7]}").json()
check("old month shows udhaar as of that month's end", mold["udhaar"]["as_of"] <= D70[:7] + "-31" and mold["udhaar"]["pending_at_month_end"] >= 0)
# close / freeze / reopen
cl = P(f"/reports/monthly/close?month={MONTH}").json(); frozen = cl["sales"]["total"]
check("close month", cl["closed"] is True and cl["closed_at"])
P("/sales", {"date":TODAY,"amount":777,"payment_mode":"cash"})
check("closed report stays frozen after a new sale", G(f"/reports/monthly?month={MONTH}").json()["sales"]["total"] == frozen)
check("reopen shows live numbers", D(f"/reports/monthly/close?month={MONTH}").status_code == 200 and G(f"/reports/monthly?month={MONTH}").json()["sales"]["total"] == frozen + 777)

# ---------- Excel export opens in a real spreadsheet reader ----------
ex = G(f"/reports/monthly/export?month={MONTH}").json()
check("export has filename", ex["filename"] == f"DhanKiChori-{MONTH}.xlsx")
import openpyxl
wb = openpyxl.load_workbook(io.BytesIO(base64.b64decode(ex["content_base64"])))
check("xlsx has 5 sheets", wb.sheetnames == ["Summary", "Expenses", "Udhaar pending", "Top products", "Cash flow"], wb.sheetnames)
sm = {r[0].value: r[1].value for r in wb["Summary"].iter_rows()}
check("xlsx numbers match report", sm["Total expenses"] == exp_total and sm["Net profit"] == G(f"/reports/monthly?month={MONTH}").json()["profit"]["net"], sm)
check("xlsx udhaar sheet lists Sunita", wb["Udhaar pending"]["A2"].value == "Sunita" and wb["Udhaar pending"]["C2"].value == 300)
check("header row is bold", wb["Summary"]["A1"].font.b is True)
# unusual characters survive
P("/customers", {"name":"Ravi & <Sons> \"Ltd\""}); 
check("export works with special characters", G(f"/reports/monthly/export?month={MONTH}").status_code == 200)

# ---------- supplier delete flow ----------
D(f"/supplier-entries/{pay['id']}")
s2 = P("/suppliers", {"name":"Empty Co"}).json()
check("delete supplier with zero balance", D(f"/suppliers/{s2['id']}").status_code == 200)
P("/suppliers/%s/entries" % s1["id"], {"type":"payment","date":TODAY,"amount":1,"payment_mode":"cash"})
# ---------- isolation ----------
async def seed2():
    await server.db.users.insert_one({"user_id":"u2","email":"d@x.com","role":"customer"})
    await server.db.user_sessions.insert_one({"session_token":"tok2","user_id":"u2","expires_at":now+timedelta(days=7)})
    await server.db.businesses.insert_one({"user_id":"u2","name":"Other","type":"retail","plan":"trial","trial_end":now+timedelta(days=14)})
loop.run_until_complete(seed2()); H2 = {"Authorization":"Bearer tok2"}
check("other user: no suppliers / empty report / no alerts",
      c.get("/api/suppliers", headers=H2).json()["count"] == 0
      and c.get(f"/api/reports/monthly?month={MONTH}", headers=H2).json()["sales"]["total"] == 0
      and c.get("/api/alerts", headers=H2).json()["count"] == 0
      and c.get(f"/api/suppliers/{s1['id']}/ledger", headers=H2).status_code == 404)
print(f"\n{len(fails)} failed: {fails}" if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
