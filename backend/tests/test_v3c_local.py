"""Version 3C backend checks: Firebase sign-in with REAL RSA signatures and a REAL X.509 certificate
(generated here with the 'cryptography' library, which is only needed for this test file)."""
import os, sys, asyncio, json, base64, time, datetime as dt
from datetime import datetime, timezone, timedelta
os.environ.update(MONGO_URL="mongodb://x", DB_NAME="t", OWNER_EMAIL="owner@x.com")
os.environ.pop("FIREBASE_PROJECT_ID", None)
import mongomock_motor, motor.motor_asyncio as m
m.AsyncIOMotorClient = mongomock_motor.AsyncMongoMockClient
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import server
from fastapi.testclient import TestClient
from cryptography import x509
from cryptography.x509.oid import NameOID
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa, padding

c = TestClient(server.app); loop = asyncio.new_event_loop(); fails = []
def check(n, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + n + (f"  [{extra}]" if (extra and not cond) else ""))
    if not cond: fails.append(n)
db = lambda coro: loop.run_until_complete(coro)

# ---- a fake "Google": a key pair and a certificate, exactly the kind Google publishes ----
def make_pair(cn="securetoken.system.gserviceaccount.com", size=2048):
    key = rsa.generate_private_key(public_exponent=65537, key_size=size)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, cn)])
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
            .serial_number(x509.random_serial_number()).not_valid_before(dt.datetime.utcnow() - dt.timedelta(days=1))
            .not_valid_after(dt.datetime.utcnow() + dt.timedelta(days=30)).sign(key, hashes.SHA256()))
    return key, cert.public_bytes(serialization.Encoding.PEM).decode()
KEY, PEM = make_pair(); OTHER_KEY, OTHER_PEM = make_pair()
KID = "kid-good"
certs_calls = []
async def fake_certs(force=False): certs_calls.append(force); return {KID: PEM, "kid-other": OTHER_PEM}
server.get_google_certs = fake_certs

PID = "dhan-rakhsak"
b64 = lambda raw: base64.urlsafe_b64encode(raw).decode().rstrip("=")
def make_token(uid, provider, email=None, verified=False, phone=None, name=None, aud=PID, exp_in=3600, iss=None, key=KEY, kid=KID, alg="RS256", iat_in=-10):
    pl = {"aud": aud, "iss": iss or f"https://securetoken.google.com/{aud}", "sub": uid, "iat": int(time.time()) + iat_in,
          "exp": int(time.time()) + exp_in, "firebase": {"sign_in_provider": provider}}
    if email: pl["email"] = email; pl["email_verified"] = verified
    if phone: pl["phone_number"] = phone
    if name: pl["name"] = name
    head = b64(json.dumps({"alg": alg, "kid": kid, "typ": "JWT"}).encode()); body = b64(json.dumps(pl).encode())
    sig = key.sign(f"{head}.{body}".encode(), padding.PKCS1v15(), hashes.SHA256())
    return f"{head}.{body}.{b64(sig)}"
fb = lambda tok, name=None: c.post("/api/auth/firebase", json={"id_token": tok, **({"name": name} if name else {})})
me = lambda t: c.get("/api/auth/me", headers={"Authorization": f"Bearer {t}"})

# ---- the signature check itself ----
n, e = server.rsa_key_from_pem(PEM); pub = KEY.public_key().public_numbers()
check("certificate reader finds the same RSA key (modulus + exponent)", n == pub.n and e == pub.e)
check("works for a 4096-bit key too", server.rsa_key_from_pem(make_pair(size=4096)[1])[0].bit_length() == 4096)
data = b"hello.world"; sig = KEY.sign(data, padding.PKCS1v15(), hashes.SHA256())
check("RS256 accepts a real signature", server.rs256_verify(data, sig, n, e))
check("RS256 rejects changed data", not server.rs256_verify(b"hello.WORLD", sig, n, e))
check("RS256 rejects a signature from another key", not server.rs256_verify(data, OTHER_KEY.sign(data, padding.PKCS1v15(), hashes.SHA256()), n, e))
check("RS256 rejects a truncated/garbage signature", not server.rs256_verify(data, sig[:-1], n, e) and not server.rs256_verify(data, b"\x00" * len(sig), n, e))

# ---- the endpoint ----
check("config: firebase is on without any Render setting", c.get("/api/auth/config").json()["firebase"] is True)
r = fb(make_token("g1", "google.com", "Shop@Gmail.com", True, name="Shop Owner")); j = r.json()
check("Google sign-in creates a customer", r.status_code == 200 and j["user"]["email"] == "shop@gmail.com" and j["user"]["role"] == "customer" and j["user"]["name"] == "Shop Owner", r.text)
check("our own session works", me(j["session_token"]).json()["email"] == "shop@gmail.com")
uid1 = j["user"]["user_id"]
check("second sign-in is the SAME account", fb(make_token("g1", "google.com", "shop@gmail.com", True)).json()["user"]["user_id"] == uid1)
check("only one row for that email", len(db(server.db.users.find({"email": "shop@gmail.com"}).to_list(10))) == 1)
db(server.db.users.insert_one({"user_id": "old1", "email": "legacy@gmail.com", "name": "Legacy", "role": "customer", "email_verified": True}))
check("verified email links to the existing old account (data kept)", fb(make_token("g2", "google.com", "legacy@gmail.com", True)).json()["user"]["user_id"] == "old1")

