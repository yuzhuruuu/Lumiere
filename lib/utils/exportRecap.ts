import * as XLSX from "xlsx-js-style";
import { formatDateID } from "@/lib/utils";
import type {
  Invoice,
  InvoiceStatus,
  Reservation,
  ReservationStatus,
} from "@/types/database";

export type RecapInvoiceRow = Invoice & {
  reservations?: Pick<
    Reservation,
    "id" | "reservation_code" | "contact_name" | "reservation_date" | "status"
  >;
  paidAmount: number;
  remaining: number;
};

export interface RecapSummaryData {
  totalReservations: number;
  totalInvoices: number;
  totalBilled: number;
  totalReceived: number;
  totalRemaining: number;
  statusCounts: Record<string, number>;
}

export interface BuildRecapWorkbookParams {
  invoices: RecapInvoiceRow[];
  summary: RecapSummaryData;
  statusFilter: string;
  search: string;
  exportDate?: string;
}

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  belum_dibayar: "Belum Dibayar",
  dp_dibayar: "DP Dibayar (50%)",
  lunas: "Lunas",
  dibatalkan: "Dibatalkan",
};

export const RESERVATION_STATUS_LABELS: Record<ReservationStatus, string> = {
  menunggu_pembayaran: "Menunggu Pembayaran",
  menunggu_verifikasi: "Menunggu Verifikasi",
  dikonfirmasi: "Dikonfirmasi",
  check_in: "Check-In",
  selesai: "Selesai",
  tidak_hadir: "Tidak Hadir",
  dibatalkan: "Dibatalkan",
  menunggu_validasi: "Menunggu Validasi (Legacy)",
  ditolak: "Ditolak (Legacy)",
};

export function getInvoiceStatusLabel(status: string | null | undefined): string {
  if (!status) return "-";
  return INVOICE_STATUS_LABELS[status as InvoiceStatus] ?? status;
}

export function getReservationStatusLabel(
  status: string | null | undefined
): string {
  if (!status) return "-";
  return RESERVATION_STATUS_LABELS[status as ReservationStatus] ?? status;
}

const CURRENCY_FORMAT = '"Rp "#,##0';

const BORDER_THIN = {
  top: { style: "thin", color: { rgb: "CBD5E1" } },
  bottom: { style: "thin", color: { rgb: "CBD5E1" } },
  left: { style: "thin", color: { rgb: "CBD5E1" } },
  right: { style: "thin", color: { rgb: "CBD5E1" } },
};

const BORDER_HEADER = {
  top: { style: "thin", color: { rgb: "0F3D34" } },
  bottom: { style: "medium", color: { rgb: "C8A96A" } },
  left: { style: "thin", color: { rgb: "0F3D34" } },
  right: { style: "thin", color: { rgb: "0F3D34" } },
};

const BORDER_TOTAL = {
  top: { style: "medium", color: { rgb: "0F3D34" } },
  bottom: { style: "double", color: { rgb: "0F3D34" } },
  left: { style: "thin", color: { rgb: "C8A96A" } },
  right: { style: "thin", color: { rgb: "C8A96A" } },
};

const STYLE_TITLE = {
  font: { name: "Calibri", sz: 14, bold: true, color: { rgb: "E2C78A" } },
  fill: { fgColor: { rgb: "0F3D34" } },
  alignment: { horizontal: "left", vertical: "center" },
};

const STYLE_META_LABEL = {
  font: { name: "Calibri", sz: 10, bold: true, color: { rgb: "0F3D34" } },
  fill: { fgColor: { rgb: "F7F6F1" } },
  alignment: { horizontal: "left", vertical: "center" },
  border: BORDER_THIN,
};

const STYLE_META_VALUE = {
  font: { name: "Calibri", sz: 10, bold: false, color: { rgb: "1E293B" } },
  fill: { fgColor: { rgb: "F7F6F1" } },
  alignment: { horizontal: "left", vertical: "center" },
  border: BORDER_THIN,
};

const STYLE_TABLE_HEADER = {
  font: { name: "Calibri", sz: 10, bold: true, color: { rgb: "FFFFFF" } },
  fill: { fgColor: { rgb: "134E43" } },
  alignment: { horizontal: "center", vertical: "center", wrapText: true },
  border: BORDER_HEADER,
};

const STYLE_SECTION_HEADER = {
  font: { name: "Calibri", sz: 11, bold: true, color: { rgb: "0F3D34" } },
  fill: { fgColor: { rgb: "E8DFC8" } },
  alignment: { horizontal: "left", vertical: "center" },
  border: BORDER_HEADER,
};

