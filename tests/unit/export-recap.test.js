import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx-js-style";
import { buildTransactionRecapWorkbook } from "@/lib/utils/exportRecap";

describe("buildTransactionRecapWorkbook", () => {
  it("menghasilkan workbook .xlsx dengan dua sheet rapi sesuai website", () => {
    const wb = buildTransactionRecapWorkbook({
      exportDate: "2026-12-02",
      statusFilter: "all",
      search: "",
      invoices: [
        {
          id: "inv-1",
          reservation_id: "res-1",
          invoice_number: "INV-20261202-001",
          subtotal: 300000,
          tax_amount: 30000,
          vip_service_fee: 50000,
          total_amount: 380000,
          dp_amount: 190000,
          payment_status: "dp_dibayar",
          refund_status: "tidak_ada",
          refund_amount: 0,
          forfeited_amount: 0,
          refund_reference: null,
          refund_settled_at: null,
          refund_settled_by: null,
          dp_due_at: null,
          issued_at: "2026-12-02T10:00:00Z",
          paid_at: null,
          paidAmount: 190000,
          remaining: 190000,
          reservations: {
            id: "res-1",
            reservation_code: "RSV-261202-00001",
            contact_name: "Budi Santoso",
            reservation_date: "2026-12-05",
            status: "dikonfirmasi",
          },
        },
      ],
      summary: {
        totalReservations: 3,
        totalInvoices: 3,
        totalBilled: 900000,
        totalReceived: 450000,
        totalRemaining: 450000,
        statusCounts: {
          dikonfirmasi: 2,
          selesai: 1,
        },
      },
    });

    expect(wb.SheetNames).toEqual(["Rekap Transaksi", "Ringkasan"]);

    const wsTrans = wb.Sheets["Rekap Transaksi"];
    const rowsTrans = XLSX.utils.sheet_to_json(wsTrans, { header: 1 });

    // Title + filter + header + 1 data row + total row
    expect(rowsTrans[0][0]).toContain("REKAP TRANSAKSI");
    expect(rowsTrans[4]).toEqual([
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
    ]);

    // Data row checks: readable Indonesian status labels & numeric currency values
    const dataRow = rowsTrans[5];
    expect(dataRow[1]).toBe("INV-20261202-001");
    expect(dataRow[2]).toBe("RSV-261202-00001");
    expect(dataRow[3]).toBe("Budi Santoso");
    expect(dataRow[7]).toBe(50000);
    expect(dataRow[11]).toBe("DP Dibayar (50%)");
    expect(dataRow[12]).toBe("Dikonfirmasi");

    // Currency number format & styling on Subtotal cell (F6), Status badge, and Total formula cell
    expect(wsTrans["F6"]?.z).toBe('"Rp "#,##0');
    expect(wsTrans["A5"]?.s?.fill?.fgColor?.rgb).toBe("134E43");
    expect(wsTrans["L6"]?.s?.fill?.fgColor?.rgb).toBe("FEF3C7");
    expect(wsTrans["I7"]?.f).toBe("SUM(I6:I6)");
    expect(wsTrans["I7"]?.z).toBe('"Rp "#,##0');

    // Ringkasan sheet checks
    const wsRingkasan = wb.Sheets["Ringkasan"];
    const rowsRingkasan = XLSX.utils.sheet_to_json(wsRingkasan, { header: 1 });
    const flatText = rowsRingkasan.flat().join(" | ");
    expect(flatText).toContain("Total Tagihan (Aktif)");
    expect(flatText).toContain("DISTRIBUSI STATUS RESERVASI");
    expect(flatText).toContain("Dikonfirmasi");
    expect(flatText).toContain("Selesai");
  });
});
