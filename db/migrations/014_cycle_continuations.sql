BEGIN;
ALTER TABLE ooda_iterations ADD COLUMN IF NOT EXISTS continued_reason text
    CHECK (continued_reason IN ('solution','goal','evidence'));
ALTER TABLE ooda_iterations ADD COLUMN IF NOT EXISTS prior_delivery_id uuid;
ALTER TABLE ooda_iterations DROP CONSTRAINT IF EXISTS ooda_iterations_check2;
ALTER TABLE ooda_iterations DROP CONSTRAINT IF EXISTS cycle_completion_kind;
ALTER TABLE ooda_iterations ADD CONSTRAINT cycle_completion_kind CHECK (
    (status='COMPLETED') = (accepted_delivery_id IS NOT NULL OR continued_reason IS NOT NULL)
    AND NOT (accepted_delivery_id IS NOT NULL AND continued_reason IS NOT NULL)
    AND (prior_delivery_id IS NULL OR continued_reason IS NOT NULL)
);
COMMIT;