const STYLE_TOTAL_ROW = {
  font: { name: "Calibri", sz: 11, bold: true, color: { rgb: "0F3D34" } },
  fill: { fgColor: { rgb: "F5EBD6" } },
  alignment: { horizontal: "right", vertical: "center" },
  border: BORDER_TOTAL,
};

function getStatusBadgeStyle(rawStatus: string | null | undefined) {
  const s = String(rawStatus || "");
  let bg = "F1F5F9";
  let fg = "334155";

  if (s === "lunas" || s === "dikonfirmasi" || s === "selesai") {
    bg = "D1FAE5";
    fg = "065F46";
  } else if (s === "dp_dibayar" || s === "menunggu_pembayaran" || s === "menunggu_validasi") {
    bg = "FEF3C7";
    fg = "92400E";
  } else if (s === "menunggu_verifikasi" || s === "check_in") {
    bg = "DBEAFE";
    fg = "1E40AF";
  } else if (s === "belum_dibayar" || s === "dibatalkan" || s === "ditolak") {
    bg = "FFE4E6";
    fg = "9F1239";
  } else if (s === "tidak_hadir") {
    bg = "E5E7EB";
    fg = "374151";
  }

  return {
    font: { name: "Calibri", sz: 10, bold: true, color: { rgb: fg } },
    fill: { fgColor: { rgb: bg } },
    alignment: { horizontal: "center", vertical: "center" },
    border: BORDER_THIN,
  };
}

function setCellStyle(
  ws: XLSX.WorkSheet,
  colIndex: number,
  rowIndex: number,
  style: Record<string, unknown>
) {
  const addr = XLSX.utils.encode_cell({ c: colIndex, r: rowIndex });
  if (!ws[addr]) {
    ws[addr] = { t: "s", v: "" };
  }
  ws[addr].s = style;
}

function setCellCurrencyFormat(
  ws: XLSX.WorkSheet,
  colIndex: number,
  rowIndex: number
) {
  const addr = XLSX.utils.encode_cell({ c: colIndex, r: rowIndex });
  const cell = ws[addr];
  if (cell && typeof cell.v === "number") {
    cell.t = "n";
    cell.z = CURRENCY_FORMAT;
  }
}

function computeColumnWidths(
  aoa: (string | number | null | undefined)[][],
  minWidths: number[] = []
): { wch: number }[] {
  const colCount = Math.max(...aoa.map((r) => r.length), minWidths.length);
  const widths: { wch: number }[] = [];

  for (let c = 0; c < colCount; c++) {
    let maxLen = minWidths[c] ?? 12;
    for (let r = 0; r < aoa.length; r++) {
      // Skip merged title rows
      if (r === 0 && c === 0) continue;
      const val = aoa[r]?.[c];
      if (val === null || val === undefined) continue;
      const str =
        typeof val === "number"
          ? `Rp ${val.toLocaleString("id-ID")}`
          : String(val);
      if (str.length > maxLen) {
        maxLen = str.length;
      }
    }
    widths.push({ wch: Math.min(maxLen + 5, 44) });
  }
  return widths;
}

