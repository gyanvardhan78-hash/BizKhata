"""Version 3C backend checks: Firebase sign-in (Google / email+password / phone). In-memory DB, fake Google."""
import os, sys, asyncio, json, base64, time
from datetime import datetime, timezone, timedelta
os.environ.update(MONGO_URL="mongodb://x", DB_NAME="t", OWNER_EMAIL="owner@x.com")
for k in ("FIREBASE_PROJECT_ID", "FIREBASE_API_KEY"): os.environ.pop(k, None)
import mongomock_motor, motor.motor_asyncio as m
m.AsyncIOMotorClient = mongomock_motor.AsyncMongoMockClient
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import server
from fastapi.testclient import TestClient

c = TestClient(server.app); loop = asyncio.new_event_loop(); fails = []
def check(n, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + n + (f"  [{extra}]" if (extra and not cond) else ""))
    if not cond: fails.append(n)
db = lambda coro: loop.run_until_complete(coro)
PID = "dhan-rakhsak"
def b64(d): return base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip("=")
def make_token(uid, provider, email=None, phone=None, name=None, aud=PID, exp_in=3600, iss=None):
    pl = {"aud": aud, "iss": iss or f"https://securetoken.google.com/{PID}", "sub": uid, "exp": int(time.time()) + exp_in, "firebase": {"sign_in_provider": provider}}
    if email: pl["email"] = email
    if phone: pl["phone_number"] = phone
    if name: pl["name"] = name
    return f"{b64({'alg':'RS256'})}.{b64(pl)}.sig"
records = {}   # what "Google" says about each uid
async def fake_lookup(tok):
    uid = server.jwt_payload(tok)["sub"]
    if uid not in records: raise server.HTTPException(status_code=401, detail="firebase_token_invalid")
    return records[uid]
server.firebase_lookup = fake_lookup
fb = lambda tok, name=None: c.post("/api/auth/firebase", json={"id_token": tok, **({"name": name} if name else {})})
me = lambda t: c.get("/api/auth/me", headers={"Authorization": f"Bearer {t}"})

check("config: firebase off until set", c.get("/api/auth/config").json()["firebase"] is False)
check("endpoint refuses when not set up -> 503", fb(make_token("u1", "google.com")).json()["detail"] == "firebase_not_configured")
os.environ.update(FIREBASE_PROJECT_ID=PID, FIREBASE_API_KEY="key123")
check("config: firebase on", c.get("/api/auth/config").json()["firebase"] is True)

# ---------- Google ----------
records["g1"] = {"localId": "g1", "email": "Shop@Gmail.com", "emailVerified": True, "displayName": "Shop Owner", "photoUrl": "http://p"}
r = fb(make_token("g1", "google.com", "shop@gmail.com")); j = r.json()
check("Google sign-in creates a customer", r.status_code == 200 and j["user"]["email"] == "shop@gmail.com" and j["user"]["role"] == "customer" and j["user"]["name"] == "Shop Owner", r.text)
check("our own session works", me(j["session_token"]).json()["email"] == "shop@gmail.com")
uid1 = j["user"]["user_id"]
check("second sign-in is the SAME account", fb(make_token("g1", "google.com")).json()["user"]["user_id"] == uid1)
check("only one account row exists for that email", len(db(server.db.users.find({"email": "shop@gmail.com"}).to_list(10))) == 1)

# an older (Emergent-era) Google account with the same verified email keeps its data
db(server.db.users.insert_one({"user_id": "old1", "email": "legacy@gmail.com", "name": "Legacy", "role": "customer", "email_verified": True}))
records["g2"] = {"localId": "g2", "email": "legacy@gmail.com", "emailVerified": True}
check("verified email links to the existing old account (data kept)", fb(make_token("g2", "google.com", "legacy@gmail.com")).json()["user"]["user_id"] == "old1")

# ---------- email + password ----------
records["p1"] = {"localId": "p1", "email": "ram@test.com", "emailVerified": False}
r = fb(make_token("p1", "password", "ram@test.com"), name="Ram"); j = r.json()
check("email+password sign-in works even before verification", r.status_code == 200 and j["user"]["name"] == "Ram" and j["user"]["role"] == "customer")
# attacker signs up (unverified) with the address of an existing account
records["evil"] = {"localId": "evil", "email": "shop@gmail.com", "emailVerified": False}
r = fb(make_token("evil", "password", "shop@gmail.com")); je = r.json()
check("unverified email does NOT open someone else's account", r.status_code == 200 and je["user"]["user_id"] != uid1, je.get("user"))
check("...and gets no email on the new row (no sharing)", je["user"]["email"] is None)
check("victim's data is still reachable only by the real owner", fb(make_token("g1", "google.com")).json()["user"]["user_id"] == uid1)
# verification later
records["p1"]["emailVerified"] = True
check("after verifying the email it is marked verified", fb(make_token("p1", "password", "ram@test.com")).json()["user"]["email"] == "ram@test.com")

