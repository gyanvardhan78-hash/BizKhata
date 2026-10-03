import asyncio, os
from datetime import datetime, timezone, timedelta
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
from pathlib import Path

load_dotenv(Path('/app/backend/.env'))
client = AsyncIOMotorClient(os.environ['MONGO_URL'])
db = client[os.environ['DB_NAME']]

async def main():
    now = datetime.now(timezone.utc)
    # Owner
    await db.users.update_one({"email": "gyanvardhan78@gmail.com"},
        {"$set": {"user_id": "user_owner_test", "email": "gyanvardhan78@gmail.com",
                  "name": "Owner", "role": "owner", "created_at": now.isoformat()}}, upsert=True)
    await db.user_sessions.update_one({"session_token": "OWNER_TEST_TOKEN"},
        {"$set": {"session_token": "OWNER_TEST_TOKEN", "user_id": "user_owner_test",
                  "created_at": now, "expires_at": now + timedelta(days=7)}}, upsert=True)
    # Customer
    await db.users.update_one({"email": "shop1@test.com"},
        {"$set": {"user_id": "user_cust_test", "email": "shop1@test.com",
                  "name": "Shop One", "role": "customer", "created_at": now.isoformat()}}, upsert=True)
    await db.user_sessions.update_one({"session_token": "CUST_TEST_TOKEN"},
        {"$set": {"session_token": "CUST_TEST_TOKEN", "user_id": "user_cust_test",
                  "created_at": now, "expires_at": now + timedelta(days=7)}}, upsert=True)
    print("seeded")

asyncio.run(main())
