ALTER TABLE calculator_weapons ADD COLUMN operative_health INTEGER CHECK (operative_health IS NULL OR operative_health BETWEEN 1 AND 25);

UPDATE calculator_weapons
SET operative_health = 8
WHERE mode = 'fight';
