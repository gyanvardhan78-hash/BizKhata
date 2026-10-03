"""End-to-end backend tests for BizKhata (iteration 1)."""
import os
import pytest
import requests
from datetime import datetime, timezone, timedelta

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://bizkhata-v1.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"
OWNER = "OWNER_TEST_TOKEN"
CUST = "CUST_TEST_TOKEN"


def h(token):
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


# ---------------- AUTH ----------------
class TestAuth:
    def test_me_owner(self):
        r = requests.get(f"{API}/auth/me", headers=h(OWNER))
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["is_owner"] is True
        assert d["role"] == "owner"
        assert d["email"] == "gyanvardhan78@gmail.com"

    def test_me_customer(self):
        r = requests.get(f"{API}/auth/me", headers=h(CUST))
        assert r.status_code == 200, r.text
        assert r.json()["role"] == "customer"

    def test_me_no_token(self):
        assert requests.get(f"{API}/auth/me").status_code == 401

    def test_me_invalid(self):
        assert requests.get(f"{API}/auth/me", headers=h("INVALID_XX")).status_code == 401


# ---------------- RBAC ----------------
class TestRBAC:
    def test_customer_blocked_admin_stats(self):
        assert requests.get(f"{API}/admin/stats", headers=h(CUST)).status_code == 403

    def test_customer_blocked_admin_users(self):
        assert requests.get(f"{API}/admin/users", headers=h(CUST)).status_code == 403

    def test_owner_admin_stats(self):
        r = requests.get(f"{API}/admin/stats", headers=h(OWNER))
        assert r.status_code == 200
        d = r.json()
        for k in ("total_users", "signups", "by_type", "by_plan", "trial_users", "active", "inactive"):
            assert k in d
        assert set(d["signups"].keys()) >= {"today", "last_7", "last_30"}

    def test_owner_admin_users(self):
        r = requests.get(f"{API}/admin/users", headers=h(OWNER))
        assert r.status_code == 200
        assert "users" in r.json()

    def test_owner_no_business_dashboard(self):
        assert requests.get(f"{API}/dashboard", headers=h(OWNER)).status_code == 403

    def test_owner_no_business_sales(self):
        assert requests.get(f"{API}/sales", headers=h(OWNER)).status_code == 403


# ---------------- PROFILE ----------------
class TestProfile:
    def test_profile_customer(self):
        r = requests.get(f"{API}/profile", headers=h(CUST))
        assert r.status_code == 200
        d = r.json()
        assert d["needs_onboarding"] is False
        assert d["business"]["type"] == "medical"
        assert d["business"]["settings"]["batch_enabled"] is True
        assert d["business"]["settings"]["expiry_enabled"] is True

    def test_profile_owner(self):
        r = requests.get(f"{API}/profile", headers=h(OWNER))
        assert r.status_code == 200
        d = r.json()
        assert d["is_owner"] is True
        assert d["needs_onboarding"] is False


# ---------------- SALES CRUD + STOCK ----------------
class TestSalesStock:
    def test_create_sale_reduces_stock_and_crud(self):
        today = datetime.now(timezone.utc).date().isoformat()
        # make a product
        prod_payload = {"name": "TEST_Widget", "unit": "pcs", "purchase_price": 10, "selling_price": 20,
                        "quantity": 50, "low_stock_level": 5}
        r = requests.post(f"{API}/products", json=prod_payload, headers=h(CUST))
        assert r.status_code == 200, r.text
        pid = r.json()["id"]

        # create sale with qty 4
        sale_payload = {"date": today, "amount": 80, "product_id": pid, "quantity": 4,
                        "payment_mode": "cash"}
        r = requests.post(f"{API}/sales", json=sale_payload, headers=h(CUST))
        assert r.status_code == 200, r.text
        sid = r.json()["id"]
        assert r.json()["product_name"] == "TEST_Widget"

        # verify stock reduced to 46
        plist = requests.get(f"{API}/products", headers=h(CUST)).json()["items"]
        p = next(x for x in plist if x["id"] == pid)
        assert p["quantity"] == 46

        # update sale with qty 2 -> stock should become 48
        upd = {**sale_payload, "quantity": 2, "amount": 40}
        r = requests.put(f"{API}/sales/{sid}", json=upd, headers=h(CUST))
        assert r.status_code == 200, r.text
        plist = requests.get(f"{API}/products", headers=h(CUST)).json()["items"]
        p = next(x for x in plist if x["id"] == pid)
        assert p["quantity"] == 48, f"expected 48 got {p['quantity']}"

        # delete sale -> stock restored to 50
        r = requests.delete(f"{API}/sales/{sid}", headers=h(CUST))
        assert r.status_code == 200
        plist = requests.get(f"{API}/products", headers=h(CUST)).json()["items"]
        p = next(x for x in plist if x["id"] == pid)
        assert p["quantity"] == 50

        # cleanup product
        requests.delete(f"{API}/products/{pid}", headers=h(CUST))

    def test_sales_list_filters(self):
        for f in ("today", "week", "month"):
            r = requests.get(f"{API}/sales", params={"filter": f}, headers=h(CUST))
            assert r.status_code == 200
            d = r.json()
            assert "items" in d and "total" in d and "count" in d


