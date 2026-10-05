import { Platform } from "react-native";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

import { formatMoney } from "@/src/utils/format";

type Tr = (key: string, params?: Record<string, string | number>) => string;
const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

export function monthTitle(month: string, t: Tr): string {
  const n = parseInt(month.slice(5), 10);
  return `${t(`months.m${n}`)} ${month.slice(0, 4)}`;
}

export function buildMonthlyHtml(r: any, bizName: string, t: Tr): string {
  const row = (a: string, b: string, strong = false) =>
    `<tr${strong ? ' class="s"' : ""}><td>${esc(a)}</td><td class="r">${esc(b)}</td></tr>`;
  const modeName = (m: string) => (m === "credit" ? t("payment.credit") : t(`payment.${m}`));
  const sec = (title: string, rows: string) => `<h2>${esc(title)}</h2><table>${rows}</table>`;
  const catRows = r.expenses.by_category.map((c: any) => {
    const k = `categories.${c.category}`; const l = t(k);
    return row(l === k ? c.category : l, formatMoney(c.amount));
  }).join("");
  const owing = r.udhaar.top_owing.map((c: any) => row(`${c.name}${c.phone ? " (" + c.phone + ")" : ""} · ${t("alerts.days", { n: c.oldest_days ?? 0 })}`, formatMoney(c.balance))).join("");
  const prods = r.top_products.map((p: any) => row(`${p.name} (${p.quantity})`, formatMoney(p.amount))).join("");
  const b = r.udhaar.buckets;
  return `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <style>body{font-family:-apple-system,Roboto,"Noto Sans","Noto Sans Devanagari",Arial,sans-serif;color:#0F172A;padding:26px;font-size:13px}
  h1{margin:0;color:#1D4ED8;font-size:24px}h2{font-size:15px;margin:18px 0 6px;color:#1E3A8A;border-bottom:2px solid #DBEAFE;padding-bottom:4px}
  table{width:100%;border-collapse:collapse}td{padding:6px 4px;border-bottom:1px solid #E2E8F0}.r{text-align:right;white-space:nowrap}
  .s td{font-weight:800;font-size:15px}.muted{color:#64748B}</style></head><body>
  <h1>${esc(bizName)}</h1><div class="muted">${esc(t("mr.title"))} · ${esc(monthTitle(r.month, t))}${r.closed ? " · " + esc(t("mr.closed")) : ""}</div>
  ${sec(t("mr.sales"), row(t("mr.sales"), formatMoney(r.sales.total), true) + row(t("mr.bills", { n: r.sales.bills }), "") +
     ["cash", "upi", "card", "credit"].map((m) => row(modeName(m), formatMoney(r.sales.by_mode[m] ?? 0))).join(""))}
  ${sec(t("mr.profit"), row(t("mr.expenses"), formatMoney(r.expenses.total)) + row(t("mr.profit"), formatMoney(r.profit.net), true) + row(t("mr.margin"), r.profit.margin + "%"))}
  ${catRows ? sec(t("mr.expense_cats"), catRows) : ""}
  ${sec(t("mr.udhaar"), row(t("mr.given"), formatMoney(r.udhaar.credit_given)) + row(t("mr.received"), formatMoney(r.udhaar.received)) +
     row(t("mr.pending_end"), formatMoney(r.udhaar.pending_at_month_end), true) +
     row(t("mr.d0"), formatMoney(b.d0_30)) + row(t("mr.d31"), formatMoney(b.d31_60)) + row(t("mr.d61"), formatMoney(b.d61_90)) + row(t("mr.d90"), formatMoney(b.d90_plus)))}
  ${owing ? sec(t("mr.top_owing"), owing) : ""}
  ${sec(t("mr.payables"), row(t("mr.purchases"), formatMoney(r.payables.purchases_in_month)) + row(t("mr.paid"), formatMoney(r.payables.paid_in_month)) + row(t("mr.payable_end"), formatMoney(r.payables.pending_at_month_end), true))}
  ${sec(t("mr.cash_flow"), row(t("mr.money_in"), formatMoney(r.cash_flow.total_in)) + row(t("mr.money_out"), formatMoney(r.cash_flow.total_out)) + row(t("mr.net"), formatMoney(r.cash_flow.net), true))}
  ${sec(t("mr.stock"), row(t("mr.stock_cost"), formatMoney(r.stock.value_at_cost)) + row(t("mr.stock_sell"), formatMoney(r.stock.value_at_selling)))}
  ${prods ? sec(t("mr.top_products"), prods) : ""}
  </body></html>`;
}

export async function shareMonthlyPdf(r: any, bizName: string, t: Tr): Promise<void> {
  const html = buildMonthlyHtml(r, bizName, t);
  if (Platform.OS === "web") return void (await Print.printAsync({ html }));
  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: `${r.month}.pdf`, UTI: "com.adobe.pdf" });
  else await Print.printAsync({ html });
}
