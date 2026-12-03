import { describe, expect, it } from 'vitest'
import {
  addMinutesToTime,
  canAddTable,
  dayOfWeekForDate,
  evaluateSeatSelection,
  formatMinutesAsTime,
  getConflictingTableIds,
  getFloorPlanTableState,
  getRequiredTableTierCapacity,
  isWithinOperatingHours,
  parseTimeToMinutes,
  timesOverlap,
} from '@/lib/utils/availability'
import { calculateBill, calculateVipServiceFee } from '@/lib/utils/bill'

describe('parseTimeToMinutes', () => {
  it('mengubah HH:MM dan HH:MM:SS menjadi menit', () => {
    expect(parseTimeToMinutes('00:00')).toBe(0)
    expect(parseTimeToMinutes('10:30')).toBe(630)
    expect(parseTimeToMinutes('23:59')).toBe(1439)
    expect(parseTimeToMinutes('24:00:00')).toBe(1440)
    expect(parseTimeToMinutes('19:00:00')).toBe(1140)
  })

  it('menolak jam yang tidak valid', () => {
    expect(Number.isNaN(parseTimeToMinutes('24:01'))).toBe(true)
    expect(Number.isNaN(parseTimeToMinutes('25:00'))).toBe(true)
    expect(Number.isNaN(parseTimeToMinutes('12:60'))).toBe(true)
    expect(Number.isNaN(parseTimeToMinutes('abc'))).toBe(true)
    expect(Number.isNaN(parseTimeToMinutes(null))).toBe(true)
  })
})

describe('formatMinutesAsTime', () => {
  it('memformat menit kembali ke HH:MM', () => {
    expect(formatMinutesAsTime(0)).toBe('00:00')
    expect(formatMinutesAsTime(630)).toBe('10:30')
    expect(formatMinutesAsTime(1440)).toBe('00:00')
  })
})

describe('addMinutesToTime', () => {
  it('menambahkan durasi ke jam mulai', () => {
    expect(addMinutesToTime('19:00', 120)).toBe(1260)
    expect(addMinutesToTime('22:00', 120)).toBe(1440)
  })
})

describe('timesOverlap', () => {
  it('mendeteksi benturan pada rentang yang beririsan', () => {
    expect(timesOverlap('19:00', 120, '20:00', 120)).toBe(true)
    expect(timesOverlap('20:00', 120, '19:00', 120)).toBe(true)
    expect(timesOverlap('19:00', 120, '19:00', 120)).toBe(true)
    expect(timesOverlap('19:00', 180, '21:00', 60)).toBe(true)
  })

  it('mengizinkan reservasi yang bersambung tepat di batas', () => {
    expect(timesOverlap('19:00', 120, '21:00', 120)).toBe(false)
    expect(timesOverlap('21:00', 120, '19:00', 120)).toBe(false)
  })

  it('mengizinkan slot yang benar-benar terpisah', () => {
    expect(timesOverlap('19:00', 60, '21:00', 60)).toBe(false)
  })
})

describe('getConflictingTableIds', () => {
  const bookings = [
    { table_id: 1, start_time: '19:00:00', duration_minutes: 120 },
    { table_id: 2, start_time: '21:00:00', duration_minutes: 120 },
  ]

  it('mengembalikan meja yang bentrok saja', () => {
    expect([...getConflictingTableIds(bookings, '20:00', 30)]).toEqual([1])
    expect([...getConflictingTableIds(bookings, '21:00', 30)]).toEqual([2])
    expect([...getConflictingTableIds(bookings, '23:00', 60)]).toEqual([])
  })
})

describe('dayOfWeekForDate', () => {
  it('menghitung hari dalam seminggu tanpa pergeseran zona waktu', () => {
    expect(dayOfWeekForDate('2026-11-18')).toBe(3) // Rabu
    expect(dayOfWeekForDate('2026-11-22')).toBe(0) // Minggu
  })
})