# ---------------- EXPENSES ----------------
class TestExpenses:
    def test_custom_category_and_crud(self):
        today = datetime.now(timezone.utc).date().isoformat()
        r = requests.post(f"{API}/categories", json={"name": "TEST_cat_internet"}, headers=h(CUST))
        assert r.status_code == 200
        assert "TEST_cat_internet" in r.json()["custom"]

        r = requests.post(f"{API}/expenses", json={"date": today, "amount": 123.45,
                                                   "category": "TEST_cat_internet", "payment_mode": "upi"},
                          headers=h(CUST))
        assert r.status_code == 200, r.text
        eid = r.json()["id"]

        upd = {"date": today, "amount": 200, "category": "TEST_cat_internet", "payment_mode": "cash"}
        r = requests.put(f"{API}/expenses/{eid}", json=upd, headers=h(CUST))
        assert r.status_code == 200
        assert r.json()["amount"] == 200

        r = requests.delete(f"{API}/expenses/{eid}", headers=h(CUST))
        assert r.status_code == 200


# ---------------- INVENTORY ----------------
class TestInventory:
    def test_products_limit_and_alerts(self):
        r = requests.get(f"{API}/products", headers=h(CUST))
        assert r.status_code == 200
        d = r.json()
        assert d["limit"] == 100

        r = requests.get(f"{API}/products/alerts", headers=h(CUST))
        assert r.status_code == 200
        for k in ("low_stock", "expiring", "expired"):
            assert k in r.json()

    def test_product_search(self):
        p = {"name": "TEST_SearchMe", "unit": "pcs", "purchase_price": 1, "selling_price": 2,
             "quantity": 1, "low_stock_level": 0}
        pid = requests.post(f"{API}/products", json=p, headers=h(CUST)).json()["id"]
        r = requests.get(f"{API}/products", params={"search": "searchme"}, headers=h(CUST))
        assert any(x["id"] == pid for x in r.json()["items"])
        requests.delete(f"{API}/products/{pid}", headers=h(CUST))


# ---------------- REPORTS ----------------
class TestReports:
    def test_report_shape_and_math(self):
        r = requests.get(f"{API}/reports", params={"filter": "month"}, headers=h(CUST))
        assert r.status_code == 200
        d = r.json()
        for k in ("total_sales", "total_expenses", "net_profit", "margin",
                  "timeseries", "category_breakdown"):
            assert k in d
        assert round(d["total_sales"] - d["total_expenses"], 2) == d["net_profit"]


# ---------------- VALIDATION ----------------
class TestValidation:
    def test_negative_sale_amount(self):
        today = datetime.now(timezone.utc).date().isoformat()
        r = requests.post(f"{API}/sales",
                          json={"date": today, "amount": -10, "payment_mode": "cash"}, headers=h(CUST))
        assert r.status_code == 422

    def test_empty_product_name(self):
        r = requests.post(f"{API}/products",
                          json={"name": "", "unit": "pcs"}, headers=h(CUST))
        assert r.status_code == 422

    def test_negative_product_price(self):
        r = requests.post(f"{API}/products",
                          json={"name": "x", "unit": "pcs", "purchase_price": -1}, headers=h(CUST))
        assert r.status_code == 422


