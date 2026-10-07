"""Password hashing and e-mail sending using only Python's standard library (no new packages)."""
import asyncio
import httpx
import hashlib
import hmac
import os
import smtplib
import ssl
from email.message import EmailMessage

PBKDF2_ITERATIONS = 200_000


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, iters, salt_hex, hash_hex = stored.split("$")
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), int(iters))
        return hmac.compare_digest(dk.hex(), hash_hex)
    except Exception:
        return False


def hash_code(code: str) -> str:
    """One-way hash for short-lived codes (password reset code, login code) kept in the database."""
    return hashlib.sha256(code.encode("utf-8")).hexdigest()


def smtp_configured() -> bool:
    return bool(os.environ.get("SMTP_HOST") and os.environ.get("SMTP_USER") and os.environ.get("SMTP_PASSWORD"))


def _send_sync(to: str, subject: str, body: str) -> None:
    host = os.environ["SMTP_HOST"]
    port = int(os.environ.get("SMTP_PORT", "587"))
    user = os.environ["SMTP_USER"]
    password = os.environ["SMTP_PASSWORD"]
    sender = os.environ.get("SMTP_FROM") or user
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = sender, to, subject
    msg.set_content(body)
    if port == 465:
        with smtplib.SMTP_SSL(host, port, context=ssl.create_default_context(), timeout=20) as s:
            s.login(user, password)
            s.send_message(msg)
    else:
        with smtplib.SMTP(host, port, timeout=20) as s:
            s.starttls(context=ssl.create_default_context())
            s.login(user, password)
            s.send_message(msg)


async def send_email(to: str, subject: str, body: str) -> None:
    await asyncio.to_thread(_send_sync, to, subject, body)


# ---------------------------------------------------------------------------
# Phone OTP (India, 10-digit mobile numbers)
# ---------------------------------------------------------------------------
import re as _re


def normalize_phone(raw: str):
    """'98765 43210', '+91 98765-43210', '09876543210' -> '919876543210'. Returns None if it is not a valid Indian mobile."""
    digits = _re.sub(r"\D", "", raw or "")
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) == 10 and digits[0] in "6789":
        return "91" + digits
    return None


def phone_test_numbers() -> dict:
    """PHONE_TEST_NUMBERS="9999900001:123456,9999900002:654321" -> fixed codes for chosen numbers (free testing, no SMS)."""
    out = {}
    for part in (os.environ.get("PHONE_TEST_NUMBERS") or "").split(","):
        if ":" in part:
            num, code = part.split(":", 1)
            n = normalize_phone(num.strip())
            if n and code.strip().isdigit():
                out[n] = code.strip()
    return out


def sms_provider() -> str:
    p = (os.environ.get("SMS_PROVIDER") or "").strip().lower()
    if p == "msg91" and os.environ.get("MSG91_AUTH_KEY") and os.environ.get("MSG91_TEMPLATE_ID"):
        return "msg91"
    return ""


def phone_login_enabled() -> bool:
    return bool(sms_provider() or phone_test_numbers())


async def send_sms_otp(phone: str, code: str) -> None:
    """Sends the OTP through the configured SMS company. Raises if the company refuses.
    MSG91 'OTP' API (https://docs.msg91.com). Written from MSG91's documented request format; test it in
    your MSG91 account before relying on it."""
    provider = sms_provider()
    if provider != "msg91":
        raise RuntimeError("no_sms_provider")
    async with httpx.AsyncClient(timeout=20) as client:
        r = await client.post(
            "https://control.msg91.com/api/v5/otp",
            params={"template_id": os.environ["MSG91_TEMPLATE_ID"], "mobile": phone,
                    "authkey": os.environ["MSG91_AUTH_KEY"], "otp": code},
            json={},
            headers={"Content-Type": "application/json"},
        )
    body = {}
    try:
        body = r.json()
    except Exception:
        pass
    if r.status_code >= 400 or str(body.get("type", "")).lower() == "error":
        raise RuntimeError(f"sms_failed:{r.status_code}")
