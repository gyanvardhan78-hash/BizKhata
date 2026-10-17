from fastapi import FastAPI, APIRouter, Depends, HTTPException, Header, Query, Request
from fastapi.responses import PlainTextResponse, HTMLResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ReturnDocument
from gst import GST_RATES, GST_STATES, amount_in_words, compute_gst, gstin_state, valid_gstin
from payments_config import (public_razorpay_status, get_razorpay_config, razorpay_request, RazorpayError,
                             verify_payment_link_signature, verify_webhook_signature)
import os
import io
import csv
import logging
import calendar
import base64
import hashlib
import hmac
import json as jsonlib
import re
import zipfile
from xml.sax.saxutils import escape as xml_escape
import uuid
import secrets
from urllib.parse import urlencode, quote
from pathlib import Path
from pydantic import BaseModel, EmailStr, Field, field_validator
from typing import Dict, List, Optional, Literal
from datetime import datetime, timezone, timedelta, date

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

OWNER_EMAIL = os.environ.get('OWNER_EMAIL', '').strip().lower()

app = FastAPI()
api_router = APIRouter(prefix="/api")

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Plan / feature-flag config. Central map so features can be locked later
# without rewriting screens. V1: trial == full Basic.
# ---------------------------------------------------------------------------
APP_NAME = "Dhan Rakshak"
APP_SCHEME = "dhanrakshak"

BASIC_FEATURES = ["sales", "expenses", "inventory", "reports", "export"]
STANDARD_FEATURES = BASIC_FEATURES + ["bills", "udhaar", "cashflow", "suppliers", "monthly_reports", "excel_export", "barcode"]
PRO_FEATURES = STANDARD_FEATURES + ["budgeting", "gst", "backup", "multi_user", "activity_log"]
PLANS = {
    # during the 14-day trial a shop can try everything in Standard
    "trial": {"label": "Trial", "max_products": 500, "max_users": 1, "features": STANDARD_FEATURES},
    "basic": {"label": "Basic", "max_products": 100, "max_users": 1, "features": BASIC_FEATURES},
    "standard": {"label": "Standard", "max_products": 500, "max_users": 1, "features": STANDARD_FEATURES},
    "pro": {"label": "Pro", "max_products": 100000, "max_users": 5, "features": PRO_FEATURES},
}
# Monthly prices in rupees.
PLAN_PRICES = {"basic": 99, "standard": 199, "pro": 399}
PURCHASABLE_PLANS = ["basic", "standard", "pro"]
MONTH_OPTIONS = {1: 30, 3: 90, 12: 365}   # months -> days added
VALID_PLANS = list(PLANS.keys())
TRIAL_DAYS = 14

DEFAULT_EXPENSE_CATEGORIES = [
    "rent", "salary", "electricity", "purchase_of_goods",
    "transport", "marketing", "repairs", "other",
]
BUSINESS_TYPES = ["retail", "wholesale", "medical", "restaurant", "service", "manufacturing", "other"]


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def today_str() -> str:
    return now_utc().date().isoformat()


def ensure_aware(dt: datetime) -> datetime:
    if dt is None:
        return dt
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:16]}"


def trial_info(business: dict) -> dict:
    """Return days_left / expired for a business on a trial plan."""
    plan = business.get("plan", "trial")
    end = business.get("trial_end")
    if isinstance(end, str):
        try:
            end_dt = datetime.fromisoformat(end)
        except ValueError:
            end_dt = now_utc()
    else:
        end_dt = end or now_utc()
    end_dt = ensure_aware(end_dt)
    delta = end_dt - now_utc()
    days_left = max(0, (delta.days + (1 if delta.seconds > 0 else 0)))
    if delta.total_seconds() <= 0:
        days_left = 0
    expired = plan == "trial" and delta.total_seconds() <= 0
    return {"plan": plan, "days_left": days_left, "trial_end": end_dt.isoformat(), "expired": expired}


def plan_end_dt(business: dict) -> Optional[datetime]:
    pe = business.get("plan_end")
    if not pe:
        return None
    if isinstance(pe, str):
        try:
            pe = datetime.fromisoformat(pe)
        except ValueError:
            return None
    return ensure_aware(pe)


def paid_plan_expired(business: dict) -> bool:
    """A paid plan with an end date that has passed. Plans set by hand with no end date never expire."""
    if business.get("plan") not in ("basic", "standard", "pro"):
        return False
    end = plan_end_dt(business)
    return bool(end and end <= now_utc())


def effective_plan(business: Optional[dict]) -> str:
    if not business:
        return "trial"
    plan = business.get("plan", "trial")
    return plan if plan in PLANS else "trial"