# ---------------- CSV EXPORT ----------------
class TestCSVExport:
    @pytest.mark.parametrize("kind,header", [
        ("sales", "Date,Amount,Product"),
        ("expenses", "Date,Amount,Category"),
        ("inventory", "Name,Unit,PurchasePrice"),
    ])
    def test_export(self, kind, header):
        r = requests.get(f"{API}/export", params={"kind": kind}, headers=h(CUST))
        assert r.status_code == 200
        assert r.text.splitlines()[0].startswith(header)


# ---------------- DEMO ----------------
class TestDemo:
    def test_load_and_clear(self):
        assert requests.post(f"{API}/demo/load", headers=h(CUST)).status_code == 200
        assert requests.post(f"{API}/demo/clear", headers=h(CUST)).status_code == 200


# ---------------- ADMIN MUTATIONS ----------------
class TestAdminMutations:
    def test_change_plan_and_restore(self):
        r = requests.put(f"{API}/admin/users/user_cust_test/plan",
                         json={"plan": "basic"}, headers=h(OWNER))
        assert r.status_code == 200, r.text
        assert r.json()["plan"] == "basic"
        # restore to trial
        r = requests.put(f"{API}/admin/users/user_cust_test/plan",
                         json={"plan": "trial"}, headers=h(OWNER))
        assert r.status_code == 200

    def test_extend_trial(self):
        r = requests.put(f"{API}/admin/users/user_cust_test/extend-trial",
                         json={"days": 7}, headers=h(OWNER))
        assert r.status_code == 200, r.text
        assert "trial_end" in r.json()

    def test_admin_stats_shapes(self):
        d = requests.get(f"{API}/admin/stats", headers=h(OWNER)).json()
        assert isinstance(d["by_type"], list)
        assert isinstance(d["by_plan"], list)
        for row in d["by_type"]:
            assert set(row.keys()) == {"type", "count"}
        for row in d["by_plan"]:
            assert set(row.keys()) == {"plan", "count"}


# ---------------- ADMIN PRIVACY ----------------
class TestAdminPrivacy:
    def test_admin_users_no_individual_entries(self):
        d = requests.get(f"{API}/admin/users", headers=h(OWNER)).json()
        for u in d["users"]:
            # should not expose granular transaction/product data
            forbidden = {"sales", "expenses", "products", "transactions"}
            assert not (set(u.keys()) & forbidden)

    def test_admin_stats_no_individual_entries(self):
        d = requests.get(f"{API}/admin/stats", headers=h(OWNER)).json()
        forbidden = {"sales", "expenses", "products"}
        assert not (set(d.keys()) & forbidden)


# ---------------- TRIAL LOCK ----------------
class TestTrialLock:
    def test_trial_ended_locks_writes_but_allows_reads(self):
        """Manually push trial_end into the past via admin extend with negative days? No.
        Use direct mongo via a brief sync pymongo call."""
        from pymongo import MongoClient
        mc = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))
        db = mc[os.environ.get("DB_NAME", "test_database")]
        try:
            db.businesses.update_one(
                {"user_id": "user_cust_test"},
                {"$set": {"plan": "trial",
                          "trial_end": (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()}})

            # Reads should still work
            assert requests.get(f"{API}/dashboard", headers=h(CUST)).status_code == 200
            assert requests.get(f"{API}/sales", headers=h(CUST)).status_code == 200

            # profile.can_edit must be False
            prof = requests.get(f"{API}/profile", headers=h(CUST)).json()
            assert prof.get("can_edit") is False

            today = datetime.now(timezone.utc).date().isoformat()
            # Writes blocked
            r = requests.post(f"{API}/sales",
                              json={"date": today, "amount": 10, "payment_mode": "cash"}, headers=h(CUST))
            assert r.status_code == 403 and "trial_ended" in r.text
            r = requests.post(f"{API}/expenses",
                              json={"date": today, "amount": 10, "category": "rent", "payment_mode": "cash"},
                              headers=h(CUST))
            assert r.status_code == 403
            r = requests.post(f"{API}/products",
                              json={"name": "x", "unit": "pcs"}, headers=h(CUST))
            assert r.status_code == 403
        finally:
            # Restore future trial_end
            future = (datetime.now(timezone.utc) + timedelta(days=11)).isoformat()
            db.businesses.update_one({"user_id": "user_cust_test"},
                                     {"$set": {"plan": "trial", "trial_end": future}})
            mc.close()
