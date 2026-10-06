import { Platform } from "react-native";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

import { formatDate, formatMoney } from "@/src/utils/format";

export type BillItem = { name: string; unit?: string | null; quantity: number; price: number; amount: number };
export type Bill = {
  id: string;
  bill_no: string;
  date: string;
  items: BillItem[];
  subtotal: number;
  discount: number;
  total: number;
  payment_mode: string;
  customer_name?: string | null;
  note?: string | null;
};
export type BillBusiness = { name?: string | null; phone?: string | null; address?: string | null };
type Tr = (key: string, params?: Record<string, string | number>) => string;

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

const qtyText = (n: number) => (Math.round(n * 1000) / 1000).toString();

export function buildBillHtml(bill: Bill, biz: BillBusiness, t: Tr): string {
  const rows = bill.items
    .map(
      (i) => `<tr>
        <td>${esc(i.name)}</td>
        <td class="r">${qtyText(i.quantity)}${i.unit ? " " + esc(i.unit) : ""}</td>
        <td class="r">${esc(formatMoney(i.price))}</td>
        <td class="r">${esc(formatMoney(i.amount))}</td></tr>`,
    )
    .join("");
  const unpaid =
    bill.payment_mode === "credit"
      ? `<p class="unpaid">${esc(t("bill.unpaid", { amount: formatMoney(bill.total) }))}</p>`
      : `<p class="muted">${esc(t("bill.paid_by"))}: ${esc(t(`payment.${bill.payment_mode}`))}</p>`;
  return `<!doctype html><html><head><meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <style>
    body{font-family:-apple-system,Roboto,"Noto Sans","Noto Sans Devanagari",Arial,sans-serif;color:#0F172A;padding:28px;font-size:14px}
    h1{margin:0;font-size:26px;color:#1D4ED8}
    .muted{color:#64748B;margin:2px 0}
    .head{border-bottom:2px solid #2563EB;padding-bottom:12px;margin-bottom:14px}
    .meta{display:flex;justify-content:space-between;margin:10px 0 16px}
    table{width:100%;border-collapse:collapse}
    th{background:#DBEAFE;color:#1E3A8A;text-align:left;padding:8px;font-size:13px}
    td{padding:8px;border-bottom:1px solid #E2E8F0;vertical-align:top}
    .r{text-align:right;white-space:nowrap}
    th.r{text-align:right}
    .totals{margin-top:14px;margin-left:auto;width:60%}
    .totals div{display:flex;justify-content:space-between;padding:4px 0}
    .grand{font-weight:800;font-size:18px;border-top:2px solid #0F172A;margin-top:6px;padding-top:8px!important}
    .unpaid{color:#DC2626;font-weight:700;margin-top:14px}
    .thanks{text-align:center;margin-top:30px;color:#64748B}
  </style></head><body>
  <div class="head">
    <h1>${esc(biz.name || "Dhan Ki Chori")}</h1>
    ${biz.address ? `<p class="muted">${esc(biz.address)}</p>` : ""}
    ${biz.phone ? `<p class="muted">${esc(biz.phone)}</p>` : ""}
  </div>
  <div class="meta">
    <div><strong>${esc(t("bill.invoice"))}</strong><br/>${esc(t("bill.bill_no"))} ${esc(bill.bill_no)}<br/>${esc(t("bill.date"))}: ${esc(formatDate(bill.date))}</div>
    <div style="text-align:right">${bill.customer_name ? `<strong>${esc(t("bill.sold_to"))}</strong><br/>${esc(bill.customer_name)}` : ""}</div>
  </div>
  <table>
    <thead><tr><th>${esc(t("bill.items"))}</th><th class="r">${esc(t("bill.qty"))}</th><th class="r">${esc(t("bill.rate"))}</th><th class="r">${esc(t("bill.amount"))}</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="totals">
    <div><span>${esc(t("bill.subtotal"))}</span><span>${esc(formatMoney(bill.subtotal))}</span></div>
    ${bill.discount > 0 ? `<div><span>${esc(t("bill.discount"))}</span><span>- ${esc(formatMoney(bill.discount))}</span></div>` : ""}
    <div class="grand"><span>${esc(t("bill.total"))}</span><span>${esc(formatMoney(bill.total))}</span></div>
  </div>
  ${unpaid}
  ${bill.note ? `<p class="muted">${esc(bill.note)}</p>` : ""}
  <p class="thanks">${esc(t("bill.thanks"))}</p>
  </body></html>`;
}

// Makes a PDF on the phone and opens the share sheet (WhatsApp, Gmail, Drive, ...).
export async function shareBillPdf(bill: Bill, biz: BillBusiness, t: Tr): Promise<void> {
  const html = buildBillHtml(bill, biz, t);
  if (Platform.OS === "web") {
    await Print.printAsync({ html });
    return;
  }
  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: bill.bill_no, UTI: "com.adobe.pdf" });
  } else {
    await Print.printAsync({ html });
  }
}