# ---------- admin account ----------
records["o1"] = {"localId": "o1", "email": "owner@x.com", "emailVerified": False}
r = fb(make_token("o1", "password", "owner@x.com")); check("admin e-mail with an UNVERIFIED password account is refused", r.status_code == 403 and r.json()["detail"] == "owner_must_verify")
records["o2"] = {"localId": "o2", "email": "owner@x.com", "emailVerified": True}
j = fb(make_token("o2", "google.com", "owner@x.com")).json(); check("admin e-mail through verified Google becomes owner", j["user"]["role"] == "owner" and j["user"]["is_owner"] is True)
check("owner can open the admin API", c.get("/api/admin/revenue", headers={"Authorization": f"Bearer {j['session_token']}"}).status_code == 200)

# ---------- phone ----------
records["ph1"] = {"localId": "ph1", "phoneNumber": "+919876543210"}
r = fb(make_token("ph1", "phone", phone="+919876543210")); j = r.json()
check("phone sign-in creates a phone-only user", r.status_code == 200 and j["user"]["phone"] == "919876543210" and j["user"]["email"] is None and j["user"]["role"] == "customer", r.text)
check("same phone again -> same account", fb(make_token("ph1", "phone", phone="+919876543210")).json()["user"]["user_id"] == j["user"]["user_id"])
db(server.db.users.insert_one({"user_id": "oldph", "phone": "919111122223", "name": "Old phone user", "role": "customer"}))
records["ph2"] = {"localId": "ph2", "phoneNumber": "+919111122223"}
check("a phone from the earlier OTP login links to the old account", fb(make_token("ph2", "phone", phone="+919111122223")).json()["user"]["user_id"] == "oldph")
records["ph3"] = {"localId": "ph3", "phoneNumber": "+919000000003"}
check("two phone-only users coexist", fb(make_token("ph3", "phone", phone="+919000000003")).status_code == 200)

# ---------- bad tokens ----------
bad = {"wrong project (aud)": make_token("g1", "google.com", aud="other-project"), "wrong issuer": make_token("g1", "google.com", iss="https://evil.com"),
       "expired": make_token("g1", "google.com", exp_in=-10), "not a jwt": "garbage", "unknown to Google": make_token("ghost", "google.com", "x@x.com")}
for k, t in bad.items():
    r = fb(t); check(f"rejected: {k}", r.status_code == 401 and r.json()["detail"] == "firebase_token_invalid", r.text)
records["dis"] = {"localId": "dis", "email": "d@x.com", "emailVerified": True, "disabled": True}
check("disabled Firebase user rejected", fb(make_token("dis", "google.com", "d@x.com")).status_code == 401)
records["mismatch"] = {"localId": "someone-else", "email": "m@x.com", "emailVerified": True}
check("token whose id differs from Google's record rejected", fb(make_token("mismatch", "google.com", "m@x.com")).status_code == 401)

# ---------- the real lookup call, with a fake web layer ----------
import httpx
class FakeResp:
    def __init__(self, code, data): self.status_code, self._d = code, data
    def json(self): return self._d
calls = []
def fake_client(resp):
    class C:
        def __init__(self, *a, **k): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *a): pass
        async def post(self, url, params=None, json=None): calls.append((url, params, json)); return resp
    return C
real_http = httpx.AsyncClient; real_lookup = None
import importlib
src = open(os.path.join(os.path.dirname(__file__), "..", "server.py")).read()
ns = {}; exec(compile(src[src.index("async def firebase_lookup"):src.index("async def verify_firebase_token")], "x", "exec"), {"HTTPException": server.HTTPException, "FIREBASE_LOOKUP_URL": server.FIREBASE_LOOKUP_URL, "firebase_config": server.firebase_config}, ns)
real_lookup = ns["firebase_lookup"]
httpx.AsyncClient = fake_client(FakeResp(200, {"users": [{"localId": "u"}]}))
out = loop.run_until_complete(real_lookup("tok"))
check("real lookup sends the token and API key to Google", out["localId"] == "u" and calls[0][0].startswith("https://identitytoolkit.googleapis.com") and calls[0][1] == {"key": "key123"} and calls[0][2] == {"idToken": "tok"}, calls)
httpx.AsyncClient = fake_client(FakeResp(400, {"error": {"message": "INVALID_ID_TOKEN"}}))
try: loop.run_until_complete(real_lookup("tok")); ok = False
except server.HTTPException as e: ok = e.status_code == 401
check("real lookup turns Google's refusal into 401", ok)
httpx.AsyncClient = real_http
check("no secret/API key is ever returned", "key123" not in json.dumps(c.get("/api/auth/config").json()))
print(f"\n{len(fails)} failed: {fails}" if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
