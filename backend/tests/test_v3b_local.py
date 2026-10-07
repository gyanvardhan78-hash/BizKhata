"""Version 3B backend checks: phone-number OTP login. In-memory DB, fake SMS company."""
import os, sys, asyncio
from datetime import datetime, timezone, timedelta
os.environ.update(MONGO_URL="mongodb://x", DB_NAME="t", OWNER_EMAIL="owner@x.com")
for k in ("PHONE_TEST_NUMBERS", "SMS_PROVIDER", "MSG91_AUTH_KEY", "MSG91_TEMPLATE_ID", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET"): os.environ.pop(k, None)
import mongomock_motor, motor.motor_asyncio as m
m.AsyncIOMotorClient = mongomock_motor.AsyncMongoMockClient
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import server, auth_helpers
from fastapi.testclient import TestClient

c = TestClient(server.app); loop = asyncio.new_event_loop()
fails = []
def check(n, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + n + (f"  [{extra}]" if (extra and not cond) else ""))
    if not cond: fails.append(n)
db = lambda coro: loop.run_until_complete(coro)
P = lambda p, b, h=None: c.post("/api" + p, json=b, headers=h or {})
me = lambda tok: c.get("/api/auth/me", headers={"Authorization": f"Bearer {tok}"})
def age_sends(phone, seconds):
    rec = db(server.db.phone_otps.find_one({"phone": phone}))
    old = [t - timedelta(seconds=seconds) for t in rec["sent_at"]]
    db(server.db.phone_otps.update_one({"phone": phone}, {"$set": {"sent_at": old}}))

# ---------- number cleaning ----------
n = auth_helpers.normalize_phone
check("normalize accepts common formats", n("98765 43210") == n("+91 98765-43210") == n("09876543210") == n("919876543210") == "919876543210")
check("normalize rejects bad numbers", all(n(x) is None for x in ["12345", "5876543210", "abcdefghij", "", "98765432101"]))

# ---------- not set up ----------
check("config: phone off by default", c.get("/api/auth/config").json()["phone"] is False)
check("send without setup -> 503", P("/auth/phone/send", {"phone": "9999900001"}).json()["detail"] == "phone_not_configured")
os.environ["PHONE_TEST_NUMBERS"] = "9999900001:123456,9999900002:654321"
check("config: phone on once test numbers exist", c.get("/api/auth/config").json()["phone"] is True)
check("invalid number rejected", P("/auth/phone/send", {"phone": "123"}).json()["detail"] == "invalid_phone")

# ---------- happy path with a test number ----------
r = P("/auth/phone/send", {"phone": "+91 99999 00001"}); check("send ok for test number", r.status_code == 200 and r.json()["resend_in"] == 30, r.text)
check("wrong code rejected", P("/auth/phone/verify", {"phone": "9999900001", "code": "000000"}).json()["detail"] == "invalid_code")
r = P("/auth/phone/verify", {"phone": "9999900001", "code": "123456"}); j = r.json()
check("right code logs in a new phone-only user", r.status_code == 200 and j["user"]["phone"] == "919999900001" and j["user"]["role"] == "customer" and j["user"]["email"] is None and j["user"]["is_owner"] is False, r.text)
tok = j["session_token"]; uid = j["user"]["user_id"]
check("session works", me(tok).status_code == 200 and me(tok).json()["phone"] == "919999900001")
check("code can't be used twice", P("/auth/phone/verify", {"phone": "9999900001", "code": "123456"}).status_code == 400)
check("profile works for a user with no email", c.get("/api/profile", headers={"Authorization": f"Bearer {tok}"}).status_code == 200)
age_sends("919999900001", 60)
P("/auth/phone/send", {"phone": "9999900001"}); r = P("/auth/phone/verify", {"phone": "9999900001", "code": "123456"})
check("same number logs into the SAME account again", r.json()["user"]["user_id"] == uid)

# ---------- two phone-only users must coexist (unique email index must ignore missing email) ----------
async def old_style_index():
    await server.db.users.create_index("email", unique=True)   # what the old backend created
db(old_style_index()); db(server.startup())
P("/auth/phone/send", {"phone": "9999900002"}); r2 = P("/auth/phone/verify", {"phone": "9999900002", "code": "654321"})
check("a second phone-only user is created (no email clash)", r2.status_code == 200 and r2.json()["user"]["user_id"] != uid, r2.text)
check("email users still work next to phone users", P("/auth/register", {"name": "E", "email": "e@x.com", "password": "Passw0rd!"}).status_code == 200)
check("duplicate email still blocked", P("/auth/register", {"name": "E", "email": "e@x.com", "password": "Passw0rd!"}).json()["detail"] == "email_exists")

# ---------- limits ----------
P("/auth/phone/send", {"phone": "9999900001"})
r = P("/auth/phone/send", {"phone": "9999900001"}); check("sending again too quickly is blocked", r.status_code == 429 and r.json()["detail"] == "wait_before_resend")
ph = "919999900002"
db(server.db.phone_otps.delete_many({"phone": ph}))
for i in range(3):
    assert P("/auth/phone/send", {"phone": "9999900002"}).status_code == 200; age_sends(ph, 40)
r = P("/auth/phone/send", {"phone": "9999900002"}); check("4th SMS within an hour is blocked", r.status_code == 429 and r.json()["detail"] == "too_many_otps", r.text)
age_sends(ph, 3700); check("allowed again after an hour", P("/auth/phone/send", {"phone": "9999900002"}).status_code == 200)

# guessing
age_sends(ph, 60); P("/auth/phone/send", {"phone": "9999900002"})
for _ in range(5): P("/auth/phone/verify", {"phone": "9999900002", "code": "111111"})
check("5 wrong guesses burn the code (even the right one fails)", P("/auth/phone/verify", {"phone": "9999900002", "code": "654321"}).status_code == 400)
age_sends(ph, 60); P("/auth/phone/send", {"phone": "9999900002"})
check("a fresh code resets the attempts", P("/auth/phone/verify", {"phone": "9999900002", "code": "654321"}).status_code == 200)
age_sends(ph, 60); P("/auth/phone/send", {"phone": "9999900002"})
db(server.db.phone_otps.update_one({"phone": ph}, {"$set": {"expires_at": datetime.now(timezone.utc) - timedelta(minutes=1)}}))
check("expired code rejected", P("/auth/phone/verify", {"phone": "9999900002", "code": "654321"}).status_code == 400)
check("verify without ever asking for a code fails", P("/auth/phone/verify", {"phone": "9876543210", "code": "123456"}).status_code == 400)

# ---------- a real SMS number (fake SMS company) ----------
os.environ.update(SMS_PROVIDER="msg91", MSG91_AUTH_KEY="k", MSG91_TEMPLATE_ID="t")
sent = []
async def fake_sms(phone, code): sent.append((phone, code))
server.send_sms_otp = fake_sms
check("send to a normal number goes to the SMS company", P("/auth/phone/send", {"phone": "9876543210"}).status_code == 200 and sent[0][0] == "919876543210" and len(sent[0][1]) == 6 and sent[0][1].isdigit())
check("OTP is not stored in clear", sent[0][1] not in str(db(server.db.phone_otps.find_one({"phone": "919876543210"}))))
check("the SMS code logs in", P("/auth/phone/verify", {"phone": "9876543210", "code": sent[0][1]}).status_code == 200)
async def failing_sms(phone, code): raise RuntimeError("down")
server.send_sms_otp = failing_sms
r = P("/auth/phone/send", {"phone": "9123456789"})
check("SMS company failure -> 502 and no code is kept", r.status_code == 502 and r.json()["detail"] == "sms_failed" and db(server.db.phone_otps.find_one({"phone": "919123456789"})) is None)

# MSG91 request shape, with a fake HTTP layer
import httpx
calls = []
class FakeResp:
    def __init__(self, code, data): self.status_code, self._d = code, data
    def json(self): return self._d
def fake_client(resp):
    class C:
        def __init__(self, *a, **k): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *a): pass
        async def post(self, url, params=None, json=None, headers=None): calls.append((url, params)); return resp
    return C
