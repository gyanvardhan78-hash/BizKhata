"""Version 3A backend checks: own login system (email+password, Google, reset). In-memory DB, fake Google/e-mail."""
import os, sys, asyncio
from datetime import datetime, timezone, timedelta
os.environ.update(MONGO_URL="mongodb://x", DB_NAME="t", OWNER_EMAIL="owner@x.com")
for k in ("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD"): os.environ.pop(k, None)
import mongomock_motor, motor.motor_asyncio as m
m.AsyncIOMotorClient = mongomock_motor.AsyncMongoMockClient
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import server
from fastapi.testclient import TestClient
from urllib.parse import urlparse, parse_qs

c = TestClient(server.app, follow_redirects=False)
loop = asyncio.new_event_loop()
fails = []
def check(n, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + n + (f"  [{extra}]" if (extra and not cond) else ""))
    if not cond: fails.append(n)
def db(coro): return loop.run_until_complete(coro)
P = lambda p, b: c.post("/api" + p, json=b)
me = lambda tok: c.get("/api/auth/me", headers={"Authorization": f"Bearer {tok}"})

# ---------- config ----------
check("config: nothing set up yet", c.get("/api/auth/config").json() == {"google": False, "email_reset": False, "phone": False, "firebase": False})

# ---------- register ----------
r = P("/auth/register", {"name": "Gyan", "email": "Gyan@Test.com", "password": "Passw0rd!"}); j = r.json()
check("register works, email lower-cased", r.status_code == 200 and j["user"]["email"] == "gyan@test.com" and j["user"]["role"] == "customer", r.text)
check("session token from register is valid", me(j["session_token"]).json()["email"] == "gyan@test.com")
check("password never stored in clear", "Passw0rd!" not in str(db(server.db.users.find_one({"email": "gyan@test.com"}))))
check("duplicate email rejected", P("/auth/register", {"name": "X", "email": "gyan@test.com", "password": "Passw0rd!"}).json()["detail"] == "email_exists")
check("short password rejected", P("/auth/register", {"name": "X", "email": "a@b.com", "password": "short"}).status_code == 422)
check("bad email rejected", P("/auth/register", {"name": "X", "email": "nope", "password": "Passw0rd!"}).status_code == 422)
check("empty name rejected", P("/auth/register", {"name": " ", "email": "a@b.com", "password": "Passw0rd!"}).status_code == 422)
check("OWNER email cannot be registered with a password", P("/auth/register", {"name": "X", "email": "owner@x.com", "password": "Passw0rd!"}).json()["detail"] == "owner_must_use_google")
check("OWNER email cannot log in with a password", P("/auth/login", {"email": "owner@x.com", "password": "Passw0rd!"}).status_code == 403)

# ---------- login + lockout ----------
r = P("/auth/login", {"email": "GYAN@test.com", "password": "Passw0rd!"}); check("login works", r.status_code == 200 and me(r.json()["session_token"]).status_code == 200)
check("wrong password -> invalid_credentials", P("/auth/login", {"email": "gyan@test.com", "password": "wrongwrong"}).json()["detail"] == "invalid_credentials")
check("unknown email gives the SAME error (no account guessing)", P("/auth/login", {"email": "ghost@test.com", "password": "wrongwrong"}).json()["detail"] == "invalid_credentials")
for _ in range(4): P("/auth/login", {"email": "gyan@test.com", "password": "bad bad bad"})
r = P("/auth/login", {"email": "gyan@test.com", "password": "Passw0rd!"})
check("5 wrong tries lock the account even for the right password", r.status_code == 429 and r.json()["detail"] == "too_many_attempts", r.text)
db(server.db.login_attempts.delete_many({}))
check("lock can be cleared (time based) and login works again", P("/auth/login", {"email": "gyan@test.com", "password": "Passw0rd!"}).status_code == 200)

# ---------- logout ----------
tok = P("/auth/login", {"email": "gyan@test.com", "password": "Passw0rd!"}).json()["session_token"]
c.post("/api/auth/logout", headers={"Authorization": f"Bearer {tok}"}); check("logout ends the session", me(tok).status_code == 401)

