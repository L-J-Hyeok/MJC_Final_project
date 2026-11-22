-- Approved scope: shared navigation, candidate snapshot, review state and audit.
BEGIN;
CREATE TABLE public.admin_storage_documents (
 key TEXT PRIMARY KEY CHECK (key IN ('navigation','candidate_report','candidate_reviews')),
 payload JSONB NOT NULL,
 revision BIGINT NOT NULL DEFAULT 1 CHECK (revision > 0),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE public.admin_candidate_review_history (
 candidate_id TEXT NOT NULL,
 history_id TEXT NOT NULL,
 entry JSONB NOT NULL,
 recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(candidate_id,history_id)
);
ALTER TABLE public.admin_storage_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_candidate_review_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_storage_documents, public.admin_candidate_review_history FROM PUBLIC, anon, authenticated;
COMMIT;
