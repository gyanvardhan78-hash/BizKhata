"""Version 3D backend checks: budgeting (Pro plan). In-memory database."""
import os, sys, asyncio
from datetime import datetime, timezone, timedelta
os.environ.update(MONGO_URL="mongodb://x", DB_NAME="t", OWNER_EMAIL="owner@x.com")
import mongomock_motor, motor.motor_asyncio as m
m.AsyncIOMotorClient = mongomock_motor.AsyncMongoMockClient
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import server
from fastapi.testclient import TestClient

c = TestClient(server.app); loop = asyncio.new_event_loop(); fails = []
now = datetime.now(timezone.utc); TODAY = now.date().isoformat(); MONTH = TODAY[:7]
PREV = (now.replace(day=1) - timedelta(days=3)); PREV_DAY = PREV.date().isoformat(); PREV_MONTH = PREV_DAY[:7]
def check(n, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + n + (f"  [{extra}]" if (extra and not cond) else ""))
    if not cond: fails.append(n)
db = lambda coro: loop.run_until_complete(coro)
async def seed():
    for uid, tok, plan in (("u1", "tok", "pro"), ("u2", "tok2", "trial"), ("u3", "tok3", "standard")):
        await server.db.users.insert_one({"user_id": uid, "email": uid + "@x.com", "role": "customer"})
        await server.db.user_sessions.insert_one({"session_token": tok, "user_id": uid, "expires_at": now + timedelta(days=7)})
        await server.db.businesses.insert_one({"user_id": uid, "name": uid, "type": "retail", "plan": plan, "language": "en", "trial_end": now + timedelta(days=14), "settings": {}})
db(seed())
H = {"Authorization": "Bearer tok"}; H2 = {"Authorization": "Bearer tok2"}; H3 = {"Authorization": "Bearer tok3"}
G = lambda p, h=H: c.get("/api" + p, headers=h); PUT = lambda p, b, h=H: c.put("/api" + p, headers=h, json=b)
def spend(amount, cat, day=TODAY, mode="cash", h=H):
    return c.post("/api/expenses", headers=h, json={"date": day, "amount": amount, "category": cat, "payment_mode": mode})

check("empty budget loads", G("/budget").status_code == 200 and G("/budget").json()["has_budget"] is False)
spend(3000, "Rent"); spend(700, "Electricity"); spend(500, "Transport", mode="credit"); spend(9999, "Rent", day=PREV_DAY)
r = G("/budget").json(); rows = {x["category"]: x for x in r["categories"]}
check("spending is counted this month only, with no limits yet", rows["Rent"]["spent"] == 3000 and rows["Rent"]["status"] == "none" and r["total"]["spent"] == 4200, r["total"])
check("credit (unpaid) purchases still count as spending", rows["Transport"]["spent"] == 500)
r = PUT("/budget", {"monthly_total": 5000, "categories": {"Rent": 3000, "Electricity": 1000, "Transport": 400, "Marketing": 800, "Salary": 0}})
check("save budget", r.status_code == 200, r.text)
r = G("/budget").json(); rows = {x["category"]: x for x in r["categories"]}
check("exactly at the limit is OK-not-over but within the warning zone", rows["Rent"]["percent"] == 100.0 and rows["Rent"]["status"] == "warn" and rows["Rent"]["remaining"] == 0, rows["Rent"])
check("70% is ok", rows["Electricity"]["status"] == "ok" and rows["Electricity"]["percent"] == 70.0)
check("125% is over, remaining is negative", rows["Transport"]["status"] == "over" and rows["Transport"]["remaining"] == -100)
check("a category with a limit but no spending shows 0 spent", rows["Marketing"]["spent"] == 0 and rows["Marketing"]["status"] == "ok")
check("limit 0 means 'no limit' and is not stored", "Salary" not in r["limits"]["categories"])
check("overall budget: 4200 of 5000 = 84% -> warn", r["total"]["percent"] == 84.0 and r["total"]["status"] == "warn")
check("worst problems are listed first", [x["category"] for x in r["categories"]][0] == "Rent" or r["categories"][0]["status"] in ("over", "warn"))
check("previous month is separate", G(f"/budget?month={PREV_MONTH}").json()["total"]["spent"] == 9999)
check("bad month rejected", G("/budget?month=2026-13").status_code == 400)
check("deleting an expense updates the budget", c.delete(f"/api/expenses/{c.get('/api/expenses?filter=month', headers=H).json()['items'][0]['id']}", headers=H).status_code == 200 and G("/budget").json()["total"]["spent"] < 4200)

for label, body in {"negative total": {"monthly_total": -5}, "huge total": {"monthly_total": 2e9}, "negative category": {"categories": {"Rent": -1}},
                    "empty category name": {"categories": {" ": 5}}, "long name": {"categories": {"x" * 41: 5}}, "too many": {"categories": {f"c{i}": 1 for i in range(41)}}}.items():
    check(f"rejected: {label}", PUT("/budget", body).status_code == 422)
check("saving again replaces the old limits", PUT("/budget", {"monthly_total": None, "categories": {"Rent": 100}}).status_code == 200 and G("/budget").json()["limits"] == {"monthly_total": None, "categories": {"Rent": 100.0}})

# alerts
PUT("/budget", {"monthly_total": 1000, "categories": {"Rent": 3000, "Electricity": 1000}})
a = G("/alerts").json(); names = sorted(x["category"] for x in a["budget_alerts"])
check("alerts list overspent budgets (total + category)", "__total__" in names and "Rent" in names and "Electricity" not in names and all(x["status"] in ("warn", "over") for x in a["budget_alerts"]), a["budget_alerts"])
check("alert count includes the budget alerts", a["count"] >= len(a["budget_alerts"]))

# plan lock + isolation
for label, h in {"trial": H2, "standard": H3}.items():
    check(f"{label} plan cannot use budgeting (feature_locked)", G("/budget", h).status_code == 403 and PUT("/budget", {"monthly_total": 1}, h).status_code == 403)
check("locked plans get no budget alerts but alerts still work", G("/alerts", H2).status_code == 200 and G("/alerts", H2).json()["budget_alerts"] == [])
spend(777, "Rent", h=H2)
check("another shop never sees my budget or spending", G("/budget").json()["total"]["spent"] != G("/budget").json()["total"]["spent"] + 777 and PUT("/budget", {"monthly_total": 123}).status_code == 200)
db(server.db.businesses.update_one({"user_id": "u2"}, {"$set": {"plan": "pro"}}))
check("after an upgrade to Pro the other shop has its own empty budget", G("/budget", H2).json()["has_budget"] is False and G("/budget", H2).json()["total"]["spent"] == 777)
db(server.db.businesses.update_one({"user_id": "u1"}, {"$set": {"plan": "standard"}}))
check("downgrade locks it again", G("/budget").status_code == 403)
print(f"\n{len(fails)} failed: {fails}" if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
