-- 011: SUN2000-50KTL-M3 set to PKR 715,000 (was 985,000), per the team on 2026-12-05,
-- matching Pakistani retailer listings (665k–810k). Already applied directly; idempotent.
update public.equipment_catalog
set unit_price_pkr = 715000
where brand = 'Huawei' and model = 'SUN2000-50KTL-M3';
