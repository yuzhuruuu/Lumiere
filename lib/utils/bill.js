// lib/utils/bill.js
// Perhitungan tagihan di sisi aplikasi.
// Sumber angka resmi tetap database (generate_invoice); helper ini dipakai
// untuk menampilkan estimasi sebelum invoice dibuat dan untuk format angka.

export function roundMoney(value) {
  const number = Number(value) || 0
  return Math.round((number + Number.EPSILON) * 100) / 100
}

export const DEFAULT_VIP_SERVICE_FEE = 50000

/**
 * @param {Array<{ area?: string | null }>} [tables]
 * @param {number} [feePerVipTable]
 */
export function calculateVipServiceFee(
  tables = [],
  feePerVipTable = DEFAULT_VIP_SERVICE_FEE
) {
  const fee = roundMoney(feePerVipTable)
  if (!Array.isArray(tables) || fee <= 0) return 0
  const vipCount = tables.filter(
    (t) => String(t?.area || '').trim().toLowerCase() === 'vip'
  ).length
  return roundMoney(vipCount * fee)
}

export function calculateBill(
  subtotal,
  taxPercentage = 0,
  dpPercentage = 0,
  vipServiceFee = 0
) {
  const sub = roundMoney(subtotal)
  const taxPct = Number(taxPercentage) || 0
  const dpPct = Number(dpPercentage) || 0
  const vipFee = roundMoney(vipServiceFee)

  const taxAmount = roundMoney((sub * taxPct) / 100)
  const totalAmount = roundMoney(sub + taxAmount + vipFee)
  const dpAmount = roundMoney((totalAmount * dpPct) / 100)

  return {
    subtotal: sub,
    tax_percentage: taxPct,
    tax_amount: taxAmount,
    vip_service_fee: vipFee,
    total_amount: totalAmount,
    dp_percentage: dpPct,
    dp_amount: dpAmount,
  }
}
