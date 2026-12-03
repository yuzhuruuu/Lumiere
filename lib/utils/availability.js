// lib/utils/availability.js
// Perhitungan benturan jadwal reservasi. Fungsi murni supaya bisa diuji
// tanpa database; database tetap menjadi penjaga terakhir lewat exclusion
// constraint no_double_booking.

/**
 * Ubah "HH:MM" atau "HH:MM:SS" (termasuk "24:00:00" dari PostgreSQL time)
 * menjadi jumlah menit sejak tengah malam.
 */
export function parseTimeToMinutes(value) {
  if (typeof value !== 'string') return NaN

  const match = value.match(/^(\d{2}):(\d{2})(?::(\d{2}))?$/)
  if (!match) return NaN

  const hours = Number(match[1])
  const minutes = Number(match[2])
  const seconds = Number(match[3] || 0)

  if (minutes > 59 || seconds > 59) return NaN

  // PostgreSQL mengizinkan time "24:00:00" sebagai batas akhir hari.
  if (hours === 24 && minutes === 0 && seconds === 0) return 24 * 60
  if (hours > 23) return NaN

  return hours * 60 + minutes
}

export function formatMinutesAsTime(totalMinutes) {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440
  const hours = Math.floor(normalized / 60)
  const minutes = normalized % 60

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

export function addMinutesToTime(startTime, durationMinutes) {
  return parseTimeToMinutes(startTime) + Number(durationMinutes)
}

/**
 * Dua rentang [start, end) bentrok jika mulai baru < selesai lama DAN
 * selesai baru > mulai lama. Reservasi yang bersambung tepat di batas
 * (misalnya 19:00–21:00 lalu 21:00–23:00) tidak dianggap bentrok.
 */
export function timesOverlap(
  firstStart,
  firstDuration,
  secondStart,
  secondDuration
) {
  const firstStartMinutes = parseTimeToMinutes(firstStart)
  const secondStartMinutes = parseTimeToMinutes(secondStart)
  const firstEndMinutes = firstStartMinutes + Number(firstDuration)
  const secondEndMinutes = secondStartMinutes + Number(secondDuration)

  if (
    [firstStartMinutes, secondStartMinutes, firstEndMinutes, secondEndMinutes].some(
      Number.isNaN
    )
  ) {
    return false
  }

  return (
    firstStartMinutes < secondEndMinutes &&
    firstEndMinutes > secondStartMinutes
  )
}

/**
 * Kembalikan Set id meja yang sudah terpakai pada slot yang diminta.
 * bookings: [{ table_id, start_time, duration_minutes }]
 */
export function getConflictingTableIds(bookings, startTime, durationMinutes) {
  const conflicting = new Set()

  for (const booking of bookings || []) {
    if (
      timesOverlap(
        startTime,
        durationMinutes,
        booking.start_time,
        booking.duration_minutes
      )
    ) {
      conflicting.add(booking.table_id)
    }
  }

  return conflicting
}

/**
 * Hari dalam seminggu (0 = Minggu) untuk string YYYY-MM-DD.
 * Memakai UTC agar tanggal tidak bergeser karena zona waktu server.
 */
export function dayOfWeekForDate(dateString) {
  const [year, month, day] = dateString.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

/**
 * Cek apakah slot [start, start + duration) berada di dalam jam operasional.
 * closeTime boleh "24:00:00" untuk restoran yang tutup tengah malam.
 */
export function isWithinOperatingHours(
  startTime,
  durationMinutes,
  openTime,
  closeTime,
  isClosed = false
) {
  if (isClosed) return false

  const start = parseTimeToMinutes(startTime)
  const end = start + Number(durationMinutes)
  const open = parseTimeToMinutes(openTime)
  const close = parseTimeToMinutes(closeTime)

  if ([start, end, open, close].some(Number.isNaN)) return false

  return start >= open && end <= close
}

/**
 * Evaluasi pemilihan kursi/meja berdasarkan jumlah tamu dan kapasitas kursi (if-else).
 * Mengembalikan status terstruktur agar UI dan API memakai aturan yang sama.
 * @param {{
 *   guestCount: number,
 *   tables?: Array<{ id: number, code?: string, capacity: number, area?: string | null, is_active?: boolean }>,
 *   selectedTableIds?: number[],
 *   occupiedTableIds?: number[]
 * }} params
 */
export function evaluateSeatSelection({
  guestCount,
  tables = [],
  selectedTableIds = [],
  occupiedTableIds = [],
}) {
  const guests = Number(guestCount) || 0
  const occupiedSet = new Set(occupiedTableIds)
  const activeTables = tables.filter((t) => t.is_active !== false)
  const availableTables = activeTables.filter((t) => !occupiedSet.has(t.id))
  const totalAvailableSeats = availableTables.reduce(
    (sum, t) => sum + Number(t.capacity || 0),
    0
  )

  const selectedTables = activeTables.filter((t) =>
    selectedTableIds.includes(t.id)
  )
  const totalSelectedCapacity = selectedTables.reduce(
    (sum, t) => sum + Number(t.capacity || 0),
    0
  )

  const redundantTable = selectedTables.find(
    (t) => totalSelectedCapacity - Number(t.capacity || 0) >= guests
  )

  if (guests < 1) {
    return {
      status: 'invalid_guests',
      valid: false,
      totalAvailableSeats,
      totalSelectedCapacity,
      remainingSeatsNeeded: 0,
      redundantTable: null,
      message: 'Jumlah tamu minimal 1 orang.',
    }
  } else if (guests > totalAvailableSeats) {
    return {
      status: 'insufficient_restaurant_seats',
      valid: false,
      totalAvailableSeats,
      totalSelectedCapacity,
      remainingSeatsNeeded: guests - totalAvailableSeats,
      redundantTable: null,
      message: `Kapasitas kursi tersedia (${totalAvailableSeats} kursi) tidak mencukupi untuk ${guests} tamu.`,
    }
  } else if (selectedTables.length === 0) {
    return {
      status: 'none_selected',
      valid: false,
      totalAvailableSeats,
      totalSelectedCapacity: 0,
      remainingSeatsNeeded: guests,
      redundantTable: null,
      message: `Pilih meja dengan total minimal ${guests} kursi.`,
    }
  } else if (totalSelectedCapacity < guests) {
    const needed = guests - totalSelectedCapacity
    return {
      status: 'insufficient_selected_seats',
      valid: false,
      totalAvailableSeats,
      totalSelectedCapacity,
      remainingSeatsNeeded: needed,
      redundantTable: null,
      message: `Kurang ${needed} kursi lagi untuk ${guests} tamu.`,
    }
  } else if (redundantTable) {
    return {
      status: 'excessive_tables',
      valid: false,
      totalAvailableSeats,
      totalSelectedCapacity,
      remainingSeatsNeeded: 0,
      redundantTable,
      message: `Pilihan meja berlebihan: meja ${redundantTable.code} (${redundantTable.capacity} kursi) masih bisa dikurangi.`,
    }
  } else {
    return {
      status: 'valid',
      valid: true,
      totalAvailableSeats,
      totalSelectedCapacity,
      remainingSeatsNeeded: 0,
      redundantTable: null,
      message: `Kapasitas kursi terpenuhi (${totalSelectedCapacity} kursi untuk ${guests} tamu).`,
    }
  }
}

/**
 * Cek apakah pelanggan boleh menambah meja tertentu ke pilihan saat ini.
 * @param {{
 *   guestCount: number,
 *   tables?: Array<{ id: number, code?: string, capacity: number, area?: string | null, is_active?: boolean }>,
 *   selectedTableIds?: number[],
 *   candidateTableId: number
 * }} params
 */
export function canAddTable({
  guestCount,
  tables = [],
  selectedTableIds = [],
  candidateTableId,
}) {
  const guests = Number(guestCount) || 0
  if (selectedTableIds.includes(candidateTableId)) {
    return { allowed: true, reason: null }
  }

  const candidate = tables.find((t) => t.id === candidateTableId)
  if (!candidate) {
    return { allowed: false, reason: 'Meja tidak ditemukan.' }
  } else if (candidate.is_active === false) {
    return { allowed: false, reason: `Meja ${candidate.code} sedang tidak aktif.` }
  }

  const currentSelected = tables.filter((t) => selectedTableIds.includes(t.id))
  const currentCapacity = currentSelected.reduce(
    (sum, t) => sum + Number(t.capacity || 0),
    0
  )

  if (currentCapacity >= guests) {
    return {
      allowed: false,
      reason: `Kapasitas kursi (${currentCapacity} kursi) sudah mencukupi untuk ${guests} tamu. Tidak perlu menambah meja lagi.`,
    }
  } else {
    return { allowed: true, reason: null }
  }
}

/**
 * Tentukan tier kapasitas meja terkecil dari seluruh meja aktif restoran yang cukup
 * menampung jumlah tamu (tanpa naik ke meja lebih besar jika tier tsb penuh).
 * Misal meja tersedia kapasitas [2, 4, 6, 10]:
 * - 1-2 tamu -> 2 kursi
 * - 3-4 tamu -> 4 kursi
 * - 5-6 tamu -> 6 kursi
 * - 7-10 tamu -> 10 kursi
 * @param {Array<{ id: number, capacity: number, is_active?: boolean }>} [tables]
 * @param {number} guestCount
 * @returns {number | null}
 */
export function getRequiredTableTierCapacity(tables = [], guestCount) {
  const guests = Number(guestCount) || 0
  if (guests < 1) return null

  const activeTables = (tables || []).filter((t) => t.is_active !== false)
  const fittingTiers = Array.from(
    new Set(
      activeTables
        .map((t) => Number(t.capacity || 0))
        .filter((cap) => cap >= guests)
    )
  ).sort((a, b) => a - b)

  return fittingTiers[0] ?? null
}

/**
 * Hitung status keterpilihan setiap meja pada floor plan:
 * - Mendukung kombinasi multi-meja yang pas (misal 4 tamu -> 1 meja 4 bangku ATAU 2 meja 2 bangku)
 * - Tetap memblokir meja yang kapasitasnya melebihi tier kebutuhan sisa tamu (misal 2 tamu hanya 2 bangku)
 * - Mencegah penambahan meja setelah total kursi >= jumlah tamu atau membuat meja lain mubazir
 * @param {{
 *   table: { id: number, capacity: number, is_active?: boolean },
 *   tables?: Array<{ id: number, capacity: number, is_active?: boolean }>,
 *   selectedTableIds?: number[],
 *   occupiedTableIds?: number[],
 *   guestCount?: number,
 *   singleSelect?: boolean
 * }} params
 */
export function getFloorPlanTableState({
  table,
  tables = [],
  selectedTableIds = [],
  occupiedTableIds = [],
  guestCount = 1,
  singleSelect = false,
}) {
  const guests = Number(guestCount) || 1
  const cap = Number(table?.capacity || 0)
  const isOccupied = occupiedTableIds.includes(table.id)
  const isSelected = selectedTableIds.includes(table.id)

  if (isSelected) {
    return {
      isSelected: true,
      isOccupied,
      isInsufficient: false,
      isTooLarge: false,
      isBlocked: false,
      isSuggested: false,
      disabled: false,
    }
  }

  const activeTables = (tables || []).filter((t) => t.is_active !== false)
  const selectedTables = activeTables.filter((t) =>
    selectedTableIds.includes(t.id)
  )
  const totalSelectedCapacity = selectedTables.reduce(
    (sum, t) => sum + Number(t.capacity || 0),
    0
  )
  const remainingNeeded = Math.max(0, guests - totalSelectedCapacity)
  const tierForRemaining =
    remainingNeeded > 0
      ? getRequiredTableTierCapacity(activeTables, remainingNeeded)
      : null

  const isInsufficient = singleSelect ? cap < guests : false
  const isBlocked = singleSelect
    ? selectedTableIds.length > 0
    : totalSelectedCapacity >= guests
  const wouldMakeRedundant =
    !isBlocked &&
    selectedTables.some(
      (s) => totalSelectedCapacity + cap - Number(s.capacity || 0) >= guests
    )
  const isTooLarge =
    !isBlocked &&
    !isInsufficient &&
    ((tierForRemaining !== null && cap > tierForRemaining) ||
      wouldMakeRedundant)
  const isSuggested =
    !isOccupied &&
    !isInsufficient &&
    !isTooLarge &&
    !isBlocked &&
    tierForRemaining !== null &&
    cap === tierForRemaining

  const disabled = isOccupied || isInsufficient || isTooLarge || isBlocked

  return {
    isSelected: false,
    isOccupied,
    isInsufficient,
    isTooLarge,
    isBlocked,
    isSuggested,
    disabled,
  }
}
