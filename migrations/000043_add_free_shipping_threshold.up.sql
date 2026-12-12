-- Subtotal (in cents) at which a delivery option becomes free. NULL = never.
-- Standard gets the $50 threshold the storefront advertises.
ALTER TABLE delivery_options
  ADD COLUMN free_over_cents BIGINT CHECK (free_over_cents > 0);

UPDATE delivery_options SET free_over_cents = 5000 WHERE code = 'standard';