def subscription_info(business: dict) -> dict:
    plan = business.get("plan", "trial")
    end = plan_end_dt(business)
    paid = plan in ("basic", "standard", "pro")
    expired = paid_plan_expired(business)
    days_left = None
    if paid and end:
        days_left = max(0, int((end - now_utc()).total_seconds() // 86400) + (1 if (end - now_utc()).total_seconds() % 86400 else 0))
    return {"plan": plan, "paid": paid, "plan_end": end.isoformat() if end else None,
            "days_left": days_left, "expired": expired}


def can_edit(is_owner: bool, business: Optional[dict]) -> bool:
    if is_owner:
        return True
    if not business:
        return False
    if business.get("plan") in ("basic", "standard", "pro"):
        return not paid_plan_expired(business)
    # trial
    return not trial_info(business)["expired"]


def has_feature(business: Optional[dict], feature: str) -> bool:
    return feature in PLANS[effective_plan(business)]["features"]


# ---------------------------------------------------------------------------
# Auth dependencies
# ---------------------------------------------------------------------------
async def get_current_user(authorization: Optional[str] = Header(None)) -> dict:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Not authenticated")
    token = authorization.split(" ", 1)[1].strip()
    session = await db.user_sessions.find_one({"session_token": token}, {"_id": 0})
    if not session:
        raise HTTPException(status_code=401, detail="Invalid session")
    if ensure_aware(session["expires_at"]) < now_utc():
        raise HTTPException(status_code=401, detail="Session expired")
    user = await db.users.find_one({"user_id": session["user_id"]}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


def is_owner_user(user: dict) -> bool:
    return ((user.get("email") or "").strip().lower() == OWNER_EMAIL) or user.get("role") == "owner"


async def require_owner(user: dict = Depends(get_current_user)) -> dict:
    if not is_owner_user(user):
        raise HTTPException(status_code=403, detail="Owner access only")
    return user


async def get_business(user: dict) -> Optional[dict]:
    return await db.businesses.find_one({"user_id": user["user_id"]}, {"_id": 0})


async def touch_active(user_id: str):
    await db.businesses.update_one({"user_id": user_id}, {"$set": {"last_active": now_utc().isoformat()}})


STAFF_ROLES = ["manager", "cashier", "viewer"]
_BLOCKED_FOR_STAFF = ("/staff", "/backups", "/payments", "/profile/", "/activity", "/admin", "/demo")
_CASHIER_GET_BLOCKED = ("/reports", "/cashflow", "/budget", "/gst/report", "/suppliers", "/export", "/expenses")


async def shop_context(user: dict) -> dict:
    """If this person is staff of a shop, act inside that shop (all data is keyed by the shop owner's id)."""
    if is_owner_user(user):
        return user
    m = await db.staff.find_one({"member_user_id": user["user_id"], "status": "active"}, {"_id": 0})
    if not m or await db.businesses.find_one({"user_id": user["user_id"]}, {"_id": 0, "user_id": 1}):
        return user
    return {**user, "user_id": m["owner_user_id"], "actor_id": user["user_id"], "actor_name": user.get("name"),
            "staff_role": m["role"]}


def staff_allowed(role: str, method: str, path: str) -> bool:
    p = path[4:] if path.startswith("/api") else path
    if any(p == b or p.startswith(b if b.endswith("/") else b + "/") for b in _BLOCKED_FOR_STAFF):
        return False
    if role == "viewer":
        return method == "GET"
    if role == "cashier":
        if method == "GET":
            return not any(p == b or p.startswith(b) for b in _CASHIER_GET_BLOCKED)
        if method == "POST":
            return p in ("/sales", "/bills", "/customers", "/gst/preview") or re.fullmatch(r"/customers/[^/]+/payments", p) is not None
        return False
    if role == "manager":
        return not (p.startswith("/reports/monthly/close") and method != "GET")
    return False


async def _shop_user(user: dict, request: Request) -> dict:
    if is_owner_user(user):
        raise HTTPException(status_code=403, detail="Owner has no business data")
    shop = await shop_context(user)
    if shop.get("staff_role") and not staff_allowed(shop["staff_role"], request.method, request.url.path):
        raise HTTPException(status_code=403, detail="role_not_allowed")
    return shop


async def require_customer_edit(request: Request, user: dict = Depends(get_current_user)) -> dict:
    """Customer dependency that also enforces trial/edit lock on writes."""
    user = await _shop_user(user, request)
    business = await get_business(user)
    if not business:
        raise HTTPException(status_code=400, detail="Complete onboarding first")
    if not can_edit(False, business):
        raise HTTPException(status_code=403, detail="trial_ended")
    amount = None
    try:
        body = jsonlib.loads(await request.body() or b"{}")
        amount = body.get("amount") if isinstance(body, dict) else None
    except Exception:
        pass
    request.state.audit = {"user": user, "amount": amount}   # written to the activity log if the call succeeds
    return user


async def require_customer(request: Request, user: dict = Depends(get_current_user)) -> dict:
    user = await _shop_user(user, request)
    business = await get_business(user)
    if not business:
        raise HTTPException(status_code=400, detail="Complete onboarding first")
    return user


def require_feature(feature: str):
    """Like require_customer, but the shop's plan must include `feature`."""
    async def dep(user: dict = Depends(require_customer)) -> dict:
        if not has_feature(await get_business(user), feature):
            raise HTTPException(status_code=403, detail=f"feature_locked:{feature}")
        return user
    return dep


def require_feature_edit(feature: str):
    async def dep(user: dict = Depends(require_customer_edit)) -> dict:
        if not has_feature(await get_business(user), feature):
            raise HTTPException(status_code=403, detail=f"feature_locked:{feature}")
        return user
    return dep


async def assert_feature(user: dict, feature: str):
    if not has_feature(await get_business(user), feature):
        raise HTTPException(status_code=403, detail=f"feature_locked:{feature}")


# ---------------------------------------------------------------------------
# Date filter helper
# ---------------------------------------------------------------------------
def resolve_range(filter: str, frm: Optional[str], to: Optional[str]) -> tuple[str, str]:
    today = now_utc().date()
    if filter == "today":
        return today.isoformat(), today.isoformat()
    if filter == "week":
        start = today - timedelta(days=today.weekday())
        return start.isoformat(), today.isoformat()
    if filter == "month":
        start = today.replace(day=1)
        return start.isoformat(), today.isoformat()
    if filter == "custom" and frm and to:
        return frm, to
    # default: all time
    return "0000-01-01", "9999-12-31"


# ---------------------------------------------------------------------------
# Pydantic payload models
# ---------------------------------------------------------------------------
class OnboardingIn(BaseModel):
    name: str
    type: str
    language: str = "en"

    @field_validator("name")
    @classmethod
    def name_not_empty(cls, v):
        if not v or not v.strip():
            raise ValueError("Business name required")
        return v.strip()

    @field_validator("type")
    @classmethod
    def valid_type(cls, v):
        if v not in BUSINESS_TYPES:
            raise ValueError("Invalid business type")
        return v


class LanguageIn(BaseModel):
    language: Literal["en", "hi"]


class SettingsIn(BaseModel):
    batch_enabled: bool
    expiry_enabled: bool
    block_oversell: Optional[bool] = None
    udhaar_overdue_days: Optional[int] = Field(default=None, ge=1, le=365)


class GstSettingsIn(BaseModel):
    enabled: bool
    scheme: Literal["regular", "composition"] = "regular"
    gstin: Optional[str] = None
    prices_include_gst: bool = True

    @field_validator("gstin")
    @classmethod
    def gstin_clean(cls, v):
        return (v or "").strip().upper() or None


class GstPreviewItem(BaseModel):
    product_id: Optional[str] = None
    quantity: float
    price: float
    gst_rate: Optional[float] = None


class GstPreviewIn(BaseModel):
    items: List[GstPreviewItem] = Field(min_length=1, max_length=100)
    discount: float = 0
    customer_id: Optional[str] = None


class BillDetailsIn(BaseModel):
    phone: Optional[str] = None
    address: Optional[str] = None

    @field_validator("phone", "address")
    @classmethod
    def clean(cls, v):
        v = (v or "").strip()
        return v[:200] or None


class SaleIn(BaseModel):
    date: str
    amount: float
    product_id: Optional[str] = None
    quantity: Optional[float] = None
    payment_mode: Literal["cash", "upi", "card", "credit"]
    customer_name: Optional[str] = None
    customer_id: Optional[str] = None
    note: Optional[str] = None

    @field_validator("amount")
    @classmethod
    def amount_positive(cls, v):
        if v is None or v <= 0:
            raise ValueError("Amount must be greater than 0")
        return round(float(v), 2)


class CustomerIn(BaseModel):
    name: str
    phone: Optional[str] = None
    note: Optional[str] = None
    remind_on: Optional[str] = None
    gstin: Optional[str] = None

    @field_validator("gstin")
    @classmethod
    def gstin_ok(cls, v):
        v = (v or "").strip().upper()
        if not v:
            return None
        if not valid_gstin(v):
            raise ValueError("GSTIN is not valid")
        return v

    @field_validator("remind_on")
    @classmethod
    def remind_ok(cls, v):
        v = (v or "").strip()
        if not v:
            return None
        try:
            date.fromisoformat(v)
        except ValueError:
            raise ValueError("Reminder date must be YYYY-MM-DD")
        return v

    @field_validator("name")
    @classmethod
    def name_req(cls, v):
        if not v or not v.strip():
            raise ValueError("Customer name required")
        return v.strip()[:100]

    @field_validator("phone", "note")
    @classmethod
    def clean_opt(cls, v):
        v = (v or "").strip()
        return v[:200] or None


class CreatePaymentIn(BaseModel):
    plan: Literal["basic", "standard", "pro"]
    months: int = 1


class SupplierIn(BaseModel):
    name: str
    phone: Optional[str] = None
    note: Optional[str] = None

    @field_validator("name")
    @classmethod
    def name_req(cls, v):
        if not v or not v.strip():
            raise ValueError("Supplier name required")
        return v.strip()[:100]

    @field_validator("phone", "note")
    @classmethod
    def clean_opt(cls, v):
        v = (v or "").strip()
        return v[:200] or None


class SupplierEntryIn(BaseModel):
    type: Literal["purchase", "payment"]
    date: str
    amount: float
    payment_mode: Literal["cash", "upi", "card"] = "cash"
    note: Optional[str] = None

    @field_validator("amount")
    @classmethod
    def amount_positive(cls, v):
        if v is None or v <= 0:
            raise ValueError("Amount must be greater than 0")
        return round(float(v), 2)


class CustomerPaymentIn(BaseModel):
    date: str
    amount: float
    payment_mode: Literal["cash", "upi", "card"] = "cash"
    note: Optional[str] = None

    @field_validator("amount")
    @classmethod
    def amount_positive(cls, v):
        if v is None or v <= 0:
            raise ValueError("Amount must be greater than 0")
        return round(float(v), 2)


class BillItemIn(BaseModel):
    product_id: Optional[str] = None
    name: str
    unit: Optional[str] = None
    quantity: float
    price: float
    gst_rate: Optional[float] = None
    hsn: Optional[str] = None

    @field_validator("gst_rate")
    @classmethod
    def item_rate_ok(cls, v):
        if v is None:
            return None
        if float(v) not in [float(r) for r in GST_RATES]:
            raise ValueError("GST rate must be one of 0, 0.25, 3, 5, 12, 18, 28")
        return float(v)

    @field_validator("hsn")
    @classmethod
    def item_hsn_ok(cls, v):
        v = (v or "").strip()
        return v if v.isdigit() and 4 <= len(v) <= 8 else None

    @field_validator("name")
    @classmethod
    def name_req(cls, v):
        if not v or not v.strip():
            raise ValueError("Item name required")
        return v.strip()[:120]

    @field_validator("quantity")
    @classmethod
    def qty_positive(cls, v):
        if v is None or v <= 0:
            raise ValueError("Quantity must be greater than 0")
        return float(v)

    @field_validator("price")
    @classmethod
    def price_ok(cls, v):
        if v is None or v < 0:
            raise ValueError("Price cannot be negative")
        return round(float(v), 2)


class BillIn(BaseModel):
    date: str
    items: List[BillItemIn] = Field(min_length=1, max_length=100)
    discount: float = 0
    payment_mode: Literal["cash", "upi", "card", "credit"]
    customer_id: Optional[str] = None
    customer_name: Optional[str] = None
    note: Optional[str] = None

    @field_validator("discount")
    @classmethod
    def discount_ok(cls, v):
        if v is None or v < 0:
            raise ValueError("Discount cannot be negative")
        return round(float(v), 2)


class ExpenseIn(BaseModel):
    date: str
    amount: float
    category: str
    payment_mode: Literal["cash", "upi", "card", "credit"]
    note: Optional[str] = None

    @field_validator("amount")
    @classmethod
    def amount_positive(cls, v):
        if v is None or v <= 0:
            raise ValueError("Amount must be greater than 0")
        return round(float(v), 2)

    @field_validator("category")
    @classmethod
    def cat_not_empty(cls, v):
        if not v or not v.strip():
            raise ValueError("Category required")
        return v.strip()


class ProductIn(BaseModel):
    name: str
    unit: str
    purchase_price: float = 0
    selling_price: float = 0
    quantity: float = 0
    low_stock_level: float = 0
    batch_number: Optional[str] = None
    expiry_date: Optional[str] = None
    barcode: Optional[str] = None
    gst_rate: float = 0
    hsn: Optional[str] = None

    @field_validator("gst_rate")
    @classmethod
    def gst_rate_ok(cls, v):
        if v is None:
            return 0
        if float(v) not in [float(r) for r in GST_RATES]:
            raise ValueError("GST rate must be one of 0, 0.25, 3, 5, 12, 18, 28")
        return float(v)

    @field_validator("hsn")
    @classmethod
    def hsn_ok(cls, v):
        v = (v or "").strip()
        if not v:
            return None
        if not v.isdigit() or not 4 <= len(v) <= 8:
            raise ValueError("HSN/SAC must be 4 to 8 digits")
        return v

    @field_validator("name")
    @classmethod
    def name_req(cls, v):
        if not v or not v.strip():
            raise ValueError("Product name required")
        return v.strip()

    @field_validator("barcode")
    @classmethod
    def barcode_clean(cls, v):
        v = (v or "").strip()
        if not v:
            return None
        if len(v) > 64 or any(ch.isspace() for ch in v):
            raise ValueError("Barcode must be under 64 characters with no spaces")
        return v

    @field_validator("purchase_price", "selling_price", "quantity", "low_stock_level")
    @classmethod
    def non_negative(cls, v):
        if v is not None and v < 0:
            raise ValueError("Values cannot be negative")
        return v


class CategoryIn(BaseModel):
    name: str


class PlanIn(BaseModel):
    plan: Literal["trial", "basic", "standard", "pro"]


class ExtendTrialIn(BaseModel):
    days: int = 7


# ---------------------------------------------------------------------------
# AUTH ROUTES
# ---------------------------------------------------------------------------
# --- helpers ---
SESSION_DAYS = 30
RESET_MINUTES = 15
MAX_LOGIN_FAILS = 5
LOCK_MINUTES = 15
GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"


async def create_session(user_id: str) -> str:
    token = secrets.token_urlsafe(32)
    await db.user_sessions.insert_one({"session_token": token, "user_id": user_id,
                                       "created_at": now_utc(), "expires_at": now_utc() + timedelta(days=SESSION_DAYS)})
    return token


def is_owner_email(email: str) -> bool:
    return (email or "").strip().lower() == OWNER_EMAIL


# --- public info about how people sign in ---
@api_router.get("/auth/config")
async def auth_config():
    return {"methods": ["google"], "firebase": True}


# --- Google sign-in, through Firebase (the only way to sign in) ---
# The app signs in with Firebase, then sends us Firebase's ID token. We check the token with Google
# (Identity Toolkit "lookup"), find or create our own user, and return our normal session token.
GOOGLE_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
DEFAULT_FIREBASE_PROJECT = "dhan-rakhsak"   # public id of your Firebase project (it is inside every app build)
_certs_cache = {"certs": {}, "expires": 0.0}


class FirebaseIn(BaseModel):
    id_token: str
    name: Optional[str] = None


def firebase_project_ids() -> set:
    """Project ids whose tokens we accept: the built-in one, plus FIREBASE_PROJECT_ID if you set it."""
    ids = {DEFAULT_FIREBASE_PROJECT}
    env = (os.environ.get("FIREBASE_PROJECT_ID") or "").strip()
    if env:
        ids.add(env)
    return ids


def firebase_configured() -> bool:
    return True   # nothing has to be set on Render any more; the checks below use Google's public keys


def _b64url(part: str) -> bytes:
    return base64.urlsafe_b64decode((part + "=" * (-len(part) % 4)).encode())


def _der(buf: bytes, pos: int):
    """Reads one DER element: returns (tag, content_start, content_end)."""
    tag, length = buf[pos], buf[pos + 1]
    pos += 2
    if length & 0x80:
        n = length & 0x7F
        length = int.from_bytes(buf[pos:pos + n], "big")
        pos += n
    return tag, pos, pos + length


def _der_children(buf: bytes, start: int, end: int):
    out, pos = [], start
    while pos < end:
        tag, s, e = _der(buf, pos)
        out.append((tag, s, e))
        pos = e
    return out


def rsa_key_from_pem(pem: str):
    """Pulls the RSA public key (n, e) out of a PEM certificate. Pure Python, no extra package."""
    body = "".join(line for line in pem.strip().splitlines() if "CERTIFICATE" not in line)
    der = base64.b64decode(body)
    _, s, e = _der(der, 0)                       # Certificate
    tbs = _der_children(der, s, e)[0]            # tbsCertificate
    kids = _der_children(der, tbs[1], tbs[2])
    idx = 1 if kids[0][0] == 0xA0 else 0         # skip the optional version field
    spki = kids[idx + 5]                         # serial, sigAlg, issuer, validity, subject, then the public key info
    bit = _der_children(der, spki[1], spki[2])[1]
    key_der = der[bit[1] + 1:bit[2]]             # BIT STRING without its "unused bits" byte
    _, ks, ke = _der(key_der, 0)
    ints = _der_children(key_der, ks, ke)
    n = int.from_bytes(key_der[ints[0][1]:ints[0][2]], "big")
    exp = int.from_bytes(key_der[ints[1][1]:ints[1][2]], "big")
    return n, exp


_SHA256_PREFIX = bytes.fromhex("3031300d060960864801650304020105000420")


def rs256_verify(signing_input: bytes, signature: bytes, n: int, e: int) -> bool:
    k = (n.bit_length() + 7) // 8
    if len(signature) != k:
        return False
    em = pow(int.from_bytes(signature, "big"), e, n).to_bytes(k, "big")
    t = _SHA256_PREFIX + hashlib.sha256(signing_input).digest()
    pad = k - len(t) - 3
    if pad < 8:
        return False
    return hmac.compare_digest(em, b"\x00\x01" + b"\xff" * pad + b"\x00" + t)


async def get_google_certs(force: bool = False) -> dict:
    """Google's public signing certificates for Firebase tokens (cached while Google says they are valid)."""
    now = now_utc().timestamp()
    if not force and _certs_cache["certs"] and now < _certs_cache["expires"]:
        return _certs_cache["certs"]
    import httpx
    try:
        async with httpx.AsyncClient(timeout=15) as http:
            r = await http.get(GOOGLE_CERTS_URL)
    except Exception as ex:
        logger.error("Could not reach Google certificates: %s", ex)
        if _certs_cache["certs"]:
            return _certs_cache["certs"]
        raise HTTPException(status_code=503, detail="firebase_certs_unreachable")
    if r.status_code != 200:
        if _certs_cache["certs"]:
            return _certs_cache["certs"]
        raise HTTPException(status_code=503, detail="firebase_certs_unreachable")
    m = re.search(r"max-age=(\d+)", r.headers.get("cache-control", ""))
    _certs_cache["certs"] = r.json()
    _certs_cache["expires"] = now + (int(m.group(1)) if m else 3600)
    return _certs_cache["certs"]


def _reject(code: str, why: str):
    logger.warning("Firebase token rejected (%s): %s", code, why)
    raise HTTPException(status_code=401, detail=code)


async def verify_firebase_token(id_token: str) -> dict:
    parts = (id_token or "").split(".")
    if len(parts) != 3:
        _reject("firebase_token_invalid", "not a JWT")
    try:
        header = jsonlib.loads(_b64url(parts[0]))
        pl = jsonlib.loads(_b64url(parts[1]))
        sig = _b64url(parts[2])
    except Exception:
        _reject("firebase_token_invalid", "unreadable")
    if header.get("alg") != "RS256" or not header.get("kid"):
        _reject("firebase_token_invalid", f"bad header {header.get('alg')}")
    certs = await get_google_certs()
    pem = certs.get(header["kid"])
    if not pem:
        pem = (await get_google_certs(force=True)).get(header["kid"])
    if not pem:
        _reject("firebase_token_invalid", "unknown signing key id")
    try:
        n, e = rsa_key_from_pem(pem)
    except Exception as ex:
        logger.error("Could not read Google certificate: %s", ex)
        raise HTTPException(status_code=503, detail="firebase_certs_unreachable")
    if not rs256_verify(f"{parts[0]}.{parts[1]}".encode(), sig, n, e):
        _reject("firebase_token_invalid", "signature does not match")
    now = int(now_utc().timestamp())
    aud = pl.get("aud")
    if aud not in firebase_project_ids() or pl.get("iss") != f"https://securetoken.google.com/{aud}":
        _reject("firebase_wrong_project", f"token is for project {aud!r}, server accepts {sorted(firebase_project_ids())}")
    if int(pl.get("exp", 0)) <= now:
        _reject("firebase_token_expired", "expired")
    if int(pl.get("iat", 0)) > now + 300 or not pl.get("sub") or len(str(pl["sub"])) > 128:
        _reject("firebase_token_invalid", "bad iat/sub")
    email = (pl.get("email") or "").strip().lower() or None
    return {"uid": pl["sub"], "provider": (pl.get("firebase") or {}).get("sign_in_provider"),
            "email": email, "email_verified": bool(pl.get("email_verified")),
            "phone": pl.get("phone_number"), "name": pl.get("name"), "picture": pl.get("picture")}


@api_router.get("/auth/firebase/check")
async def firebase_check():
    """Open this address in a browser to see whether the server can verify Firebase logins. Reveals no secrets."""
    out = {"projects_accepted": sorted(firebase_project_ids()), "certs_reachable": False, "cert_count": 0, "certs_readable": False}
    try:
        certs = await get_google_certs(force=True)
        out.update(certs_reachable=True, cert_count=len(certs))
        out["certs_readable"] = all(rsa_key_from_pem(p)[0] > 0 for p in certs.values())
    except HTTPException as ex:
        out["error"] = ex.detail
    except Exception as ex:
        out["error"] = f"certificate_parse_failed: {ex}"
    return out


@api_router.post("/auth/firebase")
async def auth_firebase(payload: FirebaseIn):
    """Sign in with Google (through Firebase). Google is the ONLY way in: other Firebase sign-in types are refused."""
    info = await verify_firebase_token(payload.id_token)
    email, verified = info["email"], info["email_verified"]
    if info["provider"] != "google.com" or not email or not verified:
        logger.warning("Refused non-Google sign-in (provider=%s)", info["provider"])
        raise HTTPException(status_code=403, detail="google_only")
    is_owner = is_owner_email(email)

    user = await db.users.find_one({"firebase_uid": info["uid"]}, {"_id": 0})
    if not user:
        user = await db.users.find_one({"email": email}, {"_id": 0})   # same person, e.g. an older Google account
    name = (payload.name or info["name"] or email.split("@")[0])[:80]
    if user:
        upd = {"firebase_uid": info["uid"], "auth_provider": "google.com", "email_verified": True}
        if not user.get("email"):
            upd["email"] = email
        if not user.get("name"):
            upd["name"] = name
        if info["picture"] and not user.get("picture"):
            upd["picture"] = info["picture"]
        if is_owner:
            upd["role"] = "owner"
        await db.users.update_one({"user_id": user["user_id"]}, {"$set": upd})
        user = {**user, **upd}
    else:
        user = {"user_id": new_id("user"), "firebase_uid": info["uid"], "auth_provider": "google.com", "email": email,
                "email_verified": True, "name": name, "picture": info["picture"],
                "role": "owner" if is_owner else "customer", "created_at": now_utc().isoformat()}
        await db.users.insert_one(dict(user))
    await link_staff_membership(user)
    token = await create_session(user["user_id"])
    return {"session_token": token, "user": public_user(user)}


def public_user(user: dict) -> dict:
    return {
        "user_id": user["user_id"], "email": user.get("email"), "phone": user.get("phone"), "name": user.get("name"),
        "picture": user.get("picture"), "role": "owner" if is_owner_user(user) else "customer",
        "is_owner": is_owner_user(user),
    }


@api_router.get("/auth/me")
async def auth_me(user: dict = Depends(get_current_user)):
    return public_user(user)


@api_router.post("/auth/logout")
async def auth_logout(authorization: Optional[str] = Header(None)):
    if authorization and authorization.startswith("Bearer "):
        token = authorization.split(" ", 1)[1].strip()
        await db.user_sessions.delete_one({"session_token": token})
    return {"ok": True}


# ---------------------------------------------------------------------------
# PROFILE / ONBOARDING
# ---------------------------------------------------------------------------
@api_router.get("/profile")
async def get_profile(request: Request, user: dict = Depends(get_current_user)):
    owner = is_owner_user(user)
    real_user = user
    if not owner:
        user = await shop_context(user)
    if owner:
        return {"user": public_user(user), "is_owner": True, "needs_onboarding": False,
                "business": None, "trial": None, "plan": None, "features": None, "plans_config": PLANS}
    business = await get_business(user)
    if not business:
        return {"user": public_user(user), "is_owner": False, "needs_onboarding": True,
                "business": None, "trial": None, "plan": None, "features": None, "plans_config": PLANS,
                "business_types": BUSINESS_TYPES}
    ti = trial_info(business)
    plan = business.get("plan", "trial")
    return {
        "user": public_user(real_user), "is_owner": False, "needs_onboarding": False,
        "staff_role": user.get("staff_role"),
        "business": business, "trial": ti, "plan": plan,
        "features": PLANS[effective_plan(business)],
        "subscription": subscription_info(business),
        "can_edit": can_edit(False, business) and user.get("staff_role") != "viewer",
        "plans_config": PLANS,
        "plan_prices": PLAN_PRICES, "purchasable_plans": PURCHASABLE_PLANS,
        "month_options": list(MONTH_OPTIONS.keys()),
    }


@api_router.post("/onboarding")
async def onboarding(payload: OnboardingIn, user: dict = Depends(get_current_user)):
    if is_owner_user(user):
        raise HTTPException(status_code=403, detail="Owner does not onboard")
    existing = await get_business(user)
    if existing:
        raise HTTPException(status_code=400, detail="Already onboarded")
    medical = payload.type == "medical"
    business = {
        "business_id": new_id("biz"),
        "user_id": user["user_id"],
        "name": payload.name,
        "type": payload.type,
        "language": payload.language if payload.language in ("en", "hi") else "en",
        "plan": "trial",
        "trial_start": now_utc().isoformat(),
        "trial_end": (now_utc() + timedelta(days=TRIAL_DAYS)).isoformat(),
        "settings": {"batch_enabled": medical, "expiry_enabled": medical},
        "custom_categories": [],
        "last_active": now_utc().isoformat(),
        "created_at": now_utc().isoformat(),
    }
    await db.businesses.insert_one(dict(business))
    business.pop("_id", None)
    return business


@api_router.put("/profile/language")
async def set_language(payload: LanguageIn, user: dict = Depends(get_current_user)):
    await db.users.update_one({"user_id": user["user_id"]}, {"$set": {"language": payload.language}})
    if not is_owner_user(user):
        await db.businesses.update_one({"user_id": user["user_id"]},
                                       {"$set": {"language": payload.language}})
    return {"language": payload.language}


@api_router.put("/profile/settings")
async def set_settings(payload: SettingsIn, user: dict = Depends(require_customer)):
    update = {"settings.batch_enabled": payload.batch_enabled,
              "settings.expiry_enabled": payload.expiry_enabled}
    if payload.block_oversell is not None:
        update["settings.block_oversell"] = payload.block_oversell
    if payload.udhaar_overdue_days is not None:
        update["settings.udhaar_overdue_days"] = payload.udhaar_overdue_days
    await db.businesses.update_one({"user_id": user["user_id"]}, {"$set": update})
    return {"batch_enabled": payload.batch_enabled, "expiry_enabled": payload.expiry_enabled,
            "block_oversell": payload.block_oversell}


@api_router.put("/profile/bill-details")
async def set_bill_details(payload: BillDetailsIn, user: dict = Depends(require_customer_edit)):
    await db.businesses.update_one({"user_id": user["user_id"]},
                                   {"$set": {"bill_phone": payload.phone, "bill_address": payload.address}})
    return {"bill_phone": payload.phone, "bill_address": payload.address}


@api_router.get("/payments/status")
async def payments_status(user: dict = Depends(require_customer)):
    """Tells the app whether Razorpay keys are set and in which mode. Never returns secrets."""
    return public_razorpay_status()


# ---------------------------------------------------------------------------
# UDHAAR (customer credit) + STOCK HELPERS
# ---------------------------------------------------------------------------
async def block_oversell_enabled(uid: str) -> bool:
    b = await db.businesses.find_one({"user_id": uid}, {"_id": 0, "settings": 1})
    return bool(((b or {}).get("settings") or {}).get("block_oversell", False))


async def get_customer_or_400(uid: str, customer_id: str) -> dict:
    c = await db.customers.find_one({"id": customer_id, "user_id": uid, "deleted_at": None}, {"_id": 0})
    if not c:
        raise HTTPException(status_code=400, detail="Customer not found")
    return c


async def customer_totals(uid: str) -> dict:
    """{customer_id: {"credit": x, "paid": y}} from live (not deleted) records."""
    sales = await db.sales.find(
        {"user_id": uid, "deleted_at": None, "payment_mode": "credit", "customer_id": {"$ne": None}},
        {"_id": 0, "customer_id": 1, "amount": 1}).to_list(100000)
    pays = await db.customer_payments.find(
        {"user_id": uid, "deleted_at": None}, {"_id": 0, "customer_id": 1, "amount": 1}).to_list(100000)
    out: dict = {}
    for r in sales:
        out.setdefault(r["customer_id"], {"credit": 0.0, "paid": 0.0})["credit"] += r["amount"]
    for r in pays:
        out.setdefault(r["customer_id"], {"credit": 0.0, "paid": 0.0})["paid"] += r["amount"]
    return out


async def udhaar_summary(uid: str) -> dict:
    customers = await db.customers.find({"user_id": uid, "deleted_at": None}, {"_id": 0, "id": 1}).to_list(100000)
    totals = await customer_totals(uid)
    total = 0.0
    n = 0
    for c in customers:
        t = totals.get(c["id"])
        if not t:
            continue
        bal = round(t["credit"] - t["paid"], 2)
        if bal > 0.004:
            total += bal
            n += 1
    return {"udhaar_total": round(total, 2), "udhaar_customers": n}


# ---------------------------------------------------------------------------
# DASHBOARD
# ---------------------------------------------------------------------------
@api_router.get("/dashboard")
async def dashboard(user: dict = Depends(require_customer)):
    uid = user["user_id"]
    today = today_str()
    sales = await db.sales.find({"user_id": uid, "deleted_at": None, "date": today}, {"_id": 0}).to_list(10000)
    expenses = await db.expenses.find({"user_id": uid, "deleted_at": None, "date": today}, {"_id": 0}).to_list(10000)
    total_sales = round(sum(s["amount"] for s in sales), 2)
    total_expenses = round(sum(e["amount"] for e in expenses), 2)

    # recent 5 entries (sales + expenses merged)
    recent_sales = await db.sales.find({"user_id": uid, "deleted_at": None}, {"_id": 0}).sort("created_at", -1).to_list(5)
    recent_expenses = await db.expenses.find({"user_id": uid, "deleted_at": None}, {"_id": 0}).sort("created_at", -1).to_list(5)
    merged = [{**s, "kind": "sale"} for s in recent_sales] + [{**e, "kind": "expense"} for e in recent_expenses]
    merged.sort(key=lambda x: x.get("created_at", ""), reverse=True)

    alerts = await product_alerts_for(uid)
    await maybe_auto_backup(uid, await get_business(user))
    udhaar = await udhaar_summary(uid)
    return {
        **udhaar,
        "date": today,
        "today_sales": total_sales,
        "today_expenses": total_expenses,
        "today_profit": round(total_sales - total_expenses, 2),
        "recent": merged[:5],
        "low_stock": alerts["low_stock"],
        "expiring": alerts["expiring"],
        "expired": alerts["expired"],
    }


# ---------------------------------------------------------------------------
# SALES
# ---------------------------------------------------------------------------
@api_router.get("/sales")
async def list_sales(user: dict = Depends(require_customer),
                     filter: str = Query("today"), frm: Optional[str] = Query(None, alias="from"),
                     to: Optional[str] = Query(None)):
    start, end = resolve_range(filter, frm, to)
    rows = await db.sales.find(
        {"user_id": user["user_id"], "deleted_at": None, "date": {"$gte": start, "$lte": end}},
        {"_id": 0}).sort("date", -1).to_list(10000)
    rows.sort(key=lambda x: (x.get("date", ""), x.get("created_at", "")), reverse=True)
    total = round(sum(r["amount"] for r in rows), 2)
    return {"items": rows, "total": total, "count": len(rows)}


@api_router.post("/sales")
async def create_sale(payload: SaleIn, user: dict = Depends(require_customer_edit)):
    uid = user["user_id"]
    data = payload.model_dump()
    if payload.payment_mode == "credit":
        await assert_feature(user, "udhaar")
    if payload.payment_mode == "credit" and not payload.customer_id:
        raise HTTPException(status_code=400, detail="customer_required")
    if payload.customer_id:
        customer = await get_customer_or_400(uid, payload.customer_id)
        data["customer_name"] = customer["name"]
    doc = {"id": new_id("sale"), "user_id": uid, **data,
           "product_name": None, "created_at": now_utc().isoformat(), "deleted_at": None}
    if payload.product_id:
        product = await db.products.find_one({"id": payload.product_id, "user_id": uid, "deleted_at": None}, {"_id": 0})
        if not product:
            raise HTTPException(status_code=400, detail="Product not found")
        qty = payload.quantity or 0
        if qty > 0 and qty > product.get("quantity", 0) and await block_oversell_enabled(uid):
            raise HTTPException(status_code=400, detail="insufficient_stock")
        doc["product_name"] = product["name"]
        if qty > 0:
            await db.products.update_one({"id": payload.product_id, "user_id": uid},
                                         {"$inc": {"quantity": -qty}})
    await db.sales.insert_one(dict(doc))
    await touch_active(uid)
    doc.pop("_id", None)
    return doc


@api_router.put("/sales/{sale_id}")
async def update_sale(sale_id: str, payload: SaleIn, user: dict = Depends(require_customer_edit)):
    uid = user["user_id"]
    existing = await db.sales.find_one({"id": sale_id, "user_id": uid, "deleted_at": None}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Sale not found")
    if existing.get("bill_id"):
        raise HTTPException(status_code=400, detail="bill_sale_locked")
    update = payload.model_dump()
    if payload.payment_mode == "credit":
        await assert_feature(user, "udhaar")
    if payload.payment_mode == "credit" and not payload.customer_id:
        raise HTTPException(status_code=400, detail="customer_required")
    if payload.customer_id:
        customer = await get_customer_or_400(uid, payload.customer_id)
        update["customer_name"] = customer["name"]
    update["product_name"] = None
    product = None
    if payload.product_id:
        product = await db.products.find_one({"id": payload.product_id, "user_id": uid, "deleted_at": None}, {"_id": 0})
        if not product:
            raise HTTPException(status_code=400, detail="Product not found")
        update["product_name"] = product["name"]
        if payload.quantity and await block_oversell_enabled(uid):
            available = product.get("quantity", 0)
            if existing.get("product_id") == payload.product_id:
                available += existing.get("quantity") or 0
            if payload.quantity > available:
                raise HTTPException(status_code=400, detail="insufficient_stock")
    # all checks passed: now move stock
    if existing.get("product_id") and existing.get("quantity"):
        await db.products.update_one({"id": existing["product_id"], "user_id": uid},
                                     {"$inc": {"quantity": existing["quantity"]}})
    if product and payload.quantity:
        await db.products.update_one({"id": payload.product_id, "user_id": uid},
                                     {"$inc": {"quantity": -payload.quantity}})
    await db.sales.update_one({"id": sale_id, "user_id": uid}, {"$set": update})
    await touch_active(uid)
    return {**existing, **update}


@api_router.delete("/sales/{sale_id}")
async def delete_sale(sale_id: str, user: dict = Depends(require_customer_edit)):
    uid = user["user_id"]
    existing = await db.sales.find_one({"id": sale_id, "user_id": uid, "deleted_at": None}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Sale not found")
    if existing.get("bill_id"):
        await delete_bill_and_restore(uid, existing["bill_id"])
        return {"ok": True}
    if existing.get("product_id") and existing.get("quantity"):
        await db.products.update_one({"id": existing["product_id"], "user_id": uid},
                                     {"$inc": {"quantity": existing["quantity"]}})
    await db.sales.update_one({"id": sale_id, "user_id": uid}, {"$set": {"deleted_at": now_utc().isoformat()}})
    return {"ok": True}


# ---------------------------------------------------------------------------
# EXPENSES
# ---------------------------------------------------------------------------
@api_router.get("/expenses")
async def list_expenses(user: dict = Depends(require_customer),
                        filter: str = Query("today"), frm: Optional[str] = Query(None, alias="from"),
                        to: Optional[str] = Query(None)):
    start, end = resolve_range(filter, frm, to)
    rows = await db.expenses.find(
        {"user_id": user["user_id"], "deleted_at": None, "date": {"$gte": start, "$lte": end}},
        {"_id": 0}).to_list(10000)
    rows.sort(key=lambda x: (x.get("date", ""), x.get("created_at", "")), reverse=True)
    total = round(sum(r["amount"] for r in rows), 2)
    return {"items": rows, "total": total, "count": len(rows)}


@api_router.post("/expenses")
async def create_expense(payload: ExpenseIn, user: dict = Depends(require_customer_edit)):
    uid = user["user_id"]
    doc = {"id": new_id("exp"), "user_id": uid, **payload.model_dump(),
           "created_at": now_utc().isoformat(), "deleted_at": None}
    await db.expenses.insert_one(dict(doc))
    await touch_active(uid)
    doc.pop("_id", None)
    return doc


@api_router.put("/expenses/{expense_id}")
async def update_expense(expense_id: str, payload: ExpenseIn, user: dict = Depends(require_customer_edit)):
    uid = user["user_id"]
    existing = await db.expenses.find_one({"id": expense_id, "user_id": uid, "deleted_at": None}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Expense not found")
    await db.expenses.update_one({"id": expense_id, "user_id": uid}, {"$set": payload.model_dump()})
    await touch_active(uid)
    return {**existing, **payload.model_dump()}


@api_router.delete("/expenses/{expense_id}")
async def delete_expense(expense_id: str, user: dict = Depends(require_customer_edit)):
    uid = user["user_id"]
    res = await db.expenses.update_one({"id": expense_id, "user_id": uid, "deleted_at": None},
                                       {"$set": {"deleted_at": now_utc().isoformat()}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Expense not found")
    return {"ok": True}


@api_router.get("/categories")
async def list_categories(user: dict = Depends(require_customer)):
    business = await get_business(user)
    custom = business.get("custom_categories", []) if business else []
    return {"default": DEFAULT_EXPENSE_CATEGORIES, "custom": custom}


@api_router.post("/categories")
async def add_category(payload: CategoryIn, user: dict = Depends(require_customer_edit)):
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Category name required")
    await db.businesses.update_one({"user_id": user["user_id"]},
                                   {"$addToSet": {"custom_categories": name}})
    business = await get_business(user)
    return {"custom": business.get("custom_categories", [])}


# ---------------------------------------------------------------------------
# PRODUCTS / INVENTORY
# ---------------------------------------------------------------------------
async def product_alerts_for(uid: str) -> dict:
    products = await db.products.find({"user_id": uid, "deleted_at": None}, {"_id": 0}).to_list(10000)
    low = [p for p in products if p.get("quantity", 0) <= p.get("low_stock_level", 0)]
    today = now_utc().date()
    soon = today + timedelta(days=30)
    expiring, expired = [], []
    for p in products:
        exp = p.get("expiry_date")
        if not exp:
            continue
        try:
            d = date.fromisoformat(exp)
        except ValueError:
            continue
        if d < today:
            expired.append(p)
        elif d <= soon:
            expiring.append(p)
    return {"low_stock": low, "expiring": expiring, "expired": expired}


@api_router.get("/products")
async def list_products(user: dict = Depends(require_customer), search: Optional[str] = Query(None)):
    q = {"user_id": user["user_id"], "deleted_at": None}
    rows = await db.products.find(q, {"_id": 0}).to_list(10000)
    if search:
        s = search.lower()
        rows = [r for r in rows if s in r.get("name", "").lower() or s in (r.get("barcode") or "").lower()]
    rows.sort(key=lambda x: x.get("name", "").lower())
    limit = PLANS[effective_plan(await get_business(user))]["max_products"]
    return {"items": rows, "count": len(rows), "limit": limit}


@api_router.get("/products/by-barcode/{code}")
async def product_by_barcode(code: str, user: dict = Depends(require_feature("barcode"))):
    row = await db.products.find_one({"user_id": user["user_id"], "deleted_at": None, "barcode": code.strip()}, {"_id": 0})
    if not row:
        raise HTTPException(status_code=404, detail="Product not found")
    return row


@api_router.get("/products/alerts")
async def product_alerts(user: dict = Depends(require_customer)):
    return await product_alerts_for(user["user_id"])


@api_router.post("/products")
async def create_product(payload: ProductIn, user: dict = Depends(require_customer_edit)):
    uid = user["user_id"]
    business = await get_business(user)
    plan = business.get("plan", "trial")
    limit = PLANS[effective_plan(business)]["max_products"]
    count = await db.products.count_documents({"user_id": uid, "deleted_at": None})
    if count >= limit:
        raise HTTPException(status_code=403, detail=f"product_limit:{limit}")
    if payload.barcode and await db.products.find_one(
            {"user_id": uid, "deleted_at": None, "barcode": payload.barcode}, {"_id": 0, "id": 1}):
        raise HTTPException(status_code=400, detail="barcode_exists")
    doc = {"id": new_id("prod"), "user_id": uid, **payload.model_dump(),
           "created_at": now_utc().isoformat(), "deleted_at": None}
    await db.products.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc


@api_router.put("/products/{product_id}")
async def update_product(product_id: str, payload: ProductIn, user: dict = Depends(require_customer_edit)):
    uid = user["user_id"]
    existing = await db.products.find_one({"id": product_id, "user_id": uid, "deleted_at": None}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Product not found")
    if payload.barcode and await db.products.find_one(
            {"user_id": uid, "deleted_at": None, "barcode": payload.barcode, "id": {"$ne": product_id}}, {"_id": 0, "id": 1}):
        raise HTTPException(status_code=400, detail="barcode_exists")
    await db.products.update_one({"id": product_id, "user_id": uid}, {"$set": payload.model_dump()})
    return {**existing, **payload.model_dump()}


@api_router.delete("/products/{product_id}")
async def delete_product(product_id: str, user: dict = Depends(require_customer_edit)):
    uid = user["user_id"]
    res = await db.products.update_one({"id": product_id, "user_id": uid, "deleted_at": None},
                                       {"$set": {"deleted_at": now_utc().isoformat()}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Product not found")
    return {"ok": True}


# ---------------------------------------------------------------------------
# REPORTS
# ---------------------------------------------------------------------------
@api_router.get("/reports")
async def reports(user: dict = Depends(require_customer),
                  filter: str = Query("month"), frm: Optional[str] = Query(None, alias="from"),
                  to: Optional[str] = Query(None)):
    uid = user["user_id"]
    start, end = resolve_range(filter, frm, to)
    sales = await db.sales.find({"user_id": uid, "deleted_at": None, "date": {"$gte": start, "$lte": end}}, {"_id": 0}).to_list(100000)
    expenses = await db.expenses.find({"user_id": uid, "deleted_at": None, "date": {"$gte": start, "$lte": end}}, {"_id": 0}).to_list(100000)
    total_sales = round(sum(s["amount"] for s in sales), 2)
    total_expenses = round(sum(e["amount"] for e in expenses), 2)
    net = round(total_sales - total_expenses, 2)
    margin = round((net / total_sales * 100), 1) if total_sales > 0 else 0.0

    # time series by date
    by_date: dict = {}
    for s in sales:
        by_date.setdefault(s["date"], {"sales": 0.0, "expenses": 0.0})["sales"] += s["amount"]
    for e in expenses:
        by_date.setdefault(e["date"], {"sales": 0.0, "expenses": 0.0})["expenses"] += e["amount"]
    timeseries = [{"date": d, "sales": round(v["sales"], 2), "expenses": round(v["expenses"], 2)}
                  for d, v in sorted(by_date.items())]

    # expense by category
    cat: dict = {}
    for e in expenses:
        cat[e["category"]] = cat.get(e["category"], 0.0) + e["amount"]
    category_breakdown = [{"category": k, "amount": round(v, 2)} for k, v in
                          sorted(cat.items(), key=lambda x: x[1], reverse=True)]

    return {
        "total_sales": total_sales, "total_expenses": total_expenses,
        "net_profit": net, "margin": margin,
        "timeseries": timeseries, "category_breakdown": category_breakdown,
        "range": {"from": start, "to": end},
    }


# ---------------------------------------------------------------------------
# EXPORT CSV
# ---------------------------------------------------------------------------
def rows_to_csv(headers: list, rows: list) -> str:
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(headers)
    for r in rows:
        w.writerow(r)
    return out.getvalue()


@api_router.get("/export", response_class=PlainTextResponse)
async def export_data(kind: str = Query("sales"), user: dict = Depends(require_customer)):
    uid = user["user_id"]
    if kind == "sales":
        rows = await db.sales.find({"user_id": uid, "deleted_at": None}, {"_id": 0}).to_list(100000)
        data = [[r["date"], r["amount"], r.get("product_name") or "", r.get("quantity") or "",
                 r["payment_mode"], r.get("customer_name") or "", r.get("note") or ""] for r in rows]
        return rows_to_csv(["Date", "Amount", "Product", "Quantity", "Payment", "Customer", "Note"], data)
    if kind == "expenses":
        rows = await db.expenses.find({"user_id": uid, "deleted_at": None}, {"_id": 0}).to_list(100000)
        data = [[r["date"], r["amount"], r["category"], r["payment_mode"], r.get("note") or ""] for r in rows]
        return rows_to_csv(["Date", "Amount", "Category", "Payment", "Note"], data)
    if kind == "inventory":
        rows = await db.products.find({"user_id": uid, "deleted_at": None}, {"_id": 0}).to_list(100000)
        data = [[r["name"], r["unit"], r.get("purchase_price", 0), r.get("selling_price", 0),
                 r.get("quantity", 0), r.get("low_stock_level", 0),
                 r.get("batch_number") or "", r.get("expiry_date") or "", r.get("barcode") or ""] for r in rows]
        return rows_to_csv(["Name", "Unit", "PurchasePrice", "SellingPrice", "Quantity",
                            "LowStockLevel", "Batch", "Expiry", "Barcode"], data)
    if kind == "customers":
        rows = await db.customers.find({"user_id": uid, "deleted_at": None}, {"_id": 0}).to_list(100000)
        totals = await customer_totals(uid)
        data = []
        for r in rows:
            t = totals.get(r["id"], {"credit": 0.0, "paid": 0.0})
            data.append([r["name"], r.get("phone") or "", round(t["credit"], 2), round(t["paid"], 2),
                         round(t["credit"] - t["paid"], 2)])
        return rows_to_csv(["Name", "Phone", "TotalCredit", "TotalReceived", "Pending"], data)
    raise HTTPException(status_code=400, detail="Invalid export kind")


# ---------------------------------------------------------------------------
# DEMO DATA
# ---------------------------------------------------------------------------
@api_router.post("/demo/load")
async def load_demo(user: dict = Depends(require_customer_edit)):
    uid = user["user_id"]
    now = now_utc()
    prods = [
        {"name": "Parle-G Biscuit", "unit": "box", "purchase_price": 80, "selling_price": 100, "quantity": 40, "low_stock_level": 10},
        {"name": "Tata Salt 1kg", "unit": "pcs", "purchase_price": 22, "selling_price": 28, "quantity": 6, "low_stock_level": 10},
        {"name": "Amul Milk 500ml", "unit": "pcs", "purchase_price": 27, "selling_price": 30, "quantity": 15, "low_stock_level": 5,
         "expiry_date": (now + timedelta(days=5)).date().isoformat(), "batch_number": "B1203"},
        {"name": "Cooking Oil 1L", "unit": "litre", "purchase_price": 140, "selling_price": 160, "quantity": 3, "low_stock_level": 5},
    ]
    product_ids = []
    for p in prods:
        doc = {"id": new_id("prod"), "user_id": uid, "name": p["name"], "unit": p["unit"],
               "purchase_price": p["purchase_price"], "selling_price": p["selling_price"],
               "quantity": p["quantity"], "low_stock_level": p["low_stock_level"],
               "batch_number": p.get("batch_number"), "expiry_date": p.get("expiry_date"),
               "created_at": now.isoformat(), "deleted_at": None, "demo": True}
        await db.products.insert_one(dict(doc))
        product_ids.append((doc["id"], doc["name"]))

    modes = ["cash", "upi", "card", "credit"]
    for i in range(12):
        d = (now - timedelta(days=i % 7)).date().isoformat()
        pid, pname = product_ids[i % len(product_ids)]
        await db.sales.insert_one({"id": new_id("sale"), "user_id": uid, "date": d,
                                   "amount": round(100 + (i * 37) % 500, 2), "product_id": pid,
                                   "product_name": pname, "quantity": (i % 3) + 1,
                                   "payment_mode": modes[i % 4], "customer_name": None, "note": None,
                                   "created_at": (now - timedelta(minutes=i)).isoformat(),
                                   "deleted_at": None, "demo": True})
    cats = ["rent", "salary", "electricity", "transport", "purchase_of_goods"]
    for i in range(8):
        d = (now - timedelta(days=i % 7)).date().isoformat()
        await db.expenses.insert_one({"id": new_id("exp"), "user_id": uid, "date": d,
                                      "amount": round(200 + (i * 53) % 800, 2), "category": cats[i % len(cats)],
                                      "payment_mode": modes[i % 4], "note": None,
                                      "created_at": (now - timedelta(minutes=i)).isoformat(),
                                      "deleted_at": None, "demo": True})
    await touch_active(uid)
    return {"ok": True}


@api_router.post("/demo/clear")
async def clear_demo(user: dict = Depends(require_customer_edit)):
    uid = user["user_id"]
    await db.sales.update_many({"user_id": uid, "demo": True}, {"$set": {"deleted_at": now_utc().isoformat()}})
    await db.expenses.update_many({"user_id": uid, "demo": True}, {"$set": {"deleted_at": now_utc().isoformat()}})
    await db.products.update_many({"user_id": uid, "demo": True}, {"$set": {"deleted_at": now_utc().isoformat()}})
    return {"ok": True}


# ---------------------------------------------------------------------------
# CUSTOMERS + UDHAAR LEDGER
# ---------------------------------------------------------------------------
async def customer_balance(uid: str, customer_id: str) -> dict:
    t = (await customer_totals(uid)).get(customer_id, {"credit": 0.0, "paid": 0.0})
    return {"credit_total": round(t["credit"], 2), "paid_total": round(t["paid"], 2),
            "balance": round(t["credit"] - t["paid"], 2)}


@api_router.get("/customers")
async def list_customers(user: dict = Depends(require_feature("udhaar"))):
    uid = user["user_id"]
    rows = await db.customers.find({"user_id": uid, "deleted_at": None}, {"_id": 0}).to_list(10000)
    totals = await customer_totals(uid)
    aging = await udhaar_aging(uid)
    owed = 0.0
    for r in rows:
        r["oldest_days"] = (aging.get(r["id"]) or {}).get("oldest_days")
        t = totals.get(r["id"], {"credit": 0.0, "paid": 0.0})
        r["credit_total"] = round(t["credit"], 2)
        r["paid_total"] = round(t["paid"], 2)
        r["balance"] = round(t["credit"] - t["paid"], 2)
        if r["balance"] > 0:
            owed += r["balance"]
    rows.sort(key=lambda r: (-r["balance"], r["name"].lower()))
    return {"items": rows, "count": len(rows), "total_outstanding": round(owed, 2)}


@api_router.post("/customers")
async def create_customer(payload: CustomerIn, user: dict = Depends(require_feature_edit("udhaar"))):
    uid = user["user_id"]
    dup = await db.customers.find_one(
        {"user_id": uid, "deleted_at": None, "name_lower": payload.name.lower(), "phone": payload.phone}, {"_id": 0})
    if dup:
        raise HTTPException(status_code=400, detail="customer_exists")
    doc = {"id": new_id("cust"), "user_id": uid, "name": payload.name, "name_lower": payload.name.lower(),
           "phone": payload.phone, "note": payload.note, "remind_on": payload.remind_on,
           "gstin": payload.gstin, "created_at": now_utc().isoformat(), "deleted_at": None}
    await db.customers.insert_one(dict(doc))
    await touch_active(uid)
    doc.pop("_id", None)
    doc.pop("name_lower", None)
    return {**doc, "credit_total": 0, "paid_total": 0, "balance": 0}


@api_router.put("/customers/{customer_id}")
async def update_customer(customer_id: str, payload: CustomerIn, user: dict = Depends(require_feature_edit("udhaar"))):
    uid = user["user_id"]
    existing = await db.customers.find_one({"id": customer_id, "user_id": uid, "deleted_at": None}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Customer not found")
    upd = {"name": payload.name, "name_lower": payload.name.lower(), "phone": payload.phone, "note": payload.note,
           "remind_on": payload.remind_on, "gstin": payload.gstin}
    await db.customers.update_one({"id": customer_id, "user_id": uid}, {"$set": upd})
    # keep old records readable under the new name
    await db.sales.update_many({"user_id": uid, "customer_id": customer_id}, {"$set": {"customer_name": payload.name}})
    await db.bills.update_many({"user_id": uid, "customer_id": customer_id}, {"$set": {"customer_name": payload.name}})
    upd.pop("name_lower")
    return {**existing, **upd}


@api_router.delete("/customers/{customer_id}")
async def delete_customer(customer_id: str, user: dict = Depends(require_feature_edit("udhaar"))):
    uid = user["user_id"]
    existing = await db.customers.find_one({"id": customer_id, "user_id": uid, "deleted_at": None}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Customer not found")
    bal = await customer_balance(uid, customer_id)
    if abs(bal["balance"]) > 0.004:
        raise HTTPException(status_code=400, detail="customer_has_balance")
    await db.customers.update_one({"id": customer_id, "user_id": uid}, {"$set": {"deleted_at": now_utc().isoformat()}})
    return {"ok": True}


@api_router.get("/customers/{customer_id}/ledger")
async def customer_ledger(customer_id: str, user: dict = Depends(require_feature("udhaar"))):
    uid = user["user_id"]
    customer = await db.customers.find_one({"id": customer_id, "user_id": uid, "deleted_at": None},
                                           {"_id": 0, "name_lower": 0})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")
    sales = await db.sales.find({"user_id": uid, "deleted_at": None, "payment_mode": "credit",
                                 "customer_id": customer_id}, {"_id": 0}).to_list(100000)
    pays = await db.customer_payments.find({"user_id": uid, "deleted_at": None,
                                            "customer_id": customer_id}, {"_id": 0}).to_list(100000)
    entries = [{"type": "sale", "id": r["id"], "date": r["date"], "amount": r["amount"],
                "bill_id": r.get("bill_id"), "bill_no": r.get("bill_no"),
                "note": r.get("note"), "created_at": r.get("created_at", "")} for r in sales]
    entries += [{"type": "payment", "id": r["id"], "date": r["date"], "amount": r["amount"],
                 "payment_mode": r.get("payment_mode"), "note": r.get("note"),
                 "created_at": r.get("created_at", "")} for r in pays]
    entries.sort(key=lambda e: (e["date"], e["created_at"]))
    running = 0.0
    for e in entries:
        running += e["amount"] if e["type"] == "sale" else -e["amount"]
        e["running_balance"] = round(running, 2)
    entries.reverse()  # newest first
    bal = await customer_balance(uid, customer_id)
    age = (await udhaar_aging(uid)).get(customer_id) or {}
    return {"customer": customer, **bal, "oldest_days": age.get("oldest_days"), "entries": entries}


@api_router.post("/customers/{customer_id}/payments")
async def receive_payment(customer_id: str, payload: CustomerPaymentIn,
                          user: dict = Depends(require_feature_edit("udhaar"))):
    uid = user["user_id"]
    customer = await get_customer_or_400(uid, customer_id)
    bal = await customer_balance(uid, customer_id)
    if payload.amount > bal["balance"] + 0.004:
        raise HTTPException(status_code=400, detail="exceeds_balance")
    doc = {"id": new_id("cpay"), "user_id": uid, "customer_id": customer_id, "customer_name": customer["name"],
           "date": payload.date, "amount": payload.amount, "payment_mode": payload.payment_mode,
           "note": payload.note, "created_at": now_utc().isoformat(), "deleted_at": None}
    await db.customer_payments.insert_one(dict(doc))
    await touch_active(uid)
    doc.pop("_id", None)
    return {**doc, "balance": round(bal["balance"] - payload.amount, 2)}


@api_router.delete("/customer-payments/{payment_id}")
async def delete_customer_payment(payment_id: str, user: dict = Depends(require_feature_edit("udhaar"))):
    uid = user["user_id"]
    existing = await db.customer_payments.find_one({"id": payment_id, "user_id": uid, "deleted_at": None}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Payment not found")
    await db.customer_payments.update_one({"id": payment_id, "user_id": uid},
                                          {"$set": {"deleted_at": now_utc().isoformat()}})
    return {"ok": True}


# ---------------------------------------------------------------------------
# BILLS (multi-item invoices). Each bill also writes one row in `sales`, so the
# dashboard, reports, CSV export and udhaar ledger keep working unchanged.
# ---------------------------------------------------------------------------
async def next_bill_no(uid: str) -> str:
    doc = await db.counters.find_one_and_update(
        {"_id": f"bill:{uid}"}, {"$inc": {"seq": 1}}, upsert=True, return_document=ReturnDocument.AFTER)
    return f"INV-{doc['seq']:04d}"


async def delete_bill_and_restore(uid: str, bill_id: str):
    bill = await db.bills.find_one({"id": bill_id, "user_id": uid, "deleted_at": None}, {"_id": 0})
    if not bill:
        raise HTTPException(status_code=404, detail="Bill not found")
    if bill.get("cancelled"):
        raise HTTPException(status_code=400, detail="already_cancelled")
    if bill.get("gst"):
        # a tax invoice must stay on record: it is cancelled, never erased
        raise HTTPException(status_code=400, detail="gst_bill_use_cancel")
    await _reverse_bill(uid, bill)
    await db.bills.update_one({"id": bill_id, "user_id": uid}, {"$set": {"deleted_at": now_utc().isoformat()}})


async def _reverse_bill(uid: str, bill: dict):
    """Puts the stock back and removes the bill's sale (so dashboards and udhaar no longer count it)."""
    for it in bill.get("items", []):
        if it.get("product_id") and it.get("quantity"):
            await db.products.update_one({"id": it["product_id"], "user_id": uid}, {"$inc": {"quantity": it["quantity"]}})
    await db.sales.update_one({"id": bill.get("sale_id"), "user_id": uid}, {"$set": {"deleted_at": now_utc().isoformat()}})


class CancelIn(BaseModel):
    reason: Optional[str] = None

    @field_validator("reason")
    @classmethod
    def reason_ok(cls, v):
        return (v or "").strip()[:200] or None


@api_router.post("/bills/{bill_id}/cancel")
async def cancel_bill(bill_id: str, payload: CancelIn, user: dict = Depends(require_feature_edit("bills"))):
    """Cancelling keeps the invoice (and its number) on record but removes its effect on sales, stock and udhaar."""
    uid = user["user_id"]
    bill = await db.bills.find_one({"id": bill_id, "user_id": uid, "deleted_at": None}, {"_id": 0})
    if not bill:
        raise HTTPException(status_code=404, detail="Bill not found")
    if bill.get("cancelled"):
        raise HTTPException(status_code=400, detail="already_cancelled")
    await _reverse_bill(uid, bill)
    upd = {"cancelled": True, "cancelled_at": now_utc().isoformat(), "cancel_reason": payload.reason}
    await db.bills.update_one({"id": bill_id, "user_id": uid}, {"$set": upd})
    return {**bill, **upd}


@api_router.post("/bills")
async def create_bill(payload: BillIn, user: dict = Depends(require_feature_edit("bills"))):
    uid = user["user_id"]
    if payload.payment_mode == "credit" and not payload.customer_id:
        raise HTTPException(status_code=400, detail="customer_required")
    customer = await get_customer_or_400(uid, payload.customer_id) if payload.customer_id else None

    items, need, products = [], {}, {}
    for it in payload.items:
        product = None
        if it.product_id:
            product = products.get(it.product_id) or await db.products.find_one(
                {"id": it.product_id, "user_id": uid, "deleted_at": None}, {"_id": 0})
            if not product:
                raise HTTPException(status_code=400, detail="Product not found")
            products[it.product_id] = product
            need[it.product_id] = need.get(it.product_id, 0) + it.quantity
        items.append({"product_id": it.product_id, "name": it.name,
                      "unit": it.unit or (product or {}).get("unit"),
                      "quantity": it.quantity, "price": it.price,
                      "amount": round(it.quantity * it.price, 2),
                      # a stocked product always uses ITS tax rate; a typed-in item uses the rate given
                      "gst_rate": float((product or {}).get("gst_rate", 0) if product else (it.gst_rate or 0)),
                      "hsn": (product or {}).get("hsn") if product else it.hsn})

    if await block_oversell_enabled(uid):
        for pid, q in need.items():
            if q > products[pid].get("quantity", 0):
                raise HTTPException(status_code=400, detail="insufficient_stock")

    subtotal = round(sum(i["amount"] for i in items), 2)
    if payload.discount > subtotal:
        raise HTTPException(status_code=400, detail="discount_too_high")
    biz = await get_business(user) or {}
    ctx = gst_context(biz, customer)
    gst_block, invoice_type = None, "simple"
    if ctx["on"]:
        calc = compute_gst(items, payload.discount, ctx["inclusive"], ctx["scheme"], ctx["inter_state"])
        for it, ln in zip(items, calc["lines"]):
            it.update(amount=ln["gross"], taxable=ln["taxable"], cgst=ln["cgst"], sgst=ln["sgst"], igst=ln["igst"], line_total=ln["total"])
        subtotal = calc["subtotal"]
        total = calc["totals"]["total"]
        invoice_type = "bill_of_supply" if ctx["scheme"] == "composition" else "tax_invoice"
        gst_block = {"scheme": ctx["scheme"], "inclusive": ctx["inclusive"], "inter_state": ctx["inter_state"],
                     "place_of_supply": ctx["place_of_supply"], "taxable": calc["totals"]["taxable"],
                     "cgst": calc["totals"]["cgst"], "sgst": calc["totals"]["sgst"], "igst": calc["totals"]["igst"],
                     "total_tax": calc["total_tax"]}
    else:
        total = round(subtotal - payload.discount, 2)
    if total <= 0:
        raise HTTPException(status_code=400, detail="Total must be greater than 0")

    # all checks passed: now change stock and save
    for pid, q in need.items():
        await db.products.update_one({"id": pid, "user_id": uid}, {"$inc": {"quantity": -q}})
    bill_no = await next_bill_no(uid)
    bill_id, sale_id, ts = new_id("bill"), new_id("sale"), now_utc().isoformat()
    cust_name = customer["name"] if customer else ((payload.customer_name or "").strip() or None)
    bill = {"id": bill_id, "user_id": uid, "bill_no": bill_no, "date": payload.date, "items": items,
            "subtotal": subtotal, "discount": payload.discount, "total": total,
            "payment_mode": payload.payment_mode, "customer_id": payload.customer_id,
            "customer_name": cust_name, "note": payload.note, "sale_id": sale_id,
            "invoice_type": invoice_type, "total_words": amount_in_words(total),
            "customer_gstin": (customer or {}).get("gstin"), "business_gstin": ctx["gstin"] if ctx["on"] else None,
            "created_at": ts, "deleted_at": None}
    if gst_block:
        bill["gst"] = gst_block
    sale = {"id": sale_id, "user_id": uid, "date": payload.date, "amount": total, "product_id": None,
            "quantity": None, "product_name": None, "payment_mode": payload.payment_mode,
            "customer_id": payload.customer_id, "customer_name": cust_name, "note": payload.note,
            "bill_id": bill_id, "bill_no": bill_no, "created_at": ts, "deleted_at": None}
    await db.bills.insert_one(dict(bill))
    await db.sales.insert_one(dict(sale))
    await touch_active(uid)
    return bill


@api_router.get("/bills/{bill_id}")
async def get_bill(bill_id: str, user: dict = Depends(require_feature("bills"))):
    uid = user["user_id"]
    bill = await db.bills.find_one({"id": bill_id, "user_id": uid, "deleted_at": None}, {"_id": 0})
    if not bill:
        raise HTTPException(status_code=404, detail="Bill not found")
    biz = await get_business(user) or {}
    return {"bill": bill, "business": {"name": biz.get("name"), "phone": biz.get("bill_phone"),
                                       "address": biz.get("bill_address"), "language": biz.get("language", "en"),
                                       "gstin": (biz.get("gst") or {}).get("gstin") if (biz.get("gst") or {}).get("enabled") else None,
                                       "state": GST_STATES.get(gstin_state((biz.get("gst") or {}).get("gstin")) or "")},
            "place_of_supply_name": GST_STATES.get(((bill.get("gst") or {}).get("place_of_supply")) or "")}


@api_router.delete("/bills/{bill_id}")
async def delete_bill(bill_id: str, user: dict = Depends(require_feature_edit("bills"))):
    await delete_bill_and_restore(user["user_id"], bill_id)
    return {"ok": True}


# ---------------------------------------------------------------------------
# UDHAAR AGEING, SUPPLIER DUES, CASH FLOW, MONTHLY REPORT, ALERTS  (Stage 2)
# ---------------------------------------------------------------------------
MODES = ["cash", "upi", "card"]


async def udhaar_overdue_days(uid: str) -> int:
    b = await db.businesses.find_one({"user_id": uid}, {"_id": 0, "settings": 1})
    return int(((b or {}).get("settings") or {}).get("udhaar_overdue_days", 7) or 7)


async def udhaar_aging(uid: str, as_of: Optional[str] = None) -> dict:
    """Per customer: pending balance, age of the oldest unpaid credit sale, and age buckets.
    Payments are matched against the oldest credit sales first (FIFO)."""
    as_of_d = date.fromisoformat(as_of) if as_of else now_utc().date()
    cutoff = as_of_d.isoformat()
    sales = await db.sales.find(
        {"user_id": uid, "deleted_at": None, "payment_mode": "credit", "customer_id": {"$ne": None},
         "date": {"$lte": cutoff}}, {"_id": 0, "customer_id": 1, "amount": 1, "date": 1}).to_list(100000)
    pays = await db.customer_payments.find(
        {"user_id": uid, "deleted_at": None, "date": {"$lte": cutoff}},
        {"_id": 0, "customer_id": 1, "amount": 1}).to_list(100000)
    paid: dict = {}
    for r in pays:
        paid[r["customer_id"]] = paid.get(r["customer_id"], 0.0) + r["amount"]
    grouped: dict = {}
    for r in sales:
        grouped.setdefault(r["customer_id"], []).append(r)
    out: dict = {}
    for cid, lst in grouped.items():
        lst.sort(key=lambda x: x["date"])
        left_paid = paid.get(cid, 0.0)
        buckets = {"d0_30": 0.0, "d31_60": 0.0, "d61_90": 0.0, "d90_plus": 0.0}
        oldest, bal = None, 0.0
        for r in lst:
            used = min(r["amount"], left_paid)
            left_paid -= used
            left = round(r["amount"] - used, 2)
            if left <= 0.004:
                continue
            age = (as_of_d - date.fromisoformat(r["date"])).days
            oldest = age if oldest is None else max(oldest, age)
            key = "d0_30" if age <= 30 else "d31_60" if age <= 60 else "d61_90" if age <= 90 else "d90_plus"
            buckets[key] += left
            bal += left
        if bal > 0.004:
            out[cid] = {"balance": round(bal, 2), "oldest_days": oldest,
                        "buckets": {k: round(v, 2) for k, v in buckets.items()}}
    return out


async def supplier_totals(uid: str) -> dict:
    rows = await db.supplier_entries.find({"user_id": uid, "deleted_at": None},
                                          {"_id": 0, "supplier_id": 1, "type": 1, "amount": 1}).to_list(100000)
    out: dict = {}
    for r in rows:
        t = out.setdefault(r["supplier_id"], {"purchases": 0.0, "paid": 0.0})
        t["purchases" if r["type"] == "purchase" else "paid"] += r["amount"]
    return out


async def get_supplier_or_404(uid: str, supplier_id: str) -> dict:
    sup = await db.suppliers.find_one({"id": supplier_id, "user_id": uid, "deleted_at": None}, {"_id": 0, "name_lower": 0})
    if not sup:
        raise HTTPException(status_code=404, detail="Supplier not found")
    return sup


@api_router.get("/suppliers")
async def list_suppliers(user: dict = Depends(require_feature("suppliers"))):
    uid = user["user_id"]
    rows = await db.suppliers.find({"user_id": uid, "deleted_at": None}, {"_id": 0, "name_lower": 0}).to_list(10000)
    totals = await supplier_totals(uid)
    owed = 0.0
    for r in rows:
        t = totals.get(r["id"], {"purchases": 0.0, "paid": 0.0})
        r["purchases_total"], r["paid_total"] = round(t["purchases"], 2), round(t["paid"], 2)
        r["balance"] = round(t["purchases"] - t["paid"], 2)
        if r["balance"] > 0:
            owed += r["balance"]
    rows.sort(key=lambda r: (-r["balance"], r["name"].lower()))
    return {"items": rows, "count": len(rows), "total_payable": round(owed, 2)}


@api_router.post("/suppliers")
async def create_supplier(payload: SupplierIn, user: dict = Depends(require_feature_edit("suppliers"))):
    uid = user["user_id"]
    if await db.suppliers.find_one({"user_id": uid, "deleted_at": None, "name_lower": payload.name.lower()}):
        raise HTTPException(status_code=400, detail="supplier_exists")
    doc = {"id": new_id("sup"), "user_id": uid, "name": payload.name, "name_lower": payload.name.lower(),
           "phone": payload.phone, "note": payload.note, "created_at": now_utc().isoformat(), "deleted_at": None}
    await db.suppliers.insert_one(dict(doc))
    await touch_active(uid)
    doc.pop("_id", None); doc.pop("name_lower", None)
    return {**doc, "purchases_total": 0, "paid_total": 0, "balance": 0}


@api_router.put("/suppliers/{supplier_id}")
async def update_supplier(supplier_id: str, payload: SupplierIn, user: dict = Depends(require_feature_edit("suppliers"))):
    uid = user["user_id"]
    existing = await get_supplier_or_404(uid, supplier_id)
    upd = {"name": payload.name, "name_lower": payload.name.lower(), "phone": payload.phone, "note": payload.note}
    await db.suppliers.update_one({"id": supplier_id, "user_id": uid}, {"$set": upd})
    upd.pop("name_lower")
    return {**existing, **upd}


@api_router.delete("/suppliers/{supplier_id}")
async def delete_supplier(supplier_id: str, user: dict = Depends(require_feature_edit("suppliers"))):
    uid = user["user_id"]
    await get_supplier_or_404(uid, supplier_id)
    t = (await supplier_totals(uid)).get(supplier_id, {"purchases": 0.0, "paid": 0.0})
    if abs(t["purchases"] - t["paid"]) > 0.004:
        raise HTTPException(status_code=400, detail="supplier_has_balance")
    await db.suppliers.update_one({"id": supplier_id, "user_id": uid}, {"$set": {"deleted_at": now_utc().isoformat()}})
    return {"ok": True}


@api_router.get("/suppliers/{supplier_id}/ledger")
async def supplier_ledger(supplier_id: str, user: dict = Depends(require_feature("suppliers"))):
    uid = user["user_id"]
    sup = await get_supplier_or_404(uid, supplier_id)
    rows = await db.supplier_entries.find({"user_id": uid, "deleted_at": None, "supplier_id": supplier_id},
                                          {"_id": 0}).to_list(100000)
    rows.sort(key=lambda e: (e["date"], e.get("created_at", "")))
    running, purchases, paid = 0.0, 0.0, 0.0
    for e in rows:
        if e["type"] == "purchase":
            running += e["amount"]; purchases += e["amount"]
        else:
            running -= e["amount"]; paid += e["amount"]
        e["running_balance"] = round(running, 2)
    rows.reverse()
    return {"supplier": sup, "balance": round(purchases - paid, 2), "purchases_total": round(purchases, 2),
            "paid_total": round(paid, 2), "entries": rows}


@api_router.post("/suppliers/{supplier_id}/entries")
async def add_supplier_entry(supplier_id: str, payload: SupplierEntryIn, user: dict = Depends(require_feature_edit("suppliers"))):
    uid = user["user_id"]
    sup = await get_supplier_or_404(uid, supplier_id)
    t = (await supplier_totals(uid)).get(supplier_id, {"purchases": 0.0, "paid": 0.0})
    balance = t["purchases"] - t["paid"]
    if payload.type == "payment" and payload.amount > balance + 0.004:
        raise HTTPException(status_code=400, detail="exceeds_balance")
    ts = now_utc().isoformat()
    doc = {"id": new_id("sent"), "user_id": uid, "supplier_id": supplier_id, "supplier_name": sup["name"],
           "type": payload.type, "date": payload.date, "amount": payload.amount,
           "payment_mode": payload.payment_mode if payload.type == "payment" else None,
           "note": payload.note, "expense_id": None, "created_at": ts, "deleted_at": None}
    if payload.type == "purchase":
        # a purchase on credit is an expense today (so profit is right); cash only moves when you pay
        exp_id = new_id("exp")
        await db.expenses.insert_one({"id": exp_id, "user_id": uid, "date": payload.date, "amount": payload.amount,
                                      "category": "Purchase of goods", "payment_mode": "credit",
                                      "note": f"Supplier: {sup['name']}", "supplier_entry": doc["id"],
                                      "created_at": ts, "deleted_at": None})
        doc["expense_id"] = exp_id
    await db.supplier_entries.insert_one(dict(doc))
    await touch_active(uid)
    doc.pop("_id", None)
    return doc


@api_router.delete("/supplier-entries/{entry_id}")
async def delete_supplier_entry(entry_id: str, user: dict = Depends(require_feature_edit("suppliers"))):
    uid = user["user_id"]
    e = await db.supplier_entries.find_one({"id": entry_id, "user_id": uid, "deleted_at": None}, {"_id": 0})
    if not e:
        raise HTTPException(status_code=404, detail="Entry not found")
    if e["type"] == "purchase":
        t = (await supplier_totals(uid)).get(e["supplier_id"], {"purchases": 0.0, "paid": 0.0})
        if t["purchases"] - e["amount"] < t["paid"] - 0.004:
            raise HTTPException(status_code=400, detail="payments_exceed_purchases")
    ts = now_utc().isoformat()
    await db.supplier_entries.update_one({"id": entry_id, "user_id": uid}, {"$set": {"deleted_at": ts}})
    if e.get("expense_id"):
        await db.expenses.update_one({"id": e["expense_id"], "user_id": uid}, {"$set": {"deleted_at": ts}})
    return {"ok": True}


# ---- cash flow ----
async def cashflow_data(uid: str, start: str, end: str) -> dict:
    q = {"user_id": uid, "deleted_at": None, "date": {"$gte": start, "$lte": end}}
    sales = await db.sales.find({**q, "payment_mode": {"$ne": "credit"}}, {"_id": 0}).to_list(100000)
    recv = await db.customer_payments.find(q, {"_id": 0}).to_list(100000)
    exps = await db.expenses.find({**q, "payment_mode": {"$ne": "credit"}}, {"_id": 0}).to_list(100000)
    spay = await db.supplier_entries.find({**q, "type": "payment"}, {"_id": 0}).to_list(100000)
    money_in = {m: 0.0 for m in MODES}
    money_out = {m: 0.0 for m in MODES}
    lines = {"sales": 0.0, "udhaar_received": 0.0, "expenses": 0.0, "supplier_payments": 0.0}
    series: dict = {}

    def add(day, kind, amt):
        series.setdefault(day, {"in": 0.0, "out": 0.0})[kind] += amt

    for r in sales:
        money_in[r["payment_mode"]] = money_in.get(r["payment_mode"], 0.0) + r["amount"]; lines["sales"] += r["amount"]; add(r["date"], "in", r["amount"])
    for r in recv:
        money_in[r["payment_mode"]] = money_in.get(r["payment_mode"], 0.0) + r["amount"]; lines["udhaar_received"] += r["amount"]; add(r["date"], "in", r["amount"])
    for r in exps:
        money_out[r["payment_mode"]] = money_out.get(r["payment_mode"], 0.0) + r["amount"]; lines["expenses"] += r["amount"]; add(r["date"], "out", r["amount"])
    for r in spay:
        money_out[r["payment_mode"]] = money_out.get(r["payment_mode"], 0.0) + r["amount"]; lines["supplier_payments"] += r["amount"]; add(r["date"], "out", r["amount"])
    total_in, total_out = sum(money_in.values()), sum(money_out.values())
    return {
        "start": start, "end": end,
        "in_by_mode": {k: round(v, 2) for k, v in money_in.items()},
        "out_by_mode": {k: round(v, 2) for k, v in money_out.items()},
        "net_by_mode": {m: round(money_in.get(m, 0) - money_out.get(m, 0), 2) for m in MODES},
        "lines": {k: round(v, 2) for k, v in lines.items()},
        "total_in": round(total_in, 2), "total_out": round(total_out, 2), "net": round(total_in - total_out, 2),
        "series": [{"date": d, "in": round(v["in"], 2), "out": round(v["out"], 2)} for d, v in sorted(series.items())],
    }


@api_router.get("/cashflow")
async def cashflow(user: dict = Depends(require_feature("cashflow")), filter: str = Query("month"),
                   frm: Optional[str] = Query(None, alias="from"), to: Optional[str] = Query(None)):
    start, end = resolve_range(filter, frm, to)
    return await cashflow_data(user["user_id"], start, end)


# ---- monthly report ----
MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def month_bounds(month: str):
    if not MONTH_RE.match(month or ""):
        raise HTTPException(status_code=400, detail="Month must be YYYY-MM")
    y, m = int(month[:4]), int(month[5:])
    return f"{month}-01", f"{month}-{calendar.monthrange(y, m)[1]:02d}"


async def build_monthly(uid: str, month: str) -> dict:
    start, end = month_bounds(month)
    today = now_utc().date().isoformat()
    as_of = end if end < today else today
    q = {"user_id": uid, "deleted_at": None, "date": {"$gte": start, "$lte": end}}
    sales = await db.sales.find(q, {"_id": 0}).to_list(100000)
    expenses = await db.expenses.find(q, {"_id": 0}).to_list(100000)
    recv = await db.customer_payments.find(q, {"_id": 0}).to_list(100000)
    bills = await db.bills.find(q, {"_id": 0}).to_list(100000)
    total_sales = round(sum(r["amount"] for r in sales), 2)
    total_exp = round(sum(r["amount"] for r in expenses), 2)
    net = round(total_sales - total_exp, 2)
    by_mode = {m: 0.0 for m in MODES + ["credit"]}
    for r in sales:
        by_mode[r["payment_mode"]] = by_mode.get(r["payment_mode"], 0.0) + r["amount"]
    cats: dict = {}
    for r in expenses:
        cats[r["category"]] = cats.get(r["category"], 0.0) + r["amount"]

    # udhaar as it stood at the end of the month
    aging = await udhaar_aging(uid, as_of)
    names = {c["id"]: c for c in await db.customers.find({"user_id": uid, "deleted_at": None}, {"_id": 0}).to_list(100000)}
    top = sorted(aging.items(), key=lambda kv: -kv[1]["balance"])[:10]
    buckets = {"d0_30": 0.0, "d31_60": 0.0, "d61_90": 0.0, "d90_plus": 0.0}
    for v in aging.values():
        for k in buckets:
            buckets[k] += v["buckets"][k]
    udhaar = {
        "credit_given": round(sum(r["amount"] for r in sales if r["payment_mode"] == "credit"), 2),
        "received": round(sum(r["amount"] for r in recv), 2),
        "pending_at_month_end": round(sum(v["balance"] for v in aging.values()), 2),
        "customers_owing": len(aging),
        "as_of": as_of,
        "buckets": {k: round(v, 2) for k, v in buckets.items()},
        "top_owing": [{"customer_id": cid, "name": (names.get(cid) or {}).get("name", "?"),
                       "phone": (names.get(cid) or {}).get("phone"), "balance": v["balance"],
                       "oldest_days": v["oldest_days"]} for cid, v in top],
    }

    # suppliers
    sup_rows = await db.supplier_entries.find({"user_id": uid, "deleted_at": None}, {"_id": 0}).to_list(100000)
    payable_end = sum((e["amount"] if e["type"] == "purchase" else -e["amount"]) for e in sup_rows if e["date"] <= as_of)
    payables = {
        "pending_at_month_end": round(max(payable_end, 0), 2),
        "purchases_in_month": round(sum(e["amount"] for e in sup_rows if e["type"] == "purchase" and start <= e["date"] <= end), 2),
        "paid_in_month": round(sum(e["amount"] for e in sup_rows if e["type"] == "payment" and start <= e["date"] <= end), 2),
    }

    # stock now
    prods = await db.products.find({"user_id": uid, "deleted_at": None}, {"_id": 0}).to_list(100000)
    alerts = await product_alerts_for(uid)
    stock = {
        "items": len(prods),
        "value_at_cost": round(sum(max(p.get("quantity", 0), 0) * p.get("purchase_price", 0) for p in prods), 2),
        "value_at_selling": round(sum(max(p.get("quantity", 0), 0) * p.get("selling_price", 0) for p in prods), 2),
        "low_stock": len(alerts["low_stock"]), "expired": len(alerts["expired"]),
    }

    # top products (quick sales + bill lines)
    agg: dict = {}
    for r in sales:
        if r.get("product_name") and not r.get("bill_id"):
            a = agg.setdefault(r["product_name"], {"name": r["product_name"], "quantity": 0.0, "amount": 0.0})
            a["quantity"] += r.get("quantity") or 0; a["amount"] += r["amount"]
    for b in bills:
        for it in b.get("items", []):
            a = agg.setdefault(it["name"], {"name": it["name"], "quantity": 0.0, "amount": 0.0})
            a["quantity"] += it["quantity"]; a["amount"] += it["amount"]
    top_products = sorted(({**v, "quantity": round(v["quantity"], 3), "amount": round(v["amount"], 2)} for v in agg.values()),
                          key=lambda x: -x["amount"])[:5]

    return {
        "month": month, "start": start, "end": end,
        "sales": {"total": total_sales, "count": len(sales), "bills": len(bills),
                  "by_mode": {k: round(v, 2) for k, v in by_mode.items()}},
        "expenses": {"total": total_exp, "by_category": [{"category": k, "amount": round(v, 2)}
                     for k, v in sorted(cats.items(), key=lambda x: -x[1])]},
        "profit": {"net": net, "margin": round(net / total_sales * 100, 1) if total_sales > 0 else 0.0},
        "udhaar": udhaar, "payables": payables, "stock": stock, "top_products": top_products,
        "cash_flow": await cashflow_data(uid, start, end),
    }


@api_router.get("/reports/monthly")
async def monthly_report(month: str = Query(...), user: dict = Depends(require_feature("monthly_reports"))):
    uid = user["user_id"]
    month_bounds(month)
    closed = await db.month_closes.find_one({"user_id": uid, "month": month}, {"_id": 0})
    if closed:
        return {**closed["snapshot"], "closed": True, "closed_at": closed["closed_at"]}
    return {**(await build_monthly(uid, month)), "closed": False, "closed_at": None}


@api_router.post("/reports/monthly/close")
async def close_month(month: str = Query(...), user: dict = Depends(require_feature_edit("monthly_reports"))):
    uid = user["user_id"]
    month_bounds(month)
    snap = await build_monthly(uid, month)
    ts = now_utc().isoformat()
    await db.month_closes.update_one({"user_id": uid, "month": month},
                                     {"$set": {"snapshot": snap, "closed_at": ts}}, upsert=True)
    return {**snap, "closed": True, "closed_at": ts}


@api_router.delete("/reports/monthly/close")
async def reopen_month(month: str = Query(...), user: dict = Depends(require_feature_edit("monthly_reports"))):
    month_bounds(month)
    await db.month_closes.delete_one({"user_id": user["user_id"], "month": month})
    return {"ok": True}


# ---- Excel export (hand-built .xlsx, no extra Python package needed) ----
def _col(n: int) -> str:
    s = ""
    n += 1
    while n:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


def make_xlsx(sheets: list) -> bytes:
    """sheets = [(name, rows)]; a row is a list of str/number. Row 0 of each sheet is shown in bold."""
    def cell(ref, v, bold):
        st = ' s="1"' if bold else ""
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            return f'<c r="{ref}"{st}><v>{v}</v></c>'
        return f'<c r="{ref}"{st} t="inlineStr"><is><t xml:space="preserve">{xml_escape(str(v if v is not None else ""))}</t></is></c>'

    bad_chars = re.compile(r"[\\/*?:\[\]]")
    sheet_names = [xml_escape(bad_chars.sub("", n))[:31] for n, _ in sheets]
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            + "".join(f'<Override PartName="/xl/worksheets/sheet{i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' for i in range(len(sheets)))
            + "</Types>")
        z.writestr("_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        z.writestr("xl/workbook.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
            + "".join(f'<sheet name="{sheet_names[i]}" sheetId="{i+1}" r:id="rId{i+1}"/>' for i in range(len(sheets)))
            + "</sheets></workbook>")
        z.writestr("xl/_rels/workbook.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + "".join(f'<Relationship Id="rId{i+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{i+1}.xml"/>' for i in range(len(sheets)))
            + f'<Relationship Id="rId{len(sheets)+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>')
        z.writestr("xl/styles.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
            '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
            '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
            '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>'
            '</styleSheet>')
        for i, (_, rows) in enumerate(sheets):
            body = ""
            for r, row in enumerate(rows):
                body += f'<row r="{r+1}">' + "".join(cell(f"{_col(c)}{r+1}", v, r == 0) for c, v in enumerate(row)) + "</row>"
            z.writestr(f"xl/worksheets/sheet{i+1}.xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                '<cols><col min="1" max="1" width="30" customWidth="1"/><col min="2" max="6" width="18" customWidth="1"/></cols>'
                f"<sheetData>{body}</sheetData></worksheet>")
    return buf.getvalue()


@api_router.get("/reports/monthly/export")
async def monthly_export(month: str = Query(...), user: dict = Depends(require_feature("excel_export"))):
    uid = user["user_id"]
    month_bounds(month)
    closed = await db.month_closes.find_one({"user_id": uid, "month": month}, {"_id": 0})
    r = closed["snapshot"] if closed else await build_monthly(uid, month)
    biz = await get_business(user) or {}
    sales, exp, ud, pay, st, cf = r["sales"], r["expenses"], r["udhaar"], r["payables"], r["stock"], r["cash_flow"]
    summary = [[f"{APP_NAME} monthly report", biz.get("name") or ""], ["Month", month],
               ["Total sales", sales["total"]], ["Bills made", sales["bills"]],
               ["Cash sales", sales["by_mode"]["cash"]], ["UPI sales", sales["by_mode"]["upi"]],
               ["Card sales", sales["by_mode"]["card"]], ["Credit (udhaar) sales", sales["by_mode"]["credit"]],
               ["Total expenses", exp["total"]], ["Net profit", r["profit"]["net"]], ["Profit margin %", r["profit"]["margin"]],
               ["Udhaar given", ud["credit_given"]], ["Udhaar received", ud["received"]],
               ["Udhaar pending at month end", ud["pending_at_month_end"]],
               ["Payable to suppliers at month end", pay["pending_at_month_end"]],
               ["Money in", cf["total_in"]], ["Money out", cf["total_out"]], ["Net cash flow", cf["net"]],
               ["Stock value (cost)", st["value_at_cost"]], ["Stock value (selling)", st["value_at_selling"]]]
    sheets = [
        ("Summary", summary),
        ("Expenses", [["Category", "Amount"]] + [[c["category"], c["amount"]] for c in exp["by_category"]]),
        ("Udhaar pending", [["Customer", "Phone", "Pending", "Oldest days"]] +
            [[c["name"], c.get("phone") or "", c["balance"], c["oldest_days"]] for c in ud["top_owing"]]),
        ("Top products", [["Product", "Quantity", "Amount"]] + [[p["name"], p["quantity"], p["amount"]] for p in r["top_products"]]),
        ("Cash flow", [["Date", "Money in", "Money out"]] + [[d["date"], d["in"], d["out"]] for d in cf["series"]]),
    ]
    data = make_xlsx(sheets)
    return {"filename": f"DhanRakshak-{month}.xlsx", "content_base64": base64.b64encode(data).decode("ascii")}


# ---- alerts ----
@api_router.get("/alerts")
async def alerts(user: dict = Depends(require_customer)):
    uid = user["user_id"]
    stock = await product_alerts_for(uid)
    days = await udhaar_overdue_days(uid)
    aging = await udhaar_aging(uid)
    custs = {c["id"]: c for c in await db.customers.find({"user_id": uid, "deleted_at": None}, {"_id": 0}).to_list(100000)}
    today = now_utc().date().isoformat()
    overdue, reminders = [], []
    for cid, v in aging.items():
        c = custs.get(cid)
        if not c:
            continue
        row = {"customer_id": cid, "name": c["name"], "phone": c.get("phone"), "balance": v["balance"],
               "oldest_days": v["oldest_days"], "remind_on": c.get("remind_on")}
        if v["oldest_days"] is not None and v["oldest_days"] >= days:
            overdue.append(row)
        if c.get("remind_on") and c["remind_on"] <= today:
            reminders.append(row)
    overdue.sort(key=lambda r: -(r["oldest_days"] or 0))
    sup = await supplier_totals(uid)
    payable = round(sum(max(t["purchases"] - t["paid"], 0) for t in sup.values()), 2)
    slim = lambda rows: [{"id": p["id"], "name": p["name"], "quantity": p.get("quantity", 0), "unit": p.get("unit"),
                          "low_stock_level": p.get("low_stock_level", 0), "expiry_date": p.get("expiry_date")} for p in rows]
    budget_alerts = []
    if has_feature(await get_business(user), "budgeting"):
        rep = await budget_report(uid, now_utc().strftime("%Y-%m"))
        budget_alerts = [r for r in [rep["total"]] + rep["categories"] if r["status"] in ("warn", "over")]
    out = {"low_stock": slim(stock["low_stock"]), "expiring": slim(stock["expiring"]), "expired": slim(stock["expired"]),
           "udhaar_overdue": overdue, "reminders_due": reminders, "overdue_days": days, "supplier_payable": payable,
           "budget_alerts": budget_alerts}
    out["count"] = len(out["low_stock"]) + len(out["expiring"]) + len(out["expired"]) + len(overdue) + len(budget_alerts) + len(
        [r for r in reminders if r["customer_id"] not in {o["customer_id"] for o in overdue}])
    return out


# ---------------------------------------------------------------------------
# SUBSCRIPTION PAYMENTS (Razorpay Payment Links)
#   1. app asks us to create a payment link  -> we create it at Razorpay
#   2. the customer pays on Razorpay's secure page (UPI / card / netbanking)
#   3. we confirm with Razorpay (callback signature, webhook, or by asking Razorpay) and switch the plan on
# ---------------------------------------------------------------------------
def public_base_url(request: Request) -> str:
    env = (os.environ.get("PUBLIC_BASE_URL") or "").strip().rstrip("/")
    if env:
        return env
    base = str(request.base_url).rstrip("/")
    host = request.url.hostname or ""
    if base.startswith("http://") and host not in ("localhost", "127.0.0.1"):
        base = "https://" + base[len("http://"):]
    return base


async def activate_payment(payment_id: str, razorpay_payment_id: Optional[str]) -> Optional[dict]:
    """Marks a payment paid and switches the plan on. Safe to call many times: only the first call acts."""
    ts = now_utc()
    doc = await db.payments.find_one_and_update(
        {"id": payment_id, "status": {"$ne": "paid"}},
        {"$set": {"status": "paid", "paid_at": ts.isoformat(), "razorpay_payment_id": razorpay_payment_id}},
        return_document=ReturnDocument.BEFORE, projection={"_id": 0})
    if not doc:
        return None
    biz = await db.businesses.find_one({"user_id": doc["user_id"]}, {"_id": 0}) or {}
    start = ts
    cur_end = plan_end_dt(biz)
    # renewing the same plan before it ends adds time on top of what is left
    if biz.get("plan") == doc["plan"] and cur_end and cur_end > ts:
        start = cur_end
    new_end = start + timedelta(days=MONTH_OPTIONS[doc["months"]])
    await db.businesses.update_one({"user_id": doc["user_id"]},
                                   {"$set": {"plan": doc["plan"], "plan_end": new_end.isoformat(),
                                             "last_payment_at": ts.isoformat()}})
    await db.payments.update_one({"id": payment_id}, {"$set": {"plan_end": new_end.isoformat()}})
    return {**doc, "plan_end": new_end.isoformat()}


@api_router.post("/payments/create-link")
async def create_payment_link(payload: CreatePaymentIn, request: Request, user: dict = Depends(require_customer)):
    uid = user["user_id"]
    if payload.plan not in PURCHASABLE_PLANS:
        raise HTTPException(status_code=400, detail="plan_not_available")
    if payload.months not in MONTH_OPTIONS:
        raise HTTPException(status_code=400, detail="bad_months")
    cfg = get_razorpay_config()
    if not cfg["configured"]:
        raise HTTPException(status_code=503, detail="payments_not_configured")
    amount = PLAN_PRICES[payload.plan] * payload.months
    pay_id = new_id("pay")
    biz = await get_business(user) or {}
    body = {
        "amount": amount * 100, "currency": "INR", "accept_partial": False,
        "reference_id": pay_id,
        "description": f"{APP_NAME} {PLANS[payload.plan]['label']} plan - {payload.months} month(s)",
        "customer": {k: v for k, v in {"name": (biz.get("name") or user.get("name") or "Customer")[:50], "email": user.get("email")}.items() if v},
        "notify": {"sms": False, "email": False}, "reminder_enable": False,
        "callback_url": f"{public_base_url(request)}/api/payments/callback", "callback_method": "get",
        "expire_by": int((now_utc() + timedelta(hours=2)).timestamp()),
        "notes": {"user_id": uid, "plan": payload.plan, "months": str(payload.months)},
    }
    try:
        link = await razorpay_request("POST", "/payment_links", body)
    except RazorpayError as e:
        logger.error("Razorpay create link failed: %s", e)
        raise HTTPException(status_code=502, detail="payment_provider_error")
    doc = {"id": pay_id, "user_id": uid, "plan": payload.plan, "months": payload.months, "amount": amount,
           "currency": "INR", "status": "created", "mode": cfg["mode"], "razorpay_link_id": link.get("id"),
           "short_url": link.get("short_url"), "created_at": now_utc().isoformat(), "paid_at": None}
    await db.payments.insert_one(dict(doc))
    return {"payment_id": pay_id, "short_url": link.get("short_url"), "amount": amount, "mode": cfg["mode"]}


@api_router.get("/payments/{payment_id}/status")
async def payment_status(payment_id: str, user: dict = Depends(require_customer)):
    uid = user["user_id"]
    doc = await db.payments.find_one({"id": payment_id, "user_id": uid}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Payment not found")
    if doc["status"] != "paid" and doc.get("razorpay_link_id"):
        try:
            link = await razorpay_request("GET", f"/payment_links/{doc['razorpay_link_id']}")
            if link.get("status") == "paid" and int(link.get("amount_paid", 0)) >= doc["amount"] * 100:
                pays = link.get("payments") or []
                await activate_payment(payment_id, (pays[0].get("payment_id") if pays else None))
        except RazorpayError as e:
            logger.warning("Razorpay status check failed: %s", e)
        doc = await db.payments.find_one({"id": payment_id, "user_id": uid}, {"_id": 0})
    biz = await get_business(user) or {}
    return {"status": doc["status"], "plan": doc["plan"], "months": doc["months"], "amount": doc["amount"],
            "subscription": subscription_info(biz)}


def _result_page(ok: bool, message: str, deep_link: str) -> HTMLResponse:
    color = "#16A34A" if ok else "#DC2626"
    html = f"""<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{APP_NAME}</title><style>body{{font-family:Arial,sans-serif;text-align:center;padding:48px 24px;color:#0F172A}}
h1{{color:{color}}}a{{display:inline-block;margin-top:24px;background:#2563EB;color:#fff;padding:14px 28px;border-radius:12px;text-decoration:none;font-weight:700}}</style></head>
<body><h1>{'&#10003;' if ok else '!'} {message}</h1><p>You can go back to {APP_NAME}.</p>
<a href="{deep_link}">Open {APP_NAME}</a><script>setTimeout(function(){{window.location.href="{deep_link}";}},600);</script></body></html>"""
    return HTMLResponse(html)


@api_router.get("/payments/callback")
async def payment_callback(razorpay_payment_id: str = "", razorpay_payment_link_id: str = "",
                           razorpay_payment_link_reference_id: str = "", razorpay_payment_link_status: str = "",
                           razorpay_signature: str = ""):
    """Razorpay sends the customer here after paying. We verify the signature before trusting anything."""
    link = f"{APP_SCHEME}://payment-result?id={razorpay_payment_link_reference_id}"
    if not verify_payment_link_signature(razorpay_payment_link_id, razorpay_payment_link_reference_id,
                                         razorpay_payment_link_status, razorpay_payment_id, razorpay_signature):
        return _result_page(False, "Payment could not be verified", link + "&status=failed")
    if razorpay_payment_link_status != "paid":
        return _result_page(False, "Payment was not completed", link + "&status=failed")
    doc = await db.payments.find_one({"id": razorpay_payment_link_reference_id, "razorpay_link_id": razorpay_payment_link_id},
                                     {"_id": 0})
    if not doc:
        return _result_page(False, "Payment record not found", link + "&status=failed")
    await activate_payment(doc["id"], razorpay_payment_id)
    return _result_page(True, "Payment successful", link + "&status=paid")


@api_router.post("/payments/webhook")
async def payment_webhook(request: Request):
    """Backup confirmation straight from Razorpay (works even if the customer closes the browser early)."""
    raw = await request.body()
    if not verify_webhook_signature(raw, request.headers.get("X-Razorpay-Signature", "")):
        raise HTTPException(status_code=400, detail="bad_signature")
    import json as _json
    try:
        evt = _json.loads(raw)
    except ValueError:
        raise HTTPException(status_code=400, detail="bad_json")
    if evt.get("event") == "payment_link.paid":
        ent = ((evt.get("payload") or {}).get("payment_link") or {}).get("entity") or {}
        pay_ent = ((evt.get("payload") or {}).get("payment") or {}).get("entity") or {}
        ref = ent.get("reference_id")
        doc = await db.payments.find_one({"id": ref}, {"_id": 0}) if ref else None
        if doc and int(ent.get("amount_paid", 0)) >= doc["amount"] * 100:
            await activate_payment(doc["id"], pay_ent.get("id"))
    return {"ok": True}


# ---------------------------------------------------------------------------
# BUDGET (Pro plan): a monthly limit overall and per expense category, with warnings
# ---------------------------------------------------------------------------
BUDGET_WARN_PERCENT = 80


class BudgetIn(BaseModel):
    monthly_total: Optional[float] = None
    categories: Dict[str, float] = {}

    @field_validator("monthly_total")
    @classmethod
    def total_ok(cls, v):
        if v is None or v == 0:
            return None
        if v < 0 or v > 1e9:
            raise ValueError("Budget must be between 0 and 1,000,000,000")
        return round(float(v), 2)

    @field_validator("categories")
    @classmethod
    def cats_ok(cls, v):
        if len(v) > 40:
            raise ValueError("Too many categories")
        out = {}
        for name, amount in v.items():
            name = (name or "").strip()
            if not name or len(name) > 40:
                raise ValueError("Category name must be 1 to 40 characters")
            if amount is None or amount < 0 or amount > 1e9:
                raise ValueError("Budget must be between 0 and 1,000,000,000")
            if amount > 0:
                out[name] = round(float(amount), 2)
        return out


def _budget_row(name: str, limit: Optional[float], spent: float) -> dict:
    if not limit:
        return {"category": name, "limit": None, "spent": round(spent, 2), "percent": None, "remaining": None, "status": "none"}
    pct = round(spent / limit * 100, 1)
    status = "over" if spent > limit else "warn" if pct >= BUDGET_WARN_PERCENT else "ok"
    return {"category": name, "limit": limit, "spent": round(spent, 2), "percent": pct,
            "remaining": round(limit - spent, 2), "status": status}


async def budget_report(uid: str, month: str) -> dict:
    start, end = month_bounds(month)
    bud = await db.budgets.find_one({"user_id": uid}, {"_id": 0}) or {}
    exps = await db.expenses.find({"user_id": uid, "deleted_at": None, "date": {"$gte": start, "$lte": end}},
                                  {"_id": 0, "category": 1, "amount": 1}).to_list(100000)
    spent_by: dict = {}
    for e in exps:
        spent_by[e["category"]] = spent_by.get(e["category"], 0.0) + e["amount"]
    limits = bud.get("categories") or {}
    names = list(limits.keys()) + [c for c in spent_by if c not in limits]
    rows = [_budget_row(n, limits.get(n), spent_by.get(n, 0.0)) for n in names]
    rows.sort(key=lambda r: (r["status"] == "none", -(r["percent"] or 0), r["category"]))
    total = _budget_row("__total__", bud.get("monthly_total"), sum(spent_by.values()))
    return {"month": month, "total": total, "categories": rows, "has_budget": bool(bud.get("monthly_total") or limits)}


@api_router.get("/budget")
async def get_budget(month: Optional[str] = Query(None), user: dict = Depends(require_feature("budgeting"))):
    month = month or now_utc().strftime("%Y-%m")
    bud = await db.budgets.find_one({"user_id": user["user_id"]}, {"_id": 0}) or {}
    rep = await budget_report(user["user_id"], month)
    return {**rep, "limits": {"monthly_total": bud.get("monthly_total"), "categories": bud.get("categories") or {}}}


@api_router.put("/budget")
async def set_budget(payload: BudgetIn, user: dict = Depends(require_feature_edit("budgeting"))):
    await db.budgets.update_one({"user_id": user["user_id"]},
                                {"$set": {"monthly_total": payload.monthly_total, "categories": payload.categories,
                                          "updated_at": now_utc().isoformat()}}, upsert=True)
    await touch_active(user["user_id"])
    return await get_budget(None, user)


# ---------------------------------------------------------------------------
# GST (Pro plan): tax invoices, bill of supply, and a monthly GST report
# ---------------------------------------------------------------------------
def gst_context(biz: dict, customer: Optional[dict]) -> dict:
    cfg = (biz or {}).get("gst") or {}
    on = bool(cfg.get("enabled")) and has_feature(biz, "gst")
    biz_state = gstin_state(cfg.get("gstin"))
    cust_state = gstin_state((customer or {}).get("gstin"))
    return {"on": on, "scheme": cfg.get("scheme", "regular"), "inclusive": bool(cfg.get("prices_include_gst", True)),
            "gstin": cfg.get("gstin"), "business_state": biz_state,
            "inter_state": bool(biz_state and cust_state and biz_state != cust_state),
            "place_of_supply": cust_state or biz_state}


@api_router.put("/profile/gst")
async def set_gst(payload: GstSettingsIn, user: dict = Depends(require_feature_edit("gst"))):
    if payload.enabled and not valid_gstin(payload.gstin):
        raise HTTPException(status_code=400, detail="gstin_invalid")
    cfg = {"enabled": payload.enabled, "scheme": payload.scheme, "gstin": payload.gstin,
           "prices_include_gst": payload.prices_include_gst}
    await db.businesses.update_one({"user_id": user["user_id"]}, {"$set": {"gst": cfg}})
    return cfg


@api_router.post("/gst/preview")
async def gst_preview(payload: GstPreviewIn, user: dict = Depends(require_feature("gst"))):
    """Shows the tax split for a bill that is still being made. Uses exactly the same maths as saving the bill."""
    uid = user["user_id"]
    customer = await get_customer_or_400(uid, payload.customer_id) if payload.customer_id else None
    biz = await get_business(user) or {}
    ctx = gst_context(biz, customer)
    lines = []
    for it in payload.items:
        rate = it.gst_rate or 0
        if it.product_id:
            prod = await db.products.find_one({"id": it.product_id, "user_id": uid, "deleted_at": None}, {"_id": 0})
            rate = (prod or {}).get("gst_rate", 0)
        lines.append({"quantity": it.quantity, "price": it.price, "gst_rate": rate})
    subtotal = sum(round(l["quantity"] * l["price"], 2) for l in lines)
    if payload.discount > subtotal + 0.005:
        raise HTTPException(status_code=400, detail="discount_too_high")
    calc = compute_gst(lines, payload.discount, ctx["inclusive"], ctx["scheme"], ctx["inter_state"])
    return {**calc, "on": ctx["on"], "inter_state": ctx["inter_state"], "scheme": ctx["scheme"], "inclusive": ctx["inclusive"],
            "place_of_supply": ctx["place_of_supply"]}


async def build_gst_report(uid: str, month: str) -> dict:
    start, end = month_bounds(month)
    q = {"user_id": uid, "deleted_at": None, "date": {"$gte": start, "$lte": end}}
    all_gst = await db.bills.find({**q, "gst": {"$exists": True}}, {"_id": 0}).to_list(100000)
    bills = [b for b in all_gst if not b.get("cancelled")]
    cancelled = [{"id": b["id"], "bill_no": b["bill_no"], "date": b["date"], "total": b["total"], "reason": b.get("cancel_reason"),
                  "cancelled_at": b.get("cancelled_at")} for b in all_gst if b.get("cancelled")]
    by_rate, hsn, b2b = {}, {}, []
    b2c = {"count": 0, "taxable": 0.0, "tax": 0.0, "total": 0.0}
    tot = {"taxable": 0.0, "cgst": 0.0, "sgst": 0.0, "igst": 0.0, "total": 0.0}
    for b in bills:
        g = b["gst"]
        for it in b.get("items", []):
            r = by_rate.setdefault(it.get("gst_rate", 0), {"rate": it.get("gst_rate", 0), "taxable": 0.0, "cgst": 0.0, "sgst": 0.0, "igst": 0.0})
            for k in ("taxable", "cgst", "sgst", "igst"):
                r[k] += it.get(k, 0)
            h = hsn.setdefault((it.get("hsn") or "-", it.get("gst_rate", 0)),
                               {"hsn": it.get("hsn") or "-", "rate": it.get("gst_rate", 0), "name": it["name"], "quantity": 0.0, "taxable": 0.0, "tax": 0.0})
            h["quantity"] += it["quantity"]; h["taxable"] += it.get("taxable", 0)
            h["tax"] += it.get("cgst", 0) + it.get("sgst", 0) + it.get("igst", 0)
        for k in ("taxable", "cgst", "sgst", "igst"):
            tot[k] += g.get(k, 0)
        tot["total"] += b["total"]
        if b.get("customer_gstin"):
            b2b.append({"bill_no": b["bill_no"], "date": b["date"], "customer": b.get("customer_name"), "gstin": b["customer_gstin"],
                        "place_of_supply": g.get("place_of_supply"), "taxable": g.get("taxable", 0), "tax": g.get("total_tax", 0), "total": b["total"]})
        else:
            b2c["count"] += 1; b2c["taxable"] += g.get("taxable", 0); b2c["tax"] += g.get("total_tax", 0); b2c["total"] += b["total"]
    quick = await db.sales.find({**q, "bill_id": {"$exists": False}}, {"_id": 0, "amount": 1}).to_list(100000)
    rnd = lambda d: {k: (round(v, 2) if isinstance(v, float) else v) for k, v in d.items()}
    return {"month": month, "invoices": len(bills), "totals": rnd(tot), "total_tax": round(tot["cgst"] + tot["sgst"] + tot["igst"], 2),
            "by_rate": [rnd(v) for _, v in sorted(by_rate.items())], "b2b": sorted(b2b, key=lambda x: (x["date"], x["bill_no"])),
            "b2c": rnd(b2c), "hsn": [rnd(v) for _, v in sorted(hsn.items(), key=lambda kv: (kv[0][0], kv[0][1]))],
            "quick_sales_excluded": {"count": len(quick), "amount": round(sum(x["amount"] for x in quick), 2)},
            "cancelled": sorted(cancelled, key=lambda x: (x["date"], x["bill_no"]))}


@api_router.get("/gst/report")
async def gst_report(month: str = Query(...), user: dict = Depends(require_feature("gst"))):
    return await build_gst_report(user["user_id"], month)


@api_router.get("/gst/report/export")
async def gst_report_export(month: str = Query(...), user: dict = Depends(require_feature("gst"))):
    r = await build_gst_report(user["user_id"], month)
    biz = await get_business(user) or {}
    cfg = biz.get("gst") or {}
    summary = [[f"{APP_NAME} GST summary", biz.get("name") or ""], ["GSTIN", cfg.get("gstin") or ""], ["Month", month],
               ["Invoices", r["invoices"]], ["Taxable value", r["totals"]["taxable"]], ["CGST", r["totals"]["cgst"]],
               ["SGST", r["totals"]["sgst"]], ["IGST", r["totals"]["igst"]], ["Total tax", r["total_tax"]],
               ["Invoice value", r["totals"]["total"]], ["Cancelled invoices (kept on record)", len(r["cancelled"])], ["Quick sales not included (no tax split)", r["quick_sales_excluded"]["count"]],
               ["Note", "A helper summary made from your bills. Check it with your accountant before filing."]]
    sheets = [("Summary", summary),
              ("By rate", [["GST rate %", "Taxable value", "CGST", "SGST", "IGST"]] + [[x["rate"], x["taxable"], x["cgst"], x["sgst"], x["igst"]] for x in r["by_rate"]]),
              ("B2B invoices", [["Invoice", "Date", "Customer", "GSTIN", "Place of supply", "Taxable", "Tax", "Total"]] +
               [[x["bill_no"], x["date"], x["customer"] or "", x["gstin"], x["place_of_supply"] or "", x["taxable"], x["tax"], x["total"]] for x in r["b2b"]]),
              ("HSN summary", [["HSN/SAC", "GST rate %", "Item", "Quantity", "Taxable", "Tax"]] +
               [[x["hsn"], x["rate"], x["name"], x["quantity"], x["taxable"], x["tax"]] for x in r["hsn"]])]
    return {"filename": f"{APP_NAME.replace(' ', '')}-GST-{month}.xlsx", "content_base64": base64.b64encode(make_xlsx(sheets)).decode("ascii")}


# ---------------------------------------------------------------------------
# ACTIVITY LOG (Pro): who did what, written automatically for every successful change
# ---------------------------------------------------------------------------
_AUDIT_RULES = [
    ("POST", r"/sales", "sale_added"), ("PUT", r"/sales/[^/]+", "sale_edited"), ("DELETE", r"/sales/[^/]+", "sale_deleted"),
    ("POST", r"/expenses", "expense_added"), ("PUT", r"/expenses/[^/]+", "expense_edited"), ("DELETE", r"/expenses/[^/]+", "expense_deleted"),
    ("POST", r"/bills", "bill_created"), ("POST", r"/bills/[^/]+/cancel", "bill_cancelled"), ("DELETE", r"/bills/[^/]+", "bill_deleted"),
    ("POST", r"/products", "product_added"), ("PUT", r"/products/[^/]+", "product_edited"), ("DELETE", r"/products/[^/]+", "product_deleted"),
    ("POST", r"/customers", "customer_added"), ("PUT", r"/customers/[^/]+", "customer_edited"), ("DELETE", r"/customers/[^/]+", "customer_deleted"),
    ("POST", r"/customers/[^/]+/payments", "payment_received"), ("DELETE", r"/customer-payments/[^/]+", "payment_deleted"),
    ("POST", r"/suppliers", "supplier_added"), ("POST", r"/suppliers/[^/]+/entries", "supplier_entry_added"),
    ("POST", r"/staff", "staff_added"), ("PUT", r"/staff/[^/]+", "staff_changed"), ("DELETE", r"/staff/[^/]+", "staff_removed"),
    ("POST", r"/backups", "backup_created"), ("POST", r"/backups/[^/]+/restore", "backup_restored"), ("DELETE", r"/backups/[^/]+", "backup_deleted"),
    ("PUT", r"/profile/gst", "gst_settings_changed"), ("PUT", r"/profile/settings", "settings_changed"), ("PUT", r"/budget", "budget_changed"),
    ("POST", r"/reports/monthly/close", "month_closed"), ("DELETE", r"/reports/monthly/close", "month_reopened"),
]


def audit_action(method: str, path: str) -> Optional[str]:
    p = path[4:] if path.startswith("/api") else path
    for m, pattern, action in _AUDIT_RULES:
        if m == method and re.fullmatch(pattern, p):
            return action
    return None


@app.middleware("http")
async def activity_log_middleware(request: Request, call_next):
    response = await call_next(request)
    info = getattr(request.state, "audit", None)
    if info and response.status_code < 300:
        action = audit_action(request.method, request.url.path)
        if action:
            u = info["user"]
            try:
                real_id = u.get("actor_id") or u["user_id"]
                real = await db.users.find_one({"user_id": real_id}, {"_id": 0})
                last = request.url.path.rstrip("/").split("/")[-1]
                await db.audit.insert_one({
                    "user_id": u["user_id"], "at": now_utc().isoformat(), "actor_id": real_id,
                    "actor_name": (real or {}).get("name") or (real or {}).get("email") or "?",
                    "role": u.get("staff_role") or "owner", "action": action,
                    "amount": info.get("amount") if isinstance(info.get("amount"), (int, float)) else None,
                    "ref": last if "_" in last else None})
            except Exception as e:
                logger.warning("activity log write failed: %s", e)
    return response


@api_router.get("/activity")
async def activity(limit: int = Query(100, ge=1, le=300), user: dict = Depends(require_feature("activity_log"))):
    rows = await db.audit.find({"user_id": user["user_id"]}, {"_id": 0, "user_id": 0}).to_list(5000)
    rows.sort(key=lambda r: r["at"], reverse=True)
    return {"items": rows[:limit], "count": len(rows)}


# ---------------------------------------------------------------------------
# STAFF (Pro): other people who sign in with Google and work inside your shop
# ---------------------------------------------------------------------------
class StaffIn(BaseModel):
    email: EmailStr
    name: str
    role: Literal["manager", "cashier", "viewer"]

    @field_validator("name")
    @classmethod
    def name_ok(cls, v):
        v = (v or "").strip()
        if not v:
            raise ValueError("Name required")
        return v[:80]


class StaffRoleIn(BaseModel):
    role: Literal["manager", "cashier", "viewer"]


async def link_staff_membership(user: dict):
    """Called at sign-in: if this Google email was invited as staff, connect it (unless they own a shop themselves)."""
    email = (user.get("email") or "").lower()
    if not email or await db.businesses.find_one({"user_id": user["user_id"]}, {"_id": 0, "user_id": 1}):
        return
    await db.staff.update_many({"email": email, "status": "invited"},
                               {"$set": {"member_user_id": user["user_id"], "status": "active", "joined_at": now_utc().isoformat()}})


@api_router.get("/staff")
async def list_staff(user: dict = Depends(require_feature("multi_user"))):
    rows = await db.staff.find({"owner_user_id": user["user_id"], "status": {"$in": ["invited", "active"]}}, {"_id": 0}).to_list(100)
    biz = await get_business(user)
    limit = PLANS[effective_plan(biz)]["max_users"] - 1
    return {"items": rows, "limit": limit, "used": len(rows)}


@api_router.post("/staff")
async def add_staff(payload: StaffIn, user: dict = Depends(require_feature_edit("multi_user"))):
    uid, email = user["user_id"], payload.email.lower()
    if is_owner_email(email):
        raise HTTPException(status_code=400, detail="cannot_add_admin")
    owner_row = await db.users.find_one({"user_id": uid}, {"_id": 0, "email": 1})
    if email == ((owner_row or {}).get("email") or "").lower():
        raise HTTPException(status_code=400, detail="that_is_you")
    existing_user = await db.users.find_one({"email": email}, {"_id": 0})
    if existing_user and await db.businesses.find_one({"user_id": existing_user["user_id"]}, {"_id": 0, "user_id": 1}):
        raise HTTPException(status_code=400, detail="already_has_business")
    if await db.staff.find_one({"email": email, "status": {"$in": ["invited", "active"]}}, {"_id": 0, "id": 1}):
        raise HTTPException(status_code=400, detail="already_staff")
    biz = await get_business(user)
    used = await db.staff.count_documents({"owner_user_id": uid, "status": {"$in": ["invited", "active"]}})
    if used >= PLANS[effective_plan(biz)]["max_users"] - 1:
        raise HTTPException(status_code=400, detail="staff_limit")
    doc = {"id": new_id("stf"), "owner_user_id": uid, "email": email, "name": payload.name, "role": payload.role,
           "status": "active" if existing_user else "invited", "member_user_id": existing_user["user_id"] if existing_user else None,
           "created_at": now_utc().isoformat()}
    await db.staff.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc


@api_router.put("/staff/{staff_id}")
async def change_staff_role(staff_id: str, payload: StaffRoleIn, user: dict = Depends(require_feature_edit("multi_user"))):
    res = await db.staff.update_one({"id": staff_id, "owner_user_id": user["user_id"], "status": {"$in": ["invited", "active"]}},
                                    {"$set": {"role": payload.role}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Staff member not found")
    return {"ok": True, "role": payload.role}


@api_router.delete("/staff/{staff_id}")
async def remove_staff(staff_id: str, user: dict = Depends(require_feature_edit("multi_user"))):
    res = await db.staff.update_one({"id": staff_id, "owner_user_id": user["user_id"], "status": {"$in": ["invited", "active"]}},
                                    {"$set": {"status": "removed", "removed_at": now_utc().isoformat()}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Staff member not found")
    return {"ok": True}


# ---------------------------------------------------------------------------
# BACKUPS (Pro): automatic daily copy + manual copies of ALL shop data, and restore
# ---------------------------------------------------------------------------
import gzip

BACKUP_COLLECTIONS = ["products", "customers", "customer_payments", "sales", "expenses", "bills", "suppliers",
                      "supplier_entries", "budgets", "month_closes"]
MAX_AUTO_BACKUPS, MAX_MANUAL_BACKUPS, MAX_BACKUP_BYTES = 7, 10, 12 * 1024 * 1024


async def make_backup(uid: str, kind: str) -> dict:
    data = {}
    for coll in BACKUP_COLLECTIONS:
        data[coll] = await db[coll].find({"user_id": uid}, {"_id": 0}).to_list(500000)
    counter = await db.counters.find_one({"_id": f"bill:{uid}"})
    data["bill_counter"] = (counter or {}).get("seq", 0)
    raw = gzip.compress(jsonlib.dumps(data, default=str).encode("utf-8"))
    if len(raw) > MAX_BACKUP_BYTES:
        raise HTTPException(status_code=413, detail="backup_too_large")
    meta = {"id": new_id("bkp"), "user_id": uid, "kind": kind, "created_at": now_utc().isoformat(), "size": len(raw),
            "counts": {c: len(data[c]) for c in BACKUP_COLLECTIONS}}
    await db.backups.insert_one({**meta, "data": raw})
    # keep the newest few of each kind
    limit = MAX_AUTO_BACKUPS if kind == "auto" else MAX_MANUAL_BACKUPS if kind == "manual" else 3
    rows = await db.backups.find({"user_id": uid, "kind": kind}, {"_id": 0, "id": 1, "created_at": 1}).to_list(1000)
    rows.sort(key=lambda r: r["created_at"], reverse=True)
    for old in rows[limit:]:
        await db.backups.delete_one({"id": old["id"], "user_id": uid})
    return meta


async def maybe_auto_backup(uid: str, business: dict):
    """At most one automatic backup a day, made quietly the first time the shop is opened that day."""
    if not has_feature(business, "backup"):
        return
    last = await db.backups.find({"user_id": uid, "kind": "auto"}, {"_id": 0, "created_at": 1}).to_list(100)
    if last and max(r["created_at"] for r in last) > (now_utc() - timedelta(hours=24)).isoformat():
        return
    try:
        await make_backup(uid, "auto")
    except Exception as e:
        logger.warning("auto backup skipped: %s", e)


@api_router.get("/backups")
async def list_backups(user: dict = Depends(require_feature("backup"))):
    rows = await db.backups.find({"user_id": user["user_id"]}, {"_id": 0, "data": 0, "user_id": 0}).to_list(100)
    rows.sort(key=lambda r: r["created_at"], reverse=True)
    return {"items": rows}


@api_router.post("/backups")
async def create_backup(user: dict = Depends(require_feature_edit("backup"))):
    meta = await make_backup(user["user_id"], "manual")
    meta.pop("user_id", None)
    return meta


@api_router.get("/backups/{backup_id}/download")
async def download_backup(backup_id: str, user: dict = Depends(require_feature("backup"))):
    row = await db.backups.find_one({"id": backup_id, "user_id": user["user_id"]}, {"_id": 0})
    if not row:
        raise HTTPException(status_code=404, detail="Backup not found")
    text = gzip.decompress(row["data"])
    return {"filename": f"DhanRakshak-backup-{row['created_at'][:10]}.json", "content_base64": base64.b64encode(text).decode("ascii")}


@api_router.delete("/backups/{backup_id}")
async def delete_backup(backup_id: str, user: dict = Depends(require_feature_edit("backup"))):
    res = await db.backups.delete_one({"id": backup_id, "user_id": user["user_id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Backup not found")
    return {"ok": True}


class RestoreIn(BaseModel):
    confirm: bool = False


@api_router.post("/backups/{backup_id}/restore")
async def restore_backup(backup_id: str, payload: RestoreIn, user: dict = Depends(require_feature_edit("backup"))):
    """Replaces the shop's data with the chosen backup. A safety copy of the CURRENT data is made first."""
    uid = user["user_id"]
    if not payload.confirm:
        raise HTTPException(status_code=400, detail="confirm_required")
    row = await db.backups.find_one({"id": backup_id, "user_id": uid}, {"_id": 0})
    if not row:
        raise HTTPException(status_code=404, detail="Backup not found")
    try:
        data = jsonlib.loads(gzip.decompress(row["data"]))
    except Exception:
        raise HTTPException(status_code=400, detail="backup_unreadable")
    safety = await make_backup(uid, "before_restore")
    restored = {}
    for coll in BACKUP_COLLECTIONS:
        docs = [d for d in data.get(coll, []) if isinstance(d, dict)]
        for d in docs:
            d["user_id"] = uid   # a backup can only ever write into the shop that is restoring it
        await db[coll].delete_many({"user_id": uid})
        if docs:
            await db[coll].insert_many(docs)
        restored[coll] = len(docs)
    cur = await db.counters.find_one({"_id": f"bill:{uid}"})
    seq = max(int(data.get("bill_counter") or 0), int((cur or {}).get("seq", 0)))   # never reuse a bill number
    await db.counters.update_one({"_id": f"bill:{uid}"}, {"$set": {"seq": seq}}, upsert=True)
    return {"ok": True, "restored": restored, "safety_backup": safety["id"]}


# ---------------------------------------------------------------------------
# ADMIN (owner only) - counts and trends only, never individual data
# ---------------------------------------------------------------------------
@api_router.get("/admin/stats")
async def admin_stats(owner: dict = Depends(require_owner)):
    businesses = await db.businesses.find({}, {"_id": 0}).to_list(100000)
    users = await db.users.find({"role": {"$ne": "owner"}}, {"_id": 0}).to_list(100000)
    now = now_utc()
    total_users = len(businesses)

    def signups_since(days):
        cutoff = now - timedelta(days=days)
        return len([b for b in businesses if _parse(b.get("created_at")) and _parse(b.get("created_at")) >= cutoff])

    by_type: dict = {}
    by_plan: dict = {}
    trial_users = []
    active = 0
    for b in businesses:
        by_type[b.get("type", "other")] = by_type.get(b.get("type", "other"), 0) + 1
        plan = b.get("plan", "trial")
        by_plan[plan] = by_plan.get(plan, 0) + 1
        if plan == "trial":
            ti = trial_info(b)
            trial_users.append({"name": b.get("name"), "days_left": ti["days_left"], "expired": ti["expired"]})
        la = _parse(b.get("last_active"))
        if la and la >= now - timedelta(days=7):
            active += 1

    today_signups = signups_since(1)
    return {
        "total_users": total_users,
        "signups": {"today": today_signups, "last_7": signups_since(7), "last_30": signups_since(30)},
        "by_type": [{"type": k, "count": v} for k, v in by_type.items()],
        "by_plan": [{"plan": k, "count": v} for k, v in by_plan.items()],
        "trial_users": sorted(trial_users, key=lambda x: x["days_left"]),
        "active": active,
        "inactive": max(0, total_users - active),
    }


def _parse(s):
    if not s:
        return None
    try:
        return ensure_aware(datetime.fromisoformat(s))
    except (ValueError, TypeError):
        return None


@api_router.get("/admin/revenue")
async def admin_revenue(user: dict = Depends(require_owner)):
    paid = await db.payments.find({"status": "paid"}, {"_id": 0}).to_list(100000)
    month = now_utc().strftime("%Y-%m")
    live = [p for p in paid if p.get("mode") != "test"]
    def total(rows): return round(sum(p["amount"] for p in rows), 2)
    bizs = await db.businesses.find({}, {"_id": 0}).to_list(100000)
    by_plan = {k: 0 for k in ("basic", "standard", "pro")}
    expiring = []
    soon = now_utc() + timedelta(days=7)
    for b in bizs:
        if b.get("plan") in by_plan and not paid_plan_expired(b):
            by_plan[b["plan"]] += 1
            end = plan_end_dt(b)
            if end and end <= soon:
                expiring.append({"business": b.get("name"), "plan": b["plan"], "plan_end": end.isoformat()})
    recent = sorted(paid, key=lambda p: p.get("paid_at") or "", reverse=True)[:15]
    return {"revenue_all_time": total(live), "revenue_this_month": total([p for p in live if (p.get("paid_at") or "")[:7] == month]),
            "test_payments_total": total([p for p in paid if p.get("mode") == "test"]),
            "payments_count": len(live), "active_by_plan": by_plan, "expiring_soon": expiring[:20],
            "recent": [{"plan": p["plan"], "months": p["months"], "amount": p["amount"], "mode": p.get("mode"),
                        "paid_at": p.get("paid_at")} for p in recent]}


@api_router.get("/admin/users")
async def admin_users(owner: dict = Depends(require_owner)):
    businesses = await db.businesses.find({}, {"_id": 0}).to_list(100000)
    users_by_id = {u["user_id"]: u for u in await db.users.find({}, {"_id": 0}).to_list(100000)}
    result = []
    for b in businesses:
        u = users_by_id.get(b["user_id"], {})
        ti = trial_info(b)
        result.append({
            "user_id": b["user_id"], "business_name": b.get("name"), "type": b.get("type"),
            "email": u.get("email") or u.get("phone"), "created_at": b.get("created_at"), "plan": b.get("plan", "trial"),
            "trial_end": ti["trial_end"], "days_left": ti["days_left"], "expired": ti["expired"],
            "last_active": b.get("last_active"),
        })
    result.sort(key=lambda x: x.get("created_at") or "", reverse=True)
    return {"users": result}


@api_router.put("/admin/users/{user_id}/plan")
async def admin_set_plan(user_id: str, payload: PlanIn, owner: dict = Depends(require_owner)):
    # a plan you set by hand has no end date (any old paid end date is cleared)
    res = await db.businesses.update_one({"user_id": user_id}, {"$set": {"plan": payload.plan}, "$unset": {"plan_end": ""}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Business not found")
    return {"ok": True, "plan": payload.plan}


@api_router.put("/admin/users/{user_id}/extend-trial")
async def admin_extend_trial(user_id: str, payload: ExtendTrialIn, owner: dict = Depends(require_owner)):
    business = await db.businesses.find_one({"user_id": user_id}, {"_id": 0})
    if not business:
        raise HTTPException(status_code=404, detail="Business not found")
    current_end = _parse(business.get("trial_end")) or now_utc()
    base = max(current_end, now_utc())
    new_end = base + timedelta(days=payload.days)
    await db.businesses.update_one({"user_id": user_id},
                                   {"$set": {"plan": "trial", "trial_end": new_end.isoformat()}})
    return {"ok": True, "trial_end": new_end.isoformat()}


@api_router.get("/")
async def root():
    return {"message": f"{APP_NAME} API"}


app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def startup():
    # email/phone are optional (a phone-only user has no email), so uniqueness only applies when present
    try:
        await db.users.drop_index("email_1")
    except Exception:
        pass
    await db.users.create_index("email", unique=True, name="email_unique_partial",
                                partialFilterExpression={"email": {"$type": "string"}})
    await db.users.create_index("phone", unique=True, name="phone_unique_partial",
                                partialFilterExpression={"phone": {"$type": "string"}})
    await db.users.create_index("user_id", unique=True)
    await db.user_sessions.create_index("session_token", unique=True)
    await db.user_sessions.create_index("user_id")
    await db.user_sessions.create_index("expires_at", expireAfterSeconds=0)
    await db.businesses.create_index("user_id", unique=True)
    await db.sales.create_index("user_id")
    await db.expenses.create_index("user_id")
    await db.products.create_index("user_id")
    logger.info("%s API started. Owner: %s", APP_NAME, OWNER_EMAIL or "(not set)")


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