real = httpx.AsyncClient
httpx.AsyncClient = fake_client(FakeResp(200, {"type": "success"}))
loop.run_until_complete(auth_helpers.send_sms_otp("919876543210", "424242"))
check("MSG91 request carries template, mobile, key and otp", calls[0][0].endswith("/api/v5/otp") and calls[0][1] == {"template_id": "t", "mobile": "919876543210", "authkey": "k", "otp": "424242"}, calls)
httpx.AsyncClient = fake_client(FakeResp(200, {"type": "error", "message": "bad"}))
try: loop.run_until_complete(auth_helpers.send_sms_otp("919876543210", "1")); raised = False
except RuntimeError: raised = True
check("MSG91 'error' answers raise", raised)
httpx.AsyncClient = real

# ---------- phone users in the rest of the app ----------
check("phone user can never be admin", me(tok).json()["is_owner"] is False and c.get("/api/admin/revenue", headers={"Authorization": f"Bearer {tok}"}).status_code == 403)
async def mk_business():
    await server.db.businesses.insert_one({"user_id": uid, "name": "Phone Shop", "type": "retail", "plan": "trial", "language": "en",
        "created_at": datetime.now(timezone.utc).isoformat(), "trial_end": datetime.now(timezone.utc) + timedelta(days=14), "settings": {}})
    await server.db.users.insert_one({"user_id": "own", "email": "owner@x.com", "role": "owner", "name": "Owner"})
    await server.db.user_sessions.insert_one({"session_token": "tokown", "user_id": "own", "expires_at": datetime.now(timezone.utc) + timedelta(days=1)})
db(mk_business())
adm = c.get("/api/admin/users", headers={"Authorization": "Bearer tokown"}).json()
rows = adm if isinstance(adm, list) else adm.get("items") or adm.get("users") or []
check("admin list shows the phone number for phone-only users", any(r.get("email") == "919999900001" for r in rows), str(adm)[:200])
os.environ.update(RAZORPAY_KEY_ID="rzp_test_a", RAZORPAY_KEY_SECRET="s")
bodies = []
async def fake_rzp(method, path, body=None): bodies.append(body); return {"id": "plink_1", "short_url": "https://rzp.io/x"}
server.razorpay_request = fake_rzp
H = {"Authorization": f"Bearer {tok}"}
r = c.post("/api/payments/create-link", headers=H, json={"plan": "standard", "months": 1})
check("payment link works for a user with no email (no empty email sent)", r.status_code == 200 and "email" not in bodies[0]["customer"], (r.text, bodies))
print(f"\n{len(fails)} failed: {fails}" if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
