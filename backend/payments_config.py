"""Razorpay configuration (Stage 3 will use this to take subscription payments).

Nothing here talks to Razorpay yet. It only reads your keys from environment
variables so the keys never live in the code or in GitHub.

Set these on Render (Environment tab):
  RAZORPAY_KEY_ID          e.g. rzp_test_xxxxxxxxxxxx   (test)  or  rzp_live_xxxxxxxxxxxx  (live)
  RAZORPAY_KEY_SECRET      the secret that belongs to that key id
  RAZORPAY_WEBHOOK_SECRET  (optional, needed later to confirm payments automatically)

Test or Live mode is decided by the key itself: a key starting with rzp_test_ is
Test mode, one starting with rzp_live_ is Live mode. To switch, replace the two
values on Render and redeploy. No code change is needed.
"""
import os
from typing import Optional

RAZORPAY_API_BASE = "https://api.razorpay.com/v1"


def get_razorpay_config() -> dict:
    key_id = (os.environ.get("RAZORPAY_KEY_ID") or "").strip()
    key_secret = (os.environ.get("RAZORPAY_KEY_SECRET") or "").strip()
    webhook_secret = (os.environ.get("RAZORPAY_WEBHOOK_SECRET") or "").strip()

    mode: Optional[str] = None
    problem: Optional[str] = None
    if key_id.startswith("rzp_test_"):
        mode = "test"
    elif key_id.startswith("rzp_live_"):
        mode = "live"
    elif key_id:
        problem = "RAZORPAY_KEY_ID must start with rzp_test_ or rzp_live_"

    if key_id and not key_secret:
        problem = problem or "RAZORPAY_KEY_SECRET is missing"

    return {
        "key_id": key_id,
        "key_secret": key_secret,          # never send this to the app
        "webhook_secret": webhook_secret,  # never send this to the app
        "mode": mode,
        "configured": bool(mode and key_secret and not problem),
        "problem": problem,
    }


def public_razorpay_status() -> dict:
    """Safe to return to the app: no secrets."""
    c = get_razorpay_config()
    return {
        "provider": "razorpay",
        "configured": c["configured"],
        "mode": c["mode"],
        "key_id": c["key_id"] if c["configured"] else None,
        "webhook_ready": bool(c["webhook_secret"]),
        "problem": c["problem"],
    }


# ---------------------------------------------------------------------------
# Talking to Razorpay (REST, no extra Python package needed)
# ---------------------------------------------------------------------------
import hashlib
import hmac

import httpx


class RazorpayError(Exception):
    def __init__(self, status: int, body: str):
        super().__init__(f"Razorpay error {status}: {body}")
        self.status = status
        self.body = body


async def razorpay_request(method: str, path: str, json: Optional[dict] = None) -> dict:
    cfg = get_razorpay_config()
    if not cfg["configured"]:
        raise RazorpayError(503, "not_configured")
    async with httpx.AsyncClient(timeout=25) as client:
        r = await client.request(method, RAZORPAY_API_BASE + path, auth=(cfg["key_id"], cfg["key_secret"]), json=json)
    if r.status_code >= 400:
        raise RazorpayError(r.status_code, r.text[:300])
    return r.json()


def verify_payment_link_signature(link_id: str, reference_id: str, status: str, payment_id: str, signature: str) -> bool:
    secret = get_razorpay_config()["key_secret"]
    if not secret or not signature:
        return False
    msg = f"{link_id}|{reference_id}|{status}|{payment_id}"
    expected = hmac.new(secret.encode(), msg.encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)


def verify_webhook_signature(raw_body: bytes, signature: str) -> bool:
    secret = get_razorpay_config()["webhook_secret"]
    if not secret or not signature:
        return False
    expected = hmac.new(secret.encode(), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)
