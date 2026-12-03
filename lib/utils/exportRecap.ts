import * as XLSX from "xlsx";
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
    let maxLen = minWidths[c] ?? 10;
    for (let r = 0; r < aoa.length; r++) {
      // Skip wide merged title rows (row 0 / row 1) when measuring narrow columns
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
    widths.push({ wch: Math.min(maxLen + 3, 42) });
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
  // SHEET 1: REKAP TRANSAKSI (Sesuai Tabel Website)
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

  const tableHeaderRowIndex = 4; // 0-based (Row 5 in Excel)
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
    ["LUMIÈRE RISTORANTE E LOUNGE BAR — REKAP TRANSAKSI & KEUANGAN"],
    [
      "Tanggal Ekspor",
      formatDateID(todayStr),
      "",
      "Filter Status",
      filterLabel,
      "",
      "Pencarian",
      searchLabel,
    ],
    [],
    [],
    headerRow,
    ...dataRows,
    totalRow,
  ];

  const wsTransaksi = XLSX.utils.aoa_to_sheet(aoaTransaksi);

  // Merge title row across all 13 columns (A1:M1)
  wsTransaksi["!merges"] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: headerRow.length - 1 } },
  ];

  // AutoFilter on header + data rows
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

  // Format currency cells on data rows and add Excel SUM formulas on TOTAL row
  const currencyCols = [5, 6, 7, 8, 9, 10];
  for (let r = 0; r < dataRows.length; r++) {
    const sheetRow = tableHeaderRowIndex + 1 + r;
    for (const c of currencyCols) {
      setCellCurrencyFormat(wsTransaksi, c, sheetRow);
    }
  }

  const totalSheetRow = tableHeaderRowIndex + 1 + dataRows.length;
  for (const c of currencyCols) {
    const colLetter = XLSX.utils.encode_col(c);
    const addr = XLSX.utils.encode_cell({ c, r: totalSheetRow });
    if (dataRows.length > 0 && wsTransaksi[addr]) {
      wsTransaksi[addr].f = `SUM(${colLetter}${firstDataRowExcel}:${colLetter}${lastDataRowExcel})`;
    }
    setCellCurrencyFormat(wsTransaksi, c, totalSheetRow);
  }

  wsTransaksi["!cols"] = computeColumnWidths(aoaTransaksi, [
    5, 22, 22, 24, 28, 16, 15, 18, 16, 16, 16, 20, 22,
  ]);
  wsTransaksi["!rows"] = [{ hpt: 24 }, { hpt: 18 }, { hpt: 8 }, { hpt: 8 }, { hpt: 22 }];

  // =========================================================================
  // SHEET 2: RINGKASAN (Sesuai KPI Cards & Distribusi Status di Website)
  // =========================================================================
  const statusEntries = Object.entries(summary.statusCounts);
  const totalStatusCount = summary.totalReservations || 0;

  const aoaRingkasan: (string | number)[][] = [
    ["LUMIÈRE RISTORANTE E LOUNGE BAR — RINGKASAN & DISTRIBUSI RESERVASI"],
    ["Tanggal Ekspor", formatDateID(todayStr)],
    [],
    ["RINGKASAN KEUANGAN"],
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
    ["DISTRIBUSI STATUS RESERVASI"],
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
    { s: { r: 3, c: 0 }, e: { r: 3, c: 2 } },
    { s: { r: 10, c: 0 }, e: { r: 10, c: 2 } },
  ];

  // Format currency rows in Ringkasan Keuangan (rows 6, 7, 8 -> 0-based)
  setCellCurrencyFormat(wsRingkasan, 1, 6);
  setCellCurrencyFormat(wsRingkasan, 1, 7);
  setCellCurrencyFormat(wsRingkasan, 1, 8);

  // Format percentage column in Distribusi Status Reservasi
  for (let i = 0; i <= statusEntries.length; i++) {
    const r = 12 + i;
    const addr = XLSX.utils.encode_cell({ c: 2, r });
    const cell = wsRingkasan[addr];
    if (cell && typeof cell.v === "number") {
      cell.t = "n";
      cell.z = "0.0%";
    }
  }

  wsRingkasan["!cols"] = computeColumnWidths(aoaRingkasan, [30, 22, 42]);
  wsRingkasan["!rows"] = [{ hpt: 24 }, { hpt: 18 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsTransaksi, "Rekap Transaksi");
  XLSX.utils.book_append_sheet(wb, wsRingkasan, "Ringkasan");

  return wb;
}