export function buildTransactionRecapWorkbook({
  invoices,
  summary,
  statusFilter,
  search,
  exportDate,
}: BuildRecapWorkbookParams): XLSX.WorkBook {
  const todayStr = exportDate || new Date().toISOString().slice(0, 10);
  const filterLabel =
    statusFilter === "all"
      ? "Semua Status Tagihan"
      : getInvoiceStatusLabel(statusFilter);
  const searchLabel = search.trim() ? `"${search.trim()}"` : "-";

  // =========================================================================
  // SHEET 1: REKAP TRANSAKSI (Berwarna, Rapi, Sesuai Tabel Website)
  // =========================================================================
  const headerRow = [
    "No",
    "No. Invoice",
    "Kode Reservasi",
    "Pelanggan",
    "Tanggal Reservasi",
    "Subtotal",
    "Pajak",
    "Biaya Layanan VIP",
    "Total Tagihan",
    "Diterima",
    "Sisa",
    "Status Tagihan",
    "Status Reservasi",
  ];

  const dataRows = invoices.map((inv, idx) => {
    const resDate = inv.reservations?.reservation_date;
    return [
      idx + 1,
      inv.invoice_number,
      inv.reservations?.reservation_code || "-",
      inv.reservations?.contact_name || "-",
      resDate ? formatDateID(resDate) : "-",
      Number(inv.subtotal) || 0,
      Number(inv.tax_amount) || 0,
      Number(inv.vip_service_fee || 0),
      Number(inv.total_amount) || 0,
      Number(inv.paidAmount) || 0,
      Number(inv.remaining) || 0,
      getInvoiceStatusLabel(inv.payment_status),
      getReservationStatusLabel(inv.reservations?.status),
    ];
  });

  const totalSubtotal = dataRows.reduce((s, r) => s + Number(r[5]), 0);
  const totalTax = dataRows.reduce((s, r) => s + Number(r[6]), 0);
  const totalVip = dataRows.reduce((s, r) => s + Number(r[7]), 0);
  const totalBilled = dataRows.reduce((s, r) => s + Number(r[8]), 0);
  const totalPaid = dataRows.reduce((s, r) => s + Number(r[9]), 0);
  const totalRemaining = dataRows.reduce((s, r) => s + Number(r[10]), 0);

  const tableHeaderRowIndex = 4; // 0-based (Row 5)
  const firstDataRowExcel = tableHeaderRowIndex + 2; // 1-based (Row 6)
  const lastDataRowExcel = tableHeaderRowIndex + 1 + dataRows.length;

  const totalRow = [
    "",
    "TOTAL",
    "",
    `${dataRows.length} Transaksi`,
    "",
    totalSubtotal,
    totalTax,
    totalVip,
    totalBilled,
    totalPaid,
    totalRemaining,
    "",
    "",
  ];

  const aoaTransaksi: (string | number)[][] = [
    [
      "  LUMIÈRE RISTORANTE E LOUNGE BAR — REKAP TRANSAKSI & KEUANGAN",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
    ],
    [
      "Tanggal Ekspor",
      formatDateID(todayStr),
      "",
      "Filter Status",
      filterLabel,
      "",
      "Pencarian",
      searchLabel,
      "",
      "Total Data",
      `${dataRows.length} Transaksi`,
      "",
      "",
    ],
    [],
    [],
    headerRow,
    ...dataRows,
    totalRow,
  ];

  const wsTransaksi = XLSX.utils.aoa_to_sheet(aoaTransaksi);

  wsTransaksi["!merges"] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: headerRow.length - 1 } },
    { s: { r: 1, c: 1 }, e: { r: 1, c: 2 } },
    { s: { r: 1, c: 4 }, e: { r: 1, c: 5 } },
    { s: { r: 1, c: 7 }, e: { r: 1, c: 8 } },
    { s: { r: 1, c: 10 }, e: { r: 1, c: 12 } },
  ];

  if (dataRows.length > 0) {
    wsTransaksi["!autofilter"] = {
      ref: XLSX.utils.encode_range({
        s: { r: tableHeaderRowIndex, c: 0 },
        e: {
          r: tableHeaderRowIndex + dataRows.length,
          c: headerRow.length - 1,
        },
      }),
    };
  }

  // Style Title Banner (Row 0)
  for (let c = 0; c < headerRow.length; c++) {
    setCellStyle(wsTransaksi, c, 0, STYLE_TITLE);
  }

  // Style Metadata Strip (Row 1)
  for (let c = 0; c < headerRow.length; c++) {
    const isLabel = c === 0 || c === 3 || c === 6 || c === 9;
    setCellStyle(wsTransaksi, c, 1, isLabel ? STYLE_META_LABEL : STYLE_META_VALUE);
  }

  // Style Table Header (Row 4)
  for (let c = 0; c < headerRow.length; c++) {
    setCellStyle(wsTransaksi, c, tableHeaderRowIndex, STYLE_TABLE_HEADER);
  }

  // Style Data Rows with Zebra Striping, Borders, Currency Formatting & Status Colors
  const currencyCols = [5, 6, 7, 8, 9, 10];
  for (let r = 0; r < dataRows.length; r++) {
    const sheetRow = tableHeaderRowIndex + 1 + r;
    const inv = invoices[r];
    const rowBg = r % 2 === 0 ? "FFFFFF" : "F4F7F5";

    for (let c = 0; c < headerRow.length; c++) {
      if (c === 11) {
        setCellStyle(wsTransaksi, c, sheetRow, getStatusBadgeStyle(inv.payment_status));
        continue;
      }
      if (c === 12) {
        setCellStyle(
          wsTransaksi,
          c,
          sheetRow,
          getStatusBadgeStyle(inv.reservations?.status)
        );
        continue;
      }

      const isCurrency = currencyCols.includes(c);
      const isCenter = c === 0 || c === 1 || c === 2;
      let textColor = "1E293B";
      let isBold = false;
      if (c === 9) {
        textColor = "065F46";
        isBold = true;
      } else if (c === 10 && Number(inv.remaining) > 0) {
        textColor = "B45309";
        isBold = true;
      } else if (c === 8) {
        isBold = true;
      }

      setCellStyle(wsTransaksi, c, sheetRow, {
        font: { name: "Calibri", sz: 10, bold: isBold, color: { rgb: textColor } },
        fill: { fgColor: { rgb: rowBg } },
        alignment: {
          horizontal: isCurrency ? "right" : isCenter ? "center" : "left",
          vertical: "center",
        },
        border: BORDER_THIN,
      });

      if (isCurrency) {
        setCellCurrencyFormat(wsTransaksi, c, sheetRow);
      }
    }
  }

  // Style TOTAL Footer Row
  const totalSheetRow = tableHeaderRowIndex + 1 + dataRows.length;
  for (let c = 0; c < headerRow.length; c++) {
    const isCurrency = currencyCols.includes(c);
    setCellStyle(wsTransaksi, c, totalSheetRow, {
      ...STYLE_TOTAL_ROW,
      alignment: {
        horizontal: isCurrency ? "right" : c === 1 ? "center" : "left",
        vertical: "center",
      },
    });
  }
  for (const c of currencyCols) {
    const colLetter = XLSX.utils.encode_col(c);
    const addr = XLSX.utils.encode_cell({ c, r: totalSheetRow });
    if (dataRows.length > 0 && wsTransaksi[addr]) {
      wsTransaksi[addr].f = `SUM(${colLetter}${firstDataRowExcel}:${colLetter}${lastDataRowExcel})`;
    }
    setCellCurrencyFormat(wsTransaksi, c, totalSheetRow);
  }

  wsTransaksi["!cols"] = computeColumnWidths(aoaTransaksi, [
    6, 22, 22, 24, 28, 16, 15, 22, 17, 17, 17, 22, 22,
  ]);
  const rowHeights: { hpt: number }[] = [
    { hpt: 30 },
    { hpt: 22 },
    { hpt: 10 },
    { hpt: 10 },
    { hpt: 26 },
  ];
  for (let i = 0; i < dataRows.length; i++) {
    rowHeights.push({ hpt: 20 });
  }
  rowHeights.push({ hpt: 24 });
  wsTransaksi["!rows"] = rowHeights;

  // =========================================================================
  // SHEET 2: RINGKASAN (Sesuai KPI Cards & Distribusi Status di Website)
  // =========================================================================
  const statusEntries = Object.entries(summary.statusCounts);
  const totalStatusCount = summary.totalReservations || 0;

  const aoaRingkasan: (string | number)[][] = [
    ["  LUMIÈRE RISTORANTE E LOUNGE BAR — RINGKASAN & DISTRIBUSI RESERVASI", "", ""],
    ["Tanggal Ekspor", formatDateID(todayStr), ""],
    [],
    ["RINGKASAN KEUANGAN & KPI", "", ""],
    ["Metrik", "Nilai", "Keterangan"],
    [
      "Total Reservasi",
      summary.totalReservations,
      `${summary.totalInvoices} invoice diterbitkan`,
    ],
    [
      "Total Tagihan (Aktif)",
      summary.totalBilled,
      "Termasuk pajak 10% (di luar invoice dibatalkan)",
    ],
    [
      "Total Pembayaran Diterima",
      summary.totalReceived,
      "Transaksi berstatus berhasil",
    ],
    [
      "Sisa Tagihan Belum Lunas",
      summary.totalRemaining,
      "Menunggu DP / pelunasan",
    ],
    [],
    ["DISTRIBUSI STATUS RESERVASI", "", ""],
    ["Status Reservasi", "Jumlah", "Persentase"],
    ...statusEntries.map(([st, count]) => [
      getReservationStatusLabel(st),
      count,
      totalStatusCount > 0 ? count / totalStatusCount : 0,
    ]),
    ["Total Reservasi", totalStatusCount, totalStatusCount > 0 ? 1 : 0],
  ];

  const wsRingkasan = XLSX.utils.aoa_to_sheet(aoaRingkasan);
  wsRingkasan["!merges"] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 2 } },
    { s: { r: 1, c: 1 }, e: { r: 1, c: 2 } },
    { s: { r: 3, c: 0 }, e: { r: 3, c: 2 } },
    { s: { r: 10, c: 0 }, e: { r: 10, c: 2 } },
  ];

  // Style Title & Meta
  for (let c = 0; c < 3; c++) {
    setCellStyle(wsRingkasan, c, 0, STYLE_TITLE);
    setCellStyle(wsRingkasan, c, 1, c === 0 ? STYLE_META_LABEL : STYLE_META_VALUE);
    setCellStyle(wsRingkasan, c, 3, STYLE_SECTION_HEADER);
    setCellStyle(wsRingkasan, c, 4, STYLE_TABLE_HEADER);
    setCellStyle(wsRingkasan, c, 10, STYLE_SECTION_HEADER);
    setCellStyle(wsRingkasan, c, 11, STYLE_TABLE_HEADER);
  }

  // Style KPI rows (rows 5..8)
  for (let r = 5; r <= 8; r++) {
    const bg = r % 2 === 1 ? "FFFFFF" : "F4F7F5";
    setCellStyle(wsRingkasan, 0, r, {
      font: { name: "Calibri", sz: 10, bold: true, color: { rgb: "0F3D34" } },
      fill: { fgColor: { rgb: bg } },
      alignment: { horizontal: "left", vertical: "center" },
      border: BORDER_THIN,
    });
    setCellStyle(wsRingkasan, 1, r, {
      font: {
        name: "Calibri",
        sz: 10,
        bold: true,
        color: { rgb: r === 7 ? "065F46" : r === 8 ? "B45309" : "1E293B" },
      },
      fill: { fgColor: { rgb: bg } },
      alignment: { horizontal: "right", vertical: "center" },
      border: BORDER_THIN,
    });
    setCellStyle(wsRingkasan, 2, r, {
      font: { name: "Calibri", sz: 10, color: { rgb: "475569" } },
      fill: { fgColor: { rgb: bg } },
      alignment: { horizontal: "left", vertical: "center" },
      border: BORDER_THIN,
    });
  }
  setCellCurrencyFormat(wsRingkasan, 1, 6);
  setCellCurrencyFormat(wsRingkasan, 1, 7);
  setCellCurrencyFormat(wsRingkasan, 1, 8);

  // Style Distribusi Status rows (12 .. 12 + statusEntries.length)
  for (let i = 0; i < statusEntries.length; i++) {
    const r = 12 + i;
    const [rawStatus] = statusEntries[i];
    const bg = i % 2 === 0 ? "FFFFFF" : "F4F7F5";
    setCellStyle(wsRingkasan, 0, r, getStatusBadgeStyle(rawStatus));
    setCellStyle(wsRingkasan, 1, r, {
      font: { name: "Calibri", sz: 10, bold: true, color: { rgb: "1E293B" } },
      fill: { fgColor: { rgb: bg } },
      alignment: { horizontal: "center", vertical: "center" },
      border: BORDER_THIN,
    });
    setCellStyle(wsRingkasan, 2, r, {
      font: { name: "Calibri", sz: 10, color: { rgb: "334155" } },
      fill: { fgColor: { rgb: bg } },
      alignment: { horizontal: "right", vertical: "center" },
      border: BORDER_THIN,
    });
    const addr = XLSX.utils.encode_cell({ c: 2, r });
    if (wsRingkasan[addr]) {
      wsRingkasan[addr].t = "n";
      wsRingkasan[addr].z = "0.0%";
    }
  }

  // Style Total Distribusi row
  const distTotalRow = 12 + statusEntries.length;
  for (let c = 0; c < 3; c++) {
    setCellStyle(wsRingkasan, c, distTotalRow, {
      ...STYLE_TOTAL_ROW,
      alignment: {
        horizontal: c === 0 ? "left" : c === 1 ? "center" : "right",
        vertical: "center",
      },
    });
  }
  const distTotalPctAddr = XLSX.utils.encode_cell({ c: 2, r: distTotalRow });
  if (wsRingkasan[distTotalPctAddr]) {
    wsRingkasan[distTotalPctAddr].t = "n";
    wsRingkasan[distTotalPctAddr].z = "0.0%";
  }

  wsRingkasan["!cols"] = computeColumnWidths(aoaRingkasan, [32, 24, 44]);
  wsRingkasan["!rows"] = [
    { hpt: 30 },
    { hpt: 22 },
    { hpt: 10 },
    { hpt: 24 },
    { hpt: 24 },
    { hpt: 20 },
    { hpt: 20 },
    { hpt: 20 },
    { hpt: 20 },
    { hpt: 10 },
    { hpt: 24 },
    { hpt: 24 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsTransaksi, "Rekap Transaksi");
  XLSX.utils.book_append_sheet(wb, wsRingkasan, "Ringkasan");

  return wb;
}
