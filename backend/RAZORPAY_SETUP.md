# Razorpay setup (Dhan Ki Chori)

1. Create a Razorpay account and open the Dashboard. Start in **Test Mode**.
2. Settings > API Keys > Generate Key. Copy the **Key Id** (rzp_test_...) and **Key Secret**.
3. On Render (your backend service > Environment) add:
   - `RAZORPAY_KEY_ID`      = rzp_test_...
   - `RAZORPAY_KEY_SECRET`  = the secret
   - `RAZORPAY_WEBHOOK_SECRET` = any long random text you choose (used in step 5)
   - `PUBLIC_BASE_URL` = your Render address, e.g. https://bizkhata.onrender.com (optional)
4. Redeploy. In the app, Plans > Pay. Use Razorpay's test UPI/cards (Dashboard > Test Mode shows them).
5. Webhook (backup confirmation): Dashboard > Settings > Webhooks > Add. URL:
   `https://YOUR-RENDER-ADDRESS/api/payments/webhook`, secret = the same `RAZORPAY_WEBHOOK_SECRET`,
   event = **payment_link.paid**.
6. Going live: finish Razorpay KYC, generate **Live** keys (rzp_live_...), replace the two key values on Render,
   redeploy. No code change is needed. Test-mode payments never count as revenue in the Admin screen.
