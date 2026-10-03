from fastapi import FastAPI, APIRouter, Depends, HTTPException, Header, Query
from fastapi.responses import PlainTextResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import io
import csv
import logging
import uuid
from pathlib import Path
from pydantic import BaseModel, Field, field_validator
from typing import List, Optional, Literal
from datetime import datetime, timezone, timedelta, date

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

OWNER_EMAIL = os.environ.get('OWNER_EMAIL', '').strip().lower()
EMERGENT_AUTH_URL = "https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data"

app = FastAPI()
api_router = APIRouter(prefix="/api")

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Plan / feature-flag config. Central map so features can be locked later
# without rewriting screens. V1: trial == full Basic.
# ---------------------------------------------------------------------------
PLANS = {
    "trial": {"label": "Trial", "max_products": 100, "max_users": 1,
              "features": ["sales", "expenses", "inventory", "reports", "export"]},
    "basic": {"label": "Basic", "max_products": 100, "max_users": 1,
              "features": ["sales", "expenses", "inventory", "reports", "export"]},
    "standard": {"label": "Standard", "max_products": 1000, "max_users": 3,
                 "features": ["sales", "expenses", "inventory", "reports", "export"]},
    "pro": {"label": "Pro", "max_products": 100000, "max_users": 10,
            "features": ["sales", "expenses", "inventory", "reports", "export"]},
}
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


def can_edit(is_owner: bool, business: Optional[dict]) -> bool:
    if is_owner:
        return True
    if not business:
        return False
    if business.get("plan") in ("basic", "standard", "pro"):
        return True
    # trial
    return not trial_info(business)["expired"]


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
    return (user.get("email", "").strip().lower() == OWNER_EMAIL) or user.get("role") == "owner"


async def require_owner(user: dict = Depends(get_current_user)) -> dict:
    if not is_owner_user(user):
        raise HTTPException(status_code=403, detail="Owner access only")
    return user


async def get_business(user: dict) -> Optional[dict]:
    return await db.businesses.find_one({"user_id": user["user_id"]}, {"_id": 0})


async def touch_active(user_id: str):
    await db.businesses.update_one({"user_id": user_id}, {"$set": {"last_active": now_utc().isoformat()}})


async def require_customer_edit(user: dict = Depends(get_current_user)) -> dict:
    """Customer dependency that also enforces trial/edit lock on writes."""
    if is_owner_user(user):
        raise HTTPException(status_code=403, detail="Owner has no business data")
    business = await get_business(user)
    if not business:
        raise HTTPException(status_code=400, detail="Complete onboarding first")
    if not can_edit(False, business):
        raise HTTPException(status_code=403, detail="trial_ended")
    return user


async def require_customer(user: dict = Depends(get_current_user)) -> dict:
    if is_owner_user(user):
        raise HTTPException(status_code=403, detail="Owner has no business data")
    business = await get_business(user)
    if not business:
        raise HTTPException(status_code=400, detail="Complete onboarding first")
    return user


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
class SessionIn(BaseModel):
    session_id: str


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


class SaleIn(BaseModel):
    date: str
    amount: float
    product_id: Optional[str] = None
    quantity: Optional[float] = None
    payment_mode: Literal["cash", "upi", "card", "credit"]
    customer_name: Optional[str] = None
    note: Optional[str] = None

    @field_validator("amount")
    @classmethod
    def amount_positive(cls, v):
        if v is None or v <= 0:
            raise ValueError("Amount must be greater than 0")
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

    @field_validator("name")
    @classmethod
    def name_req(cls, v):
        if not v or not v.strip():
            raise ValueError("Product name required")
        return v.strip()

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
@api_router.post("/auth/session")
async def auth_session(payload: SessionIn):
    import httpx
    async with httpx.AsyncClient(timeout=30) as http:
        resp = await http.get(EMERGENT_AUTH_URL, headers={"X-Session-ID": payload.session_id})
    if resp.status_code != 200:
        raise HTTPException(status_code=401, detail="Invalid session")
    data = resp.json()
    email = (data.get("email") or "").strip().lower()
    name = data.get("name") or email.split("@")[0]
    picture = data.get("picture")
    session_token = data.get("session_token")
    if not email or not session_token:
        raise HTTPException(status_code=401, detail="Invalid session data")

    existing = await db.users.find_one({"email": email}, {"_id": 0})
    role = "owner" if email == OWNER_EMAIL else "customer"
    if existing:
        user_id = existing["user_id"]
        await db.users.update_one({"user_id": user_id},
                                  {"$set": {"name": name, "picture": picture, "role": role}})
        user = {**existing, "name": name, "picture": picture, "role": role}
    else:
        user_id = new_id("user")
        user = {"user_id": user_id, "email": email, "name": name,
                "picture": picture, "role": role, "created_at": now_utc().isoformat()}
        await db.users.insert_one(dict(user))

    await db.user_sessions.insert_one({
        "session_token": session_token,
        "user_id": user_id,
        "created_at": now_utc(),
        "expires_at": now_utc() + timedelta(days=7),
    })
    user.pop("_id", None)
    return {"session_token": session_token, "user": user}


