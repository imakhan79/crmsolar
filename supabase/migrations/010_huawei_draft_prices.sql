-- =============================================================================
-- 010: Draft prices for three Huawei items, from Pakistani retailer listings
-- found in December 2026 (not distributor prices; review before quoting):
--   SUN2000-50KTL-M3   665k–810k across 5 shops  -> 715,000
--   SUN2000-115KTL-M2  1.305M–1.58M across 2 shops -> 1,305,000
--   DTSU666-H meter    35k–39.5k across 2 shops  -> 37,000
-- Only fills items still at 0, so prices already set by the team are kept.
-- =============================================================================

update public.equipment_catalog c
set unit_price_pkr = v.price
from (values
  ('inverter',  'SUN2000-50KTL-M3',             715000),
  ('inverter',  'SUN2000-115KTL-M2',            1305000),
  ('accessory', 'Smart Power Sensor DTSU666-H', 37000)
) as v(type, model, price)
where c.brand = 'Huawei' and c.type::text = v.type and c.model = v.model and c.unit_price_pkr = 0;