describe('isWithinOperatingHours', () => {
  it('memeriksa slot di dalam jam operasional 10:00-24:00', () => {
    expect(isWithinOperatingHours('10:00', 60, '10:00', '24:00')).toBe(true)
    expect(isWithinOperatingHours('19:00', 120, '10:00', '24:00')).toBe(true)
    expect(isWithinOperatingHours('22:00', 120, '10:00', '24:00')).toBe(true)
    expect(isWithinOperatingHours('23:00', 120, '10:00', '24:00')).toBe(false)
    expect(isWithinOperatingHours('09:00', 60, '10:00', '24:00')).toBe(false)
  })

  it('menolak hari tutup', () => {
    expect(
      isWithinOperatingHours('19:00', 120, '10:00', '24:00', true)
    ).toBe(false)
  })
})

describe('evaluateSeatSelection & canAddTable', () => {
  const sampleTables = [
    { id: 1, code: 'T01', capacity: 2, area: 'Indoor', is_active: true },
    { id: 2, code: 'T02', capacity: 4, area: 'Indoor', is_active: true },
    { id: 3, code: 'VIP01', capacity: 10, area: 'VIP', is_active: true },
  ]

  it('menolak jika kapasitas kursi restoran tidak cukup untuk tamu', () => {
    const res = evaluateSeatSelection({
      guestCount: 20,
      tables: sampleTables,
      selectedTableIds: [],
      occupiedTableIds: [],
    })
    expect(res.valid).toBe(false)
    expect(res.status).toBe('insufficient_restaurant_seats')
  })

  it('menolak jika kursi terpilih kurang dari jumlah tamu', () => {
    const res = evaluateSeatSelection({
      guestCount: 5,
      tables: sampleTables,
      selectedTableIds: [1],
      occupiedTableIds: [],
    })
    expect(res.valid).toBe(false)
    expect(res.status).toBe('insufficient_selected_seats')
    expect(res.remainingSeatsNeeded).toBe(3)
  })

  it('menolak kombinasi meja berlebihan dan melarang tambah meja jika sudah cukup', () => {
    const excessive = evaluateSeatSelection({
      guestCount: 2,
      tables: sampleTables,
      selectedTableIds: [1, 2],
      occupiedTableIds: [],
    })
    expect(excessive.valid).toBe(false)
    expect(excessive.status).toBe('excessive_tables')

    const addCheck = canAddTable({
      guestCount: 2,
      tables: sampleTables,
      selectedTableIds: [1],
      candidateTableId: 2,
    })
    expect(addCheck.allowed).toBe(false)
  })

  it('menerima kombinasi kursi yang pas dan optimal', () => {
    const valid = evaluateSeatSelection({
      guestCount: 6,
      tables: sampleTables,
      selectedTableIds: [1, 2],
      occupiedTableIds: [],
    })
    expect(valid.valid).toBe(true)
    expect(valid.status).toBe('valid')
  })
})

describe('calculateVipServiceFee & calculateBill', () => {
  it('menghitung biaya layanan VIP berdasarkan meja VIP yang dipilih', () => {
    const tables = [
      { id: 1, code: 'T01', area: 'Indoor', capacity: 2 },
      { id: 3, code: 'VIP01', area: 'VIP', capacity: 10 },
    ]
    const vipFee = calculateVipServiceFee(tables, 50000)
    expect(vipFee).toBe(50000)

    const bill = calculateBill(300000, 10, 50, vipFee)
    expect(bill.tax_amount).toBe(30000)
    expect(bill.vip_service_fee).toBe(50000)
    expect(bill.total_amount).toBe(380000)
    expect(bill.dp_amount).toBe(190000)
  })
})