def public_user(user: dict) -> dict:
    return {
        "user_id": user["user_id"], "email": user["email"], "name": user.get("name"),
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
async def get_profile(user: dict = Depends(get_current_user)):
    owner = is_owner_user(user)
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
        "user": public_user(user), "is_owner": False, "needs_onboarding": False,
        "business": business, "trial": ti, "plan": plan,
        "features": PLANS.get(plan, PLANS["trial"]),
        "can_edit": can_edit(False, business),
        "plans_config": PLANS,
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
    await db.businesses.update_one(
        {"user_id": user["user_id"]},
        {"$set": {"settings.batch_enabled": payload.batch_enabled,
                  "settings.expiry_enabled": payload.expiry_enabled}})
    return {"batch_enabled": payload.batch_enabled, "expiry_enabled": payload.expiry_enabled}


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
    return {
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
    doc = {"id": new_id("sale"), "user_id": uid, **payload.model_dump(),
           "product_name": None, "created_at": now_utc().isoformat(), "deleted_at": None}
    if payload.product_id:
        product = await db.products.find_one({"id": payload.product_id, "user_id": uid, "deleted_at": None}, {"_id": 0})
        if not product:
            raise HTTPException(status_code=400, detail="Product not found")
        qty = payload.quantity or 0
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
    # restore previous stock
    if existing.get("product_id") and existing.get("quantity"):
        await db.products.update_one({"id": existing["product_id"], "user_id": uid},
                                     {"$inc": {"quantity": existing["quantity"]}})
    update = payload.model_dump()
    update["product_name"] = None
    if payload.product_id:
        product = await db.products.find_one({"id": payload.product_id, "user_id": uid, "deleted_at": None}, {"_id": 0})
        if not product:
            raise HTTPException(status_code=400, detail="Product not found")
        update["product_name"] = product["name"]
        if payload.quantity:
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
        rows = [r for r in rows if s in r.get("name", "").lower()]
    rows.sort(key=lambda x: x.get("name", "").lower())
    plan = (await get_business(user)).get("plan", "trial")
    limit = PLANS.get(plan, PLANS["trial"])["max_products"]
    return {"items": rows, "count": len(rows), "limit": limit}


@api_router.get("/products/alerts")
async def product_alerts(user: dict = Depends(require_customer)):
    return await product_alerts_for(user["user_id"])


@api_router.post("/products")
async def create_product(payload: ProductIn, user: dict = Depends(require_customer_edit)):
    uid = user["user_id"]
    business = await get_business(user)
    plan = business.get("plan", "trial")
    limit = PLANS.get(plan, PLANS["trial"])["max_products"]
    count = await db.products.count_documents({"user_id": uid, "deleted_at": None})
    if count >= limit:
        raise HTTPException(status_code=403, detail=f"product_limit:{limit}")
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
                 r.get("batch_number") or "", r.get("expiry_date") or ""] for r in rows]
        return rows_to_csv(["Name", "Unit", "PurchasePrice", "SellingPrice", "Quantity",
                            "LowStockLevel", "Batch", "Expiry"], data)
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
            "email": u.get("email"), "created_at": b.get("created_at"), "plan": b.get("plan", "trial"),
            "trial_end": ti["trial_end"], "days_left": ti["days_left"], "expired": ti["expired"],
            "last_active": b.get("last_active"),
        })
    result.sort(key=lambda x: x.get("created_at") or "", reverse=True)
    return {"users": result}


@api_router.put("/admin/users/{user_id}/plan")
async def admin_set_plan(user_id: str, payload: PlanIn, owner: dict = Depends(require_owner)):
    res = await db.businesses.update_one({"user_id": user_id}, {"$set": {"plan": payload.plan}})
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
    return {"message": "BizKhata API"}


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
    await db.users.create_index("email", unique=True)
    await db.users.create_index("user_id", unique=True)
    await db.user_sessions.create_index("session_token", unique=True)
    await db.user_sessions.create_index("user_id")
    await db.user_sessions.create_index("expires_at", expireAfterSeconds=0)
    await db.businesses.create_index("user_id", unique=True)
    await db.sales.create_index("user_id")
    await db.expenses.create_index("user_id")
    await db.products.create_index("user_id")
    logger.info("BizKhata API started. Owner: %s", OWNER_EMAIL or "(not set)")


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
