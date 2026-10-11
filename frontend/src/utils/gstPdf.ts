import { Platform } from "react-native";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

import { formatDate, formatMoney } from "@/src/utils/format";
import { monthTitle } from "@/src/utils/reportPdf";

type Tr = (key: string, params?: Record<string, string | number>) => string;
const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

export function buildGstHtml(r: any, bizName: string, gstin: string, t: Tr): string {
  const m = (n: number) => esc(formatMoney(n ?? 0));
  const rate = r.by_rate.map((x: any) => `<tr><td>${x.rate}%</td><td class="r">${m(x.taxable)}</td><td class="r">${m(x.cgst)}</td><td class="r">${m(x.sgst)}</td><td class="r">${m(x.igst)}</td></tr>`).join("");
  const b2b = r.b2b.map((x: any) => `<tr><td>${esc(x.bill_no)}<br/><span class="muted">${esc(formatDate(x.date))}</span></td><td>${esc(x.customer || "")}<br/><span class="muted">${esc(x.gstin)}</span></td><td class="r">${m(x.taxable)}</td><td class="r">${m(x.tax)}</td><td class="r">${m(x.total)}</td></tr>`).join("");
  const hsn = r.hsn.map((x: any) => `<tr><td>${esc(x.hsn)}</td><td>${esc(x.name)}</td><td class="r">${x.rate}%</td><td class="r">${Math.round(x.quantity * 1000) / 1000}</td><td class="r">${m(x.taxable)}</td><td class="r">${m(x.tax)}</td></tr>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <style>body{font-family:-apple-system,Roboto,"Noto Sans","Noto Sans Devanagari",Arial,sans-serif;color:#0F172A;padding:26px;font-size:12px}
  h1{margin:0;color:#1D4ED8;font-size:22px}h2{font-size:14px;margin:16px 0 6px;color:#1E3A8A;border-bottom:2px solid #DBEAFE;padding-bottom:4px}
  table{width:100%;border-collapse:collapse}th{background:#DBEAFE;color:#1E3A8A;text-align:left;padding:6px;font-size:11px}td{padding:6px;border-bottom:1px solid #E2E8F0;vertical-align:top}
  .r{text-align:right;white-space:nowrap}th.r{text-align:right}.muted{color:#64748B;font-size:11px}.big td{font-weight:800}</style></head><body>
  <h1>${esc(bizName)}</h1><div class="muted">${esc(t("gst.report_title"))} · ${esc(monthTitle(r.month, t))}${gstin ? " · GSTIN " + esc(gstin) : ""}</div>
  <h2>${esc(t("gst.by_rate"))}</h2>
  <table><thead><tr><th>${esc(t("gst.rate_col"))}</th><th class="r">${esc(t("gst.taxable"))}</th><th class="r">${esc(t("gst.cgst"))}</th><th class="r">${esc(t("gst.sgst"))}</th><th class="r">${esc(t("gst.igst"))}</th></tr></thead>
  <tbody>${rate}<tr class="big"><td></td><td class="r">${m(r.totals.taxable)}</td><td class="r">${m(r.totals.cgst)}</td><td class="r">${m(r.totals.sgst)}</td><td class="r">${m(r.totals.igst)}</td></tr></tbody></table>
  <p><strong>${esc(t("gst.total_tax"))}: ${m(r.total_tax)}</strong> · ${esc(t("gst.total_invoice"))}: ${m(r.totals.total)} · ${esc(t("gst.invoices_n", { n: r.invoices }))}</p>
  ${b2b ? `<h2>${esc(t("gst.b2b"))}</h2><table><thead><tr><th>#</th><th></th><th class="r">${esc(t("gst.taxable"))}</th><th class="r">${esc(t("gst.total_tax"))}</th><th class="r">${esc(t("bill.total"))}</th></tr></thead><tbody>${b2b}</tbody></table>` : ""}
  <h2>${esc(t("gst.b2c"))}</h2><p>${esc(t("gst.invoices_n", { n: r.b2c.count }))} · ${esc(t("gst.taxable"))} ${m(r.b2c.taxable)} · ${esc(t("gst.total_tax"))} ${m(r.b2c.tax)}</p>
  ${hsn ? `<h2>${esc(t("gst.hsn_summary"))}</h2><table><thead><tr><th>${esc(t("gst.hsn_label"))}</th><th></th><th class="r">%</th><th class="r">${esc(t("bill.qty"))}</th><th class="r">${esc(t("gst.taxable"))}</th><th class="r">${esc(t("gst.total_tax"))}</th></tr></thead><tbody>${hsn}</tbody></table>` : ""}
  <p class="muted" style="margin-top:18px">${esc(t("gst.disclaimer"))}</p></body></html>`;
}

export async function shareGstPdf(r: any, bizName: string, gstin: string, t: Tr): Promise<void> {
  const html = buildGstHtml(r, bizName, gstin, t);
  if (Platform.OS === "web") return void (await Print.printAsync({ html }));
  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: `GST-${r.month}.pdf`, UTI: "com.adobe.pdf" });
  else await Print.printAsync({ html });
}
