BEGIN;

ALTER TABLE ooda_iterations ADD COLUMN IF NOT EXISTS decision_history JSONB NOT NULL DEFAULT '[]';

CREATE OR REPLACE FUNCTION lock_ooda_decision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status = 'COMPLETED' OR NEW.decision_history IS DISTINCT FROM OLD.decision_history THEN
        RAISE EXCEPTION 'Decision history is immutable' USING ERRCODE = '23514';
    END IF;
    IF OLD.decided_at IS NOT NULL AND
       (NEW.status NOT IN ('ACT','COMPLETED') OR
        (OLD.selected_solution_id, OLD.decision_rationale, OLD.hypothesis, OLD.decided_at)
        IS DISTINCT FROM (NEW.selected_solution_id, NEW.decision_rationale, NEW.hypothesis, NEW.decided_at)) THEN
        IF NEW.status <> 'ACT' OR NEW.selected_solution_id = OLD.selected_solution_id OR
           current_setting('frw.replace_decision', true) IS DISTINCT FROM 'yes' THEN
            RAISE EXCEPTION 'Decision is already locked' USING ERRCODE = '23514';
        END IF;
        SELECT OLD.decision_history || jsonb_build_array(jsonb_build_object(
            'candidate_id', c.id, 'title', c.title, 'rationale', OLD.decision_rationale,
            'hypothesis', OLD.hypothesis, 'decided_at', OLD.decided_at,
            'delivery_id', p.active_delivery_id, 'delivery_mode', p.delivery_mode
        )) INTO NEW.decision_history
        FROM projects p JOIN solution_candidates c ON c.project_id=p.id
        WHERE p.id=OLD.project_id AND c.id=OLD.selected_solution_id;
    END IF;
    RETURN NEW;
END;
$$;

COMMIT;