# ---------- forgot / reset ----------
check("forgot without e-mail setup -> 503", P("/auth/forgot", {"email": "gyan@test.com"}).json()["detail"] == "email_not_configured")
os.environ.update(SMTP_HOST="smtp.test", SMTP_USER="u", SMTP_PASSWORD="p")
sent = []
async def fake_send(to, subject, body): sent.append((to, subject, body))
server.send_email = fake_send
check("config now says reset is available", c.get("/api/auth/config").json()["email_reset"] is True)
check("forgot for unknown email still says ok, sends nothing", P("/auth/forgot", {"email": "ghost@test.com"}).json() == {"ok": True} and sent == [])
check("forgot for real email sends a code", P("/auth/forgot", {"email": "gyan@test.com"}).json() == {"ok": True} and len(sent) == 1)
code = [w for w in sent[0][2].split() if w.isdigit() and len(w) == 6][0]
check("code is not stored in clear", code not in str(db(server.db.password_resets.find_one({"email": "gyan@test.com"}))))
old_tok = P("/auth/login", {"email": "gyan@test.com", "password": "Passw0rd!"}).json()["session_token"]
check("wrong code rejected", P("/auth/reset", {"email": "gyan@test.com", "code": "000000", "new_password": "NewPassw0rd"}).json()["detail"] == "invalid_code")
check("reset with right code works", P("/auth/reset", {"email": "gyan@test.com", "code": code, "new_password": "NewPassw0rd"}).status_code == 200)
check("old sessions are signed out after reset", me(old_tok).status_code == 401)
check("old password no longer works, new one does", P("/auth/login", {"email": "gyan@test.com", "password": "Passw0rd!"}).status_code == 401 and P("/auth/login", {"email": "gyan@test.com", "password": "NewPassw0rd"}).status_code == 200)
check("code cannot be used twice", P("/auth/reset", {"email": "gyan@test.com", "code": code, "new_password": "Another1234"}).status_code == 400)
P("/auth/forgot", {"email": "gyan@test.com"}); code2 = [w for w in sent[-1][2].split() if w.isdigit() and len(w) == 6][0]
for _ in range(5): P("/auth/reset", {"email": "gyan@test.com", "code": "111111" if code2 != "111111" else "222222", "new_password": "Another1234"})
check("5 wrong guesses burn the code", P("/auth/reset", {"email": "gyan@test.com", "code": code2, "new_password": "Another1234"}).status_code == 400)
P("/auth/forgot", {"email": "gyan@test.com"}); db(server.db.password_resets.update_one({"email": "gyan@test.com"}, {"$set": {"expires_at": datetime.now(timezone.utc) - timedelta(minutes=1)}}))
code3 = [w for w in sent[-1][2].split() if w.isdigit() and len(w) == 6][0]
check("expired code rejected", P("/auth/reset", {"email": "gyan@test.com", "code": code3, "new_password": "Another1234"}).status_code == 400)

