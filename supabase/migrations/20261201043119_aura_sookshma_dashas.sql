BEGIN;

-- Required for preventing overlapping Dasha periods
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS public.user_dashas_aura (

    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    birth_detail_id uuid NOT NULL
        REFERENCES public.birth_details(id)
        ON DELETE CASCADE,

    -- Maha Dasha
    maha_dasa text NOT NULL,
    maha_start_at timestamptz NOT NULL,
    maha_end_at timestamptz NOT NULL,

    -- Antar Dasha
    antar_dasa text NOT NULL,
    antar_start_at timestamptz NOT NULL,
    antar_end_at timestamptz NOT NULL,

    -- Pratyantar Dasha
    pratyantar_dasa text NOT NULL,
    pratyantar_start_at timestamptz NOT NULL,
    pratyantar_end_at timestamptz NOT NULL,

    -- Sookshma Antar Dasha
    sookshma_antar_dasa text NOT NULL,
    sookshma_start_at timestamptz NOT NULL,
    sookshma_end_at timestamptz NOT NULL,

    created_at timestamptz NOT NULL DEFAULT NOW(),

    -- Validate Dasha lords
    CONSTRAINT valid_dasha_lords CHECK (
        ARRAY[
            maha_dasa,
            antar_dasa,
            pratyantar_dasa,
            sookshma_antar_dasa
        ] <@ ARRAY[
            'Sun', 'Moon', 'Mars',
            'Mercury', 'Jupiter', 'Venus',
            'Saturn', 'Rahu', 'Ketu'
        ]::text[]
    ),

    -- Validate period durations
    CONSTRAINT valid_dasha_durations CHECK (
        maha_end_at > maha_start_at
        AND antar_end_at > antar_start_at
        AND pratyantar_end_at > pratyantar_start_at
        AND sookshma_end_at > sookshma_start_at
    ),

    -- Antar must be within Maha
    CONSTRAINT valid_antar_period CHECK (
        antar_start_at >= maha_start_at
        AND antar_end_at <= maha_end_at
    ),

    -- Pratyantar must be within Antar
    CONSTRAINT valid_pratyantar_period CHECK (
        pratyantar_start_at >= antar_start_at
        AND pratyantar_end_at <= antar_end_at
    ),

    -- Sookshma must be within Pratyantar
    CONSTRAINT valid_sookshma_period CHECK (
        sookshma_start_at >= pratyantar_start_at
        AND sookshma_end_at <= pratyantar_end_at
    ),

    -- Prevent duplicate periods
    CONSTRAINT unique_aura_dasha_period UNIQUE (
        birth_detail_id,
        sookshma_start_at
    ),

    -- Prevent overlapping Sookshma periods
    CONSTRAINT no_overlapping_aura_dashas
        EXCLUDE USING gist (
            birth_detail_id WITH =,
            tstzrange(
                sookshma_start_at,
                sookshma_end_at,
                '[)'
            ) WITH &&
        )
);

-- Index for future date retrieval
CREATE INDEX IF NOT EXISTS idx_user_dashas_aura_lookup
ON public.user_dashas_aura (
    birth_detail_id,
    sookshma_start_at,
    sookshma_end_at
);

-- Enable Row Level Security
ALTER TABLE public.user_dashas_aura
ENABLE ROW LEVEL SECURITY;

-- Users can only read their own Dasha periods
DROP POLICY IF EXISTS "Users can read own aura dashas" ON public.user_dashas_aura;
CREATE POLICY "Users can read own aura dashas"
ON public.user_dashas_aura
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.birth_details bd
        WHERE bd.id = user_dashas_aura.birth_detail_id
          AND bd.user_id = (SELECT auth.uid())
    )
);

-- Restrict client permissions
REVOKE ALL ON public.user_dashas_aura
FROM PUBLIC, anon, authenticated;

-- Authenticated users have read-only access
GRANT SELECT ON public.user_dashas_aura
TO authenticated;

-- Backend has full data access
GRANT SELECT, INSERT, UPDATE, DELETE
ON public.user_dashas_aura
TO service_role;

COMMENT ON TABLE public.user_dashas_aura IS
'Stores future Vimshottari Dasha timelines up to Sookshma Antar Dasha for Ask AURA ad hoc predictions.';

COMMIT;