r = fb(make_token("p1", "password", "ram@test.com", False), name="Ram"); j = r.json()
check("email+password works before verification", r.status_code == 200 and j["user"]["name"] == "Ram" and j["user"]["role"] == "customer")
r = fb(make_token("evil", "password", "shop@gmail.com", False)); je = r.json()
check("unverified email does NOT open someone else's account", r.status_code == 200 and je["user"]["user_id"] != uid1 and je["user"]["email"] is None)
check("victim still reaches own data", fb(make_token("g1", "google.com", "shop@gmail.com", True)).json()["user"]["user_id"] == uid1)
check("after verifying, the email is attached", fb(make_token("p1", "password", "ram@test.com", True)).json()["user"]["email"] == "ram@test.com")

r = fb(make_token("o1", "password", "owner@x.com", False)); check("admin e-mail with an unverified account is refused", r.status_code == 403 and r.json()["detail"] == "owner_must_verify")
j = fb(make_token("o2", "google.com", "owner@x.com", True)).json(); check("admin e-mail through verified Google becomes owner", j["user"]["role"] == "owner" and j["user"]["is_owner"] is True)
check("owner can open the admin API", c.get("/api/admin/revenue", headers={"Authorization": f"Bearer {j['session_token']}"}).status_code == 200)

r = fb(make_token("ph1", "phone", phone="+919876543210")); j = r.json()
check("phone sign-in creates a phone-only user", r.status_code == 200 and j["user"]["phone"] == "919876543210" and j["user"]["email"] is None, r.text)
check("same phone -> same account", fb(make_token("ph1", "phone", phone="+919876543210")).json()["user"]["user_id"] == j["user"]["user_id"])
db(server.db.users.insert_one({"user_id": "oldph", "phone": "919111122223", "name": "Old", "role": "customer"}))
check("phone from the earlier OTP login links to the old account", fb(make_token("ph2", "phone", phone="+919111122223")).json()["user"]["user_id"] == "oldph")
check("two phone-only users coexist", fb(make_token("ph3", "phone", phone="+919000000003")).status_code == 200)

# ---- everything a forger might try ----
good = make_token("g1", "google.com", "shop@gmail.com", True); h, p_, s_ = good.split(".")
forged_payload = b64(json.dumps({**json.loads(base64.urlsafe_b64decode(p_ + "==")), "email": "owner@x.com", "email_verified": True}).encode())
cases = {
  "payload edited after signing (email swapped to the admin)": (f"{h}.{forged_payload}.{s_}", "firebase_token_invalid"),
  "signed with someone else's key": (make_token("g1", "google.com", key=OTHER_KEY), "firebase_token_invalid"),
  "unknown key id": (make_token("g1", "google.com", kid="nope"), "firebase_token_invalid"),
  "algorithm 'none'": (f"{b64(json.dumps({'alg':'none','kid':KID}).encode())}.{p_}.", "firebase_token_invalid"),
  "algorithm HS256": (make_token("g1", "google.com", alg="HS256"), "firebase_token_invalid"),
  "wrong Firebase project": (make_token("g1", "google.com", aud="some-other-project"), "firebase_wrong_project"),
  "wrong issuer": (make_token("g1", "google.com", iss="https://evil.com"), "firebase_wrong_project"),
  "expired": (make_token("g1", "google.com", exp_in=-10), "firebase_token_expired"),
  "issued in the future": (make_token("g1", "google.com", iat_in=4000), "firebase_token_invalid"),
  "garbage": ("garbage", "firebase_token_invalid"), "two parts only": ("a.b", "firebase_token_invalid"), "empty": ("", "firebase_token_invalid"),
}
for k, (tok, want) in cases.items():
    r = fb(tok); check(f"rejected: {k}", r.status_code == 401 and r.json()["detail"] == want, r.text)
check("the unknown key id triggered ONE forced refresh of Google's keys", certs_calls.count(True) >= 1)

# ---- FIREBASE_PROJECT_ID env: a wrong value cannot break the built-in project ----
os.environ["FIREBASE_PROJECT_ID"] = "dhan-rakshak"   # a typo'd id like the one you might have set
check("a mistyped FIREBASE_PROJECT_ID on Render does not break login", fb(make_token("g1", "google.com", "shop@gmail.com", True)).status_code == 200)
check("...and a token for that other id would also pass (it is yours, you set it)", fb(make_token("zz", "google.com", aud="dhan-rakshak")).status_code == 200)
os.environ.pop("FIREBASE_PROJECT_ID")

# ---- the diagnostic page ----
server.get_google_certs = fake_certs
chk = c.get("/api/auth/firebase/check").json()
check("diagnostic page: ok when Google's keys are reachable and readable", chk["certs_reachable"] and chk["certs_readable"] and chk["cert_count"] == 2 and chk["projects_accepted"] == [PID], chk)
async def broken(force=False): raise server.HTTPException(status_code=503, detail="firebase_certs_unreachable")
server.get_google_certs = broken
chk = c.get("/api/auth/firebase/check").json(); check("diagnostic page: says so when Google cannot be reached", chk["certs_reachable"] is False and chk["error"] == "firebase_certs_unreachable")
r = fb(good); check("login says 503 (not 'invalid') when Google's keys are unreachable", r.status_code == 503 and r.json()["detail"] == "firebase_certs_unreachable")
check("no API key or secret anywhere in the check page", "key" not in json.dumps(chk).lower().replace("kid", ""))
print(f"\n{len(fails)} failed: {fails}" if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
