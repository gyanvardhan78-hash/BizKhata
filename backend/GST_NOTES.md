# GST in Dhan Rakshak (3E) - what it does and what it does not

**Plan:** GST is part of the **Pro** plan. To test, set your test account to Pro in Admin.

## Turn it on
Settings > GST: switch on, enter your 15-character GSTIN (checked, including its last letter), choose
**Regular** (tax invoice) or **Composition** (bill of supply, no tax charged), and say whether the prices you type
**include** GST (usual for shops) or not.

## What changes once it is on
- **Products:** pick a GST rate (0, 0.25, 3, 5, 12, 18, 28 %) and an optional HSN/SAC code.
- **Customers:** an optional customer GSTIN (business customers).
- **Bills:** the tax is worked out on the server and shown live while you make the bill.
  Same state as you (or no customer GSTIN) = CGST + SGST. A customer GSTIN from ANOTHER state = IGST.
  A discount is spread over the items before tax. Every part adds up to the paisa.
- **Bill / PDF:** "TAX INVOICE" (or "BILL OF SUPPLY") with both GSTINs, place of supply, HSN, rate, taxable value,
  CGST/SGST/IGST and the amount in words.
- **Reports > GST Report:** by month: totals by rate, business (B2B) invoices, other (B2C) totals, HSN summary,
  PDF and Excel export.

## Honest limits
- It is a **helper summary**, not a filed return. Give the Excel to your accountant before filing GSTR-1 / GSTR-3B.
- Only **bills** carry a tax split. Quick sales made with "Add Sale" have none and are listed as "not included".
- No credit notes / returns, no e-invoice (IRN/QR) and no e-way bill yet.
- No purchase-side input tax credit tracking yet.
- Bill numbers run INV-0001, INV-0002... without a financial-year reset. Ask your accountant if you need a series per year.
- Reverse charge, cess and exports are not handled.
