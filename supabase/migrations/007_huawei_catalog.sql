-- =============================================================================
-- 007: Huawei range sold by AE Solar. Prices start at 0 for the team to fill in
-- (Equipment Catalog). Unpriced items are kept out of AE Power proposals by the
-- app until a price is set. Warranty years are defaults to confirm with Huawei.
-- =============================================================================

insert into public.equipment_catalog
  (type, brand, model, capacity_kw, capacity_kwh, is_hybrid, unit_price_pkr, warranty_years, tier)
values
  -- Residential hybrid inverters
  ('inverter', 'Huawei', 'SUN2000-3KTL-L1',   3,    null, true,  0, 5, 'Residential · 1-phase'),
  ('inverter', 'Huawei', 'SUN2000-4KTL-L1',   4,    null, true,  0, 5, 'Residential · 1-phase'),
  ('inverter', 'Huawei', 'SUN2000-5KTL-L1',   5,    null, true,  0, 5, 'Residential · 1-phase'),
  ('inverter', 'Huawei', 'SUN2000-6KTL-L1',   6,    null, true,  0, 5, 'Residential · 1-phase'),
  ('inverter', 'Huawei', 'SUN2000-8KTL-M1',   8,    null, true,  0, 5, 'Residential · 3-phase'),
  ('inverter', 'Huawei', 'SUN2000-10KTL-M1',  10,   null, true,  0, 5, 'Residential · 3-phase'),
  ('inverter', 'Huawei', 'SUN2000-12K-MB0',   12,   null, true,  0, 5, 'Residential · 3-phase'),
  ('inverter', 'Huawei', 'SUN2000-15K-MB0',   15,   null, true,  0, 5, 'Residential · 3-phase'),
  ('inverter', 'Huawei', 'SUN2000-20K-MB0',   20,   null, true,  0, 5, 'Residential · 3-phase'),
  ('inverter', 'Huawei', 'SUN2000-25K-MB0',   25,   null, true,  0, 5, 'Residential · 3-phase'),
  -- Commercial & industrial inverters
  ('inverter', 'Huawei', 'SUN2000-30KTL-M3',  30,   null, false, 0, 5, 'C&I'),
  ('inverter', 'Huawei', 'SUN2000-40KTL-M3',  40,   null, false, 0, 5, 'C&I'),
  ('inverter', 'Huawei', 'SUN2000-50KTL-M3',  50,   null, false, 0, 5, 'C&I'),
  ('inverter', 'Huawei', 'SUN2000-100KTL-M2', 100,  null, false, 0, 5, 'C&I'),
  ('inverter', 'Huawei', 'SUN2000-115KTL-M2', 115,  null, false, 0, 5, 'C&I'),
  -- Battery energy storage (LUNA2000)
  ('battery',  'Huawei', 'LUNA2000-5-S0',     null, 5,    false, 0, 10, 'Residential BESS'),
  ('battery',  'Huawei', 'LUNA2000-10-S0',    null, 10,   false, 0, 10, 'Residential BESS'),
  ('battery',  'Huawei', 'LUNA2000-15-S0',    null, 15,   false, 0, 10, 'Residential BESS'),
  ('battery',  'Huawei', 'LUNA2000-7-S1',     null, 6.9,  false, 0, 10, 'Residential BESS'),
  ('battery',  'Huawei', 'LUNA2000-14-S1',    null, 13.8, false, 0, 10, 'Residential BESS'),
  ('battery',  'Huawei', 'LUNA2000-21-S1',    null, 20.7, false, 0, 10, 'Residential BESS'),
  ('battery',  'Huawei', 'LUNA2000-215-2S10', null, 215,  false, 0, 10, 'C&I BESS'),
  -- EV chargers
  ('ev_charger', 'Huawei', 'SCharger-7KS-S0',  7,   null, false, 0, 2, 'AC charger · 1-phase'),
  ('ev_charger', 'Huawei', 'SCharger-22KT-S0', 22,  null, false, 0, 2, 'AC charger · 3-phase'),
  -- Accessories
  ('accessory', 'Huawei', 'Smart Power Sensor DDSU666-H', null, null, false, 0, 2, 'Meter · 1-phase'),
  ('accessory', 'Huawei', 'Smart Power Sensor DTSU666-H', null, null, false, 0, 2, 'Meter · 3-phase'),
  ('accessory', 'Huawei', 'Smart Dongle SDongleA-05',     null, null, false, 0, 2, 'Monitoring · FusionSolar'),
  ('accessory', 'Huawei', 'EMMA-A02',                     null, null, false, 0, 2, 'Energy manager'),
  ('accessory', 'Huawei', 'Backup Box-B1',                null, null, false, 0, 2, 'Backup'),
  ('accessory', 'Huawei', 'SUN2000-450W-P2',              null, null, false, 0, 5, 'PV optimizer'),
  ('accessory', 'Huawei', 'SUN2000-600W-P',               null, null, false, 0, 5, 'PV optimizer')
on conflict (type, brand, model) do nothing;
