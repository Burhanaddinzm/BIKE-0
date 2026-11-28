-- Default currency is now USD (configurable per deployment via DEFAULT_CURRENCY; the API always sends one).
-- Existing rows keep the currency they were recorded in.
alter table donor_bikes alter column currency set default 'USD';
alter table inventory_items alter column currency set default 'USD';