# ---------- Google ----------
check("google start without setup -> 503", c.get("/api/auth/google/start?redirect=dhanrakshak://auth-callback").status_code == 503)
os.environ.update(GOOGLE_CLIENT_ID="cid.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET="gsecret")
check("config says google ready", c.get("/api/auth/config").json()["google"] is True)
check("start rejects a redirect to a website (open-redirect protection)", c.get("/api/auth/google/start?redirect=https://evil.com").status_code == 400)
r = c.get("/api/auth/google/start?redirect=dhanrakshak://auth-callback"); loc = urlparse(r.headers["location"]); q = parse_qs(loc.query)
check("start redirects to Google with our client id, callback and state", r.status_code in (302, 307) and loc.netloc == "accounts.google.com" and q["client_id"] == ["cid.apps.googleusercontent.com"] and q["redirect_uri"][0].endswith("/api/auth/google/callback") and q["scope"] == ["openid email profile"], r.headers.get("location"))
state = q["state"][0]
google_user = {"email": "shop@gmail.com", "name": "Shop Owner", "picture": "http://p", "email_verified": "true", "aud": "cid.apps.googleusercontent.com", "iss": "https://accounts.google.com"}
real_verify = server.google_verify_id_token
async def fake_exchange(code, redirect_uri): return {"id_token": "fake"}
async def fake_verify(tok): return google_user
server.google_exchange_code = fake_exchange; server.google_verify_id_token = fake_verify
r = c.get(f"/api/auth/google/callback?code=abc&state={state}")
check("callback page deep-links back to the app with a one-time code", r.status_code == 200 and "dhanrakshak://auth-callback?code=" in r.text, r.text[:200])
one = r.text.split("code=")[1].split('"')[0]
ex = P("/auth/exchange", {"code": one}); check("one-time code gives a session", ex.status_code == 200 and ex.json()["user"]["email"] == "shop@gmail.com" and me(ex.json()["session_token"]).status_code == 200)
check("one-time code works only once", P("/auth/exchange", {"code": one}).status_code == 401)
check("state can only be used once", "expired" in c.get(f"/api/auth/google/callback?code=abc&state={state}").text.lower())
check("made-up state rejected", "expired" in c.get("/api/auth/google/callback?code=abc&state=forged").text.lower())
r = c.get("/api/auth/google/start?redirect=dhanrakshak://auth-callback"); st2 = parse_qs(urlparse(r.headers["location"]).query)["state"][0]
check("user pressing cancel gives a clean cancelled link", "error=cancelled" in c.get(f"/api/auth/google/callback?error=access_denied&state={st2}").text)
# owner via Google
r = c.get("/api/auth/google/start?redirect=dhanrakshak://auth-callback"); st3 = parse_qs(urlparse(r.headers["location"]).query)["state"][0]
google_user.update(email="owner@x.com", name="The Owner")
one = c.get(f"/api/auth/google/callback?code=abc&state={st3}").text.split("code=")[1].split('"')[0]
ex = P("/auth/exchange", {"code": one}).json(); check("owner email through Google becomes owner", ex["user"]["role"] == "owner" and ex["user"]["is_owner"] is True)
# the REAL token checker, with a fake Google behind it
import httpx
class FakeResp:
    def __init__(self, code, data): self.status_code, self._d = code, data
    def json(self): return self._d
def fake_client(payload, status=200):
    class FakeClient:
        def __init__(self, *a, **k): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *a): pass
        async def get(self, url, params=None): return FakeResp(status, payload)
    return FakeClient
good = {"aud": "cid.apps.googleusercontent.com", "iss": "https://accounts.google.com", "email": "a@b.com", "email_verified": "true"}
def run_real(payload, status=200):
    real = httpx.AsyncClient; httpx.AsyncClient = fake_client(payload, status)
    try:
        return loop.run_until_complete(real_verify("tok"))
    except server.HTTPException as e:
        return e.detail
    finally:
        httpx.AsyncClient = real
check("real verifier accepts a good token", run_real(good)["email"] == "a@b.com")
check("real verifier rejects a token made for another app (audience)", run_real({**good, "aud": "someone-elses-app"}) == "google_token_invalid")
check("real verifier rejects a wrong issuer", run_real({**good, "iss": "evil.com"}) == "google_token_invalid")
check("real verifier refuses an unverified Google e-mail", run_real({**good, "email_verified": "false"}) == "google_email_unverified")
check("real verifier refuses when Google says invalid", run_real({}, 400) == "google_token_invalid")

# ---------- account-takeover protection ----------
P("/auth/register", {"name": "Attacker", "email": "victim@gmail.com", "password": "Attacker123"})   # unproven e-mail with a password
atk = P("/auth/login", {"email": "victim@gmail.com", "password": "Attacker123"}).json()["session_token"]
google_user.update(email="victim@gmail.com", name="Real Victim", email_verified="true")
server.google_verify_id_token = fake_verify
r = c.get("/api/auth/google/start?redirect=dhanrakshak://auth-callback"); st5 = parse_qs(urlparse(r.headers["location"]).query)["state"][0]
c.get(f"/api/auth/google/callback?code=abc&state={st5}")
check("real owner signing in with Google removes the attacker's password", P("/auth/login", {"email": "victim@gmail.com", "password": "Attacker123"}).status_code == 401)
check("...and ends the attacker's session", me(atk).status_code == 401)
# google-only account cannot be given a password by a stranger
check("register on an existing Google-only account is refused", P("/auth/register", {"name": "X", "email": "shop@gmail.com", "password": "Strangers123"}).json()["detail"] == "email_exists")
check("password login on a Google-only account fails", P("/auth/login", {"email": "shop@gmail.com", "password": "Strangers123"}).status_code == 401)
# old Emergent endpoint is gone
check("old Emergent /auth/session endpoint removed", c.post("/api/auth/session", json={"session_id": "x"}).status_code in (404, 405))
check("no 'emergent' left in backend code", "emergent" not in open(os.path.join(os.path.dirname(__file__), "..", "server.py")).read().lower())
print(f"\n{len(fails)} failed: {fails}" if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
