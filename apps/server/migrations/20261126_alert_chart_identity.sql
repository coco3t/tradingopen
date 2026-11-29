-- Apply before deploying code that reads these columns. Existing alerts remain unscoped.
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS layout_id text;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS chart_id text;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'alerts_chart_identity_pair' AND conrelid = 'alerts'::regclass) THEN
    ALTER TABLE alerts ADD CONSTRAINT alerts_chart_identity_pair CHECK (
      (layout_id IS NULL AND chart_id IS NULL) OR
      (layout_id IS NOT NULL AND chart_id IS NOT NULL AND
       length(btrim(layout_id)) > 0 AND length(btrim(chart_id)) > 0 AND
       layout_id = btrim(layout_id) AND chart_id = btrim(chart_id))
    );
  END IF;
END $$;
