-- create_reservation dipanggil sebagai pelanggan (SECURITY INVOKER) dan
-- memanggil generate_invoice_auto. Berikan hak eksekusi ke authenticated;
-- fungsi hanya membuat invoice untuk reservasi milik auth.uid() dan
-- mengembalikan invoice yang sudah ada bila dipanggil ulang.

GRANT EXECUTE ON FUNCTION public.generate_invoice_auto(uuid) TO authenticated;
