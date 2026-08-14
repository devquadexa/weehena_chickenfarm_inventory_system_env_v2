/*
# Add final_delivery_weight_locked column to orders

1. Purpose
   - Locks final delivery weights after the Sales Rep saves them the first time.
   - Once locked, the Sales Rep can only VIEW the previously saved weights, not update them.

2. Changes
   - Adds `final_delivery_weight_locked` boolean column to `orders`.
   - Defaults to `false` so existing orders remain editable until their first save.
   - No RLS policy changes needed — existing order policies already govern access.
*/

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS final_delivery_weight_locked boolean NOT NULL DEFAULT false;
