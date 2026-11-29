export type UserRole = "pelanggan" | "staf" | "admin";

export type ReservationStatus =
  | "menunggu_pembayaran"
  | "menunggu_verifikasi"
  | "dikonfirmasi"
  | "check_in"
  | "selesai"
  | "dibatalkan"
  | "tidak_hadir"
  | "menunggu_validasi" // legacy backward compatibility
  | "ditolak";          // legacy backward compatibility

export type OrderStatus =
  | "menunggu"
  | "disiapkan"
  | "disajikan"
  | "selesai"
  | "dibatalkan";

export type InvoiceStatus =
  | "belum_dibayar"
  | "dp_dibayar"
  | "lunas"
  | "dibatalkan";

export type PaymentChoice = "dp_50" | "penuh" | "pelunasan";

export type PaymentType = "dp" | "penuh" | "pelunasan";

export type PaymentMethod = "tunai" | "transfer" | "qris" | "kartu_debit";

export type PaymentRecordStatus = "menunggu" | "berhasil" | "gagal";

export type RefundStatus = "tidak_ada" | "menunggu_refund" | "sudah_dikembalikan";

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface RestaurantProfile {
  id: number;
  name: string;
  tagline: string | null;
  description: string | null;
  address: string;
  latitude: number | null;
  longitude: number | null;
  phone: string | null;
  email: string | null;
  logo_path: string | null;
  cover_photo_path: string | null;
  min_order_amount: number;
  dp_percentage: number;
  tax_percentage: number;
  vip_service_fee?: number;
  pending_timeout_minutes: number;
  no_show_grace_minutes?: number;
  cancel_cutoff_days?: number;
  bank_name?: string | null;
  bank_account_number?: string | null;
  bank_account_name?: string | null;
  qris_path?: string | null;
  available_payment_methods?: string[];
  payment_instructions?: string | null;
  updated_at: string;
}

export interface OperatingHour {
  id: number;
  day_of_week: number; // 0 = Minggu ... 6 = Sabtu
  open_time: string;
  close_time: string;
  is_closed: boolean;
}

export interface MenuCategory {
  id: number;
  name: string;
  sort_order: number;
  created_at: string;
}

export interface MenuItem {
  id: number;
  category_id: number;
  name: string;
  description: string | null;
  price: number;
  photo_path: string | null;
  is_available: boolean;
  created_at: string;
  updated_at: string;
  menu_categories?: MenuCategory;
}

export interface DiningTable {
  id: number;
  code: string;
  capacity: number;
  area: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ReservationTable {
  reservation_id: string;
  table_id: number;
  time_range?: string;
  is_locked: boolean;
  created_at: string;
  dining_tables?: DiningTable;
}

export interface TableBlock {
  id: number;
  table_id: number;
  starts_at: string;
  ends_at: string;
  reason: string;
  created_by: string | null;
  created_at: string;
  dining_tables?: DiningTable;
}

export interface ReservationEditLog {
  id: number;
  reservation_id: string;
  edited_by: string | null;
  reason: string;
  changes: Record<string, any>;
  created_at: string;
  profiles?: { full_name: string; role: UserRole } | null;
}

export interface Reservation {
  id: string;
  reservation_code: string;
  customer_id: string;
  contact_name: string;
  contact_phone: string;
  contact_email: string;
  reservation_date: string;
  start_time: string;
  duration_minutes: number;
  guest_count: number;
  table_id: number; // Meja utama (id terkecil)
  status: ReservationStatus;
  cancellation_reason?: string | null;
  validated_by?: string | null;
  validated_at?: string | null;
  checked_in_at: string | null;
  rejection_reason?: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  dining_tables?: DiningTable;
  reservation_tables?: ReservationTable[];
  profiles?: Profile;
}

export interface ReservationItem {
  id: number;
  reservation_id: string;
  menu_item_id: number;
  quantity: number;
  unit_price: number;
  subtotal: number;
  created_at: string;
  menu_items?: MenuItem;
}

export interface ReservationStatusLog {
  id: number;
  reservation_id: string;
  from_status: ReservationStatus | null;
  to_status: ReservationStatus;
  changed_by: string | null;
  note: string | null;
  created_at: string;
  profiles?: { full_name: string; role: UserRole } | null;
}

export interface Order {
  id: string;
  reservation_id: string;
  status: OrderStatus;
  handled_by: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface Invoice {
  id: string;
  invoice_number: string;
  reservation_id: string;
  subtotal: number;
  tax_amount: number;
  vip_service_fee?: number;
  total_amount: number;
  dp_amount: number;
  payment_status: InvoiceStatus;
  refund_status?: RefundStatus;
  refund_amount?: number;
  refund_reference?: string | null;
  refund_note?: string | null;
  refunded_at?: string | null;
  refunded_by?: string | null;
  forfeited_amount?: number;
  forfeited_at?: string | null;
  issued_by: string | null;
  issued_at: string;
  updated_at: string;
  reservations?: Reservation;
}

export interface Payment {
  id: string;
  invoice_id: string;
  type: PaymentType;
  payment_choice?: PaymentChoice;
  method: PaymentMethod;
  amount: number;
  status: PaymentRecordStatus;
  proof_path?: string | null;
  reference_no: string | null;
  idempotency_key: string | null;
  selected_by?: string | null;
  submitted_at?: string | null;
  paid_at: string;
  verified_at?: string | null;
  verified_by?: string | null;
  verification_note?: string | null;
  recorded_by: string | null;
  created_at: string;
  profiles?: { full_name: string } | null;
}

export interface TableAvailability {
  table_id: number;
  code: string;
  area: string;
  capacity: number;
  state: "tersedia" | "reserved";
}
