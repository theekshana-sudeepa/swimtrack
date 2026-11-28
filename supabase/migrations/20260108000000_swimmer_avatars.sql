-- =============================================================================
-- SWIMTRACK V3 — SWIMMER PROFILE PHOTOS & AVATAR STORAGE
-- Postgres 15+ / Supabase Storage compatible
-- Allows both PIN-verified swimmers (own profile) and Admin/Coach (any swimmer)
-- to upload, crop, update, or remove profile photos.
-- =============================================================================

-- 1. Add avatar_url and avatar_updated_at columns to public.swimmers
ALTER TABLE public.swimmers
    ADD COLUMN IF NOT EXISTS avatar_url TEXT,
    ADD COLUMN IF NOT EXISTS avatar_updated_at TIMESTAMPTZ;

ALTER TABLE public.swimmers
    DROP CONSTRAINT IF EXISTS chk_swimmers_avatar_url_len;

ALTER TABLE public.swimmers
    ADD CONSTRAINT chk_swimmers_avatar_url_len
    CHECK (avatar_url IS NULL OR char_length(avatar_url) <= 250000);

-- 2. Provision Supabase Storage bucket for swimmer profile avatars
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'swimmer-avatars',
    'swimmer-avatars',
    true,
    2097152, -- 2 MB limit (client-side 320x320 WebP crops are ~15-35 KB)
    ARRAY['image/webp', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO UPDATE SET
    public = true,
    file_size_limit = 2097152,
    allowed_mime_types = ARRAY['image/webp', 'image/jpeg', 'image/png'];

-- 3. Storage Row Level Security Policies for swimmer-avatars
DROP POLICY IF EXISTS "Public read access for swimmer avatars" ON storage.objects;
CREATE POLICY "Public read access for swimmer avatars"
    ON storage.objects FOR SELECT
    USING (bucket_id = 'swimmer-avatars');

DROP POLICY IF EXISTS "Admin full access for swimmer avatars" ON storage.objects;
CREATE POLICY "Admin full access for swimmer avatars"
    ON storage.objects FOR ALL
    TO authenticated
    USING (bucket_id = 'swimmer-avatars')
    WITH CHECK (bucket_id = 'swimmer-avatars');