describe('getRequiredTableTierCapacity', () => {
  const restaurantTables = [
    { id: 1, code: 'T01', capacity: 2, is_active: true },
    { id: 2, code: 'T07', capacity: 4, is_active: true },
    { id: 3, code: 'O01', capacity: 6, is_active: true },
    { id: 4, code: 'VIP01', capacity: 10, is_active: true },
    { id: 5, code: 'X01', capacity: 12, is_active: false },
  ]

  it('memetakan jumlah tamu ke tier meja terkecil yang sesuai', () => {
    expect(getRequiredTableTierCapacity(restaurantTables, 1)).toBe(2)
    expect(getRequiredTableTierCapacity(restaurantTables, 2)).toBe(2)
    expect(getRequiredTableTierCapacity(restaurantTables, 3)).toBe(4)
    expect(getRequiredTableTierCapacity(restaurantTables, 4)).toBe(4)
    expect(getRequiredTableTierCapacity(restaurantTables, 5)).toBe(6)
    expect(getRequiredTableTierCapacity(restaurantTables, 6)).toBe(6)
    expect(getRequiredTableTierCapacity(restaurantTables, 8)).toBe(10)
    expect(getRequiredTableTierCapacity(restaurantTables, 10)).toBe(10)
  })

  it('mengembalikan null jika jumlah tamu melebihi kapasitas meja aktif terbesar atau < 1', () => {
    expect(getRequiredTableTierCapacity(restaurantTables, 11)).toBeNull()
    expect(getRequiredTableTierCapacity(restaurantTables, 0)).toBeNull()
  })
})

describe('getFloorPlanTableState (multi-table pintar)', () => {
  const tables = [
    { id: 1, code: 'T01', capacity: 2, is_active: true },
    { id: 2, code: 'T02', capacity: 2, is_active: true },
    { id: 3, code: 'T07', capacity: 4, is_active: true },
    { id: 4, code: 'O01', capacity: 6, is_active: true },
    { id: 5, code: 'VIP01', capacity: 10, is_active: true },
  ]

  it('untuk 2 tamu hanya mengizinkan 1 meja 2 bangku', () => {
    const s2 = getFloorPlanTableState({ table: tables[0], tables, guestCount: 2 })
    const s4 = getFloorPlanTableState({ table: tables[2], tables, guestCount: 2 })
    const sVip = getFloorPlanTableState({ table: tables[4], tables, guestCount: 2 })
    expect(s2.disabled).toBe(false)
    expect(s2.isSuggested).toBe(true)
    expect(s4.isTooLarge).toBe(true)
    expect(s4.disabled).toBe(true)
    expect(sVip.isTooLarge).toBe(true)

    const afterPickingT01 = getFloorPlanTableState({
      table: tables[1],
      tables,
      selectedTableIds: [1],
      guestCount: 2,
    })
    expect(afterPickingT01.isBlocked).toBe(true)
    expect(afterPickingT01.disabled).toBe(true)
  })

  it('untuk 4 tamu mengizinkan 1 meja 4 bangku atau 2 meja 2 bangku, tapi blokir 2+4 maupun 6/10', () => {
    // Awal: 2 bangku dan 4 bangku boleh diklik, 6 & 10 diblokir
    expect(getFloorPlanTableState({ table: tables[0], tables, guestCount: 4 }).disabled).toBe(false)
    expect(getFloorPlanTableState({ table: tables[2], tables, guestCount: 4 }).disabled).toBe(false)
    expect(getFloorPlanTableState({ table: tables[3], tables, guestCount: 4 }).isTooLarge).toBe(true)
    expect(getFloorPlanTableState({ table: tables[4], tables, guestCount: 4 }).isTooLarge).toBe(true)

    // Setelah pilih 1 meja 2 bangku (T01): sisa butuh 2 kursi -> T02 boleh diklik, T07 (4 bangku) diblokir!
    const secondSmall = getFloorPlanTableState({
      table: tables[1],
      tables,
      selectedTableIds: [1],
      guestCount: 4,
    })
    const fourSeatAfterSmall = getFloorPlanTableState({
      table: tables[2],
      tables,
      selectedTableIds: [1],
      guestCount: 4,
    })
    expect(secondSmall.disabled).toBe(false)
    expect(secondSmall.isSuggested).toBe(true)
    expect(fourSeatAfterSmall.isTooLarge).toBe(true)
    expect(fourSeatAfterSmall.disabled).toBe(true)
  })
})
