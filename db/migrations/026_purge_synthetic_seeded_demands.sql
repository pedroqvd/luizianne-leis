-- 026 — Remove demandas sintéticas semeadas pela migration 021.
-- A 021 inseriu 3 demandas genéricas por município (552) sem origem real no gabinete;
-- a 025 as replicou em `demands`. Demandas reais (created_by NOT NULL) são preservadas.

-- 1. Matches automáticos gerados a partir das demandas sintéticas (sem ação humana)
DELETE FROM edital_authority_tracking
WHERE notified_by IS NULL
  AND tracking_status = 'sugerido'
  AND (
    demand_id IS NULL
    OR demand_id IN (SELECT id FROM authority_demands WHERE created_by IS NULL)
  );

-- 2. Demandas v2 espelhadas do seed legado
DELETE FROM demands
WHERE legacy_authority_demand_id IS NOT NULL
  AND created_by IS NULL;

-- 3. Demandas legadas sintéticas
DELETE FROM authority_demands
WHERE created_by IS NULL;
