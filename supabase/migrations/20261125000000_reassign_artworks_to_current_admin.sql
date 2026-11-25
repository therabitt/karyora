-- Migration: 20261125000000_reassign_artworks_to_current_admin.sql
-- Description: One-time data fix. Artworks created under the previous admin account
-- still reference that account's profile in artworks.profile_id. Reassign them to the
-- current admin profile so the portfolio's ownership data is consistent.
--
-- Notes:
--   * Only public.artworks.profile_id is changed. No profile, auth user, offering,
--     or storage object is modified or deleted (profiles are referenced with
--     ON DELETE RESTRICT and must be kept for other portfolio maintainers).
--   * The existing trg_artworks_updated_at trigger will refresh updated_at on the
--     affected rows; no other columns change.
--   * Safe to re-run: once reassigned, no rows match the WHERE clause.
--   * Safe on a fresh/local database: the EXISTS guard turns this into a no-op when
--     the target profile does not exist, so it cannot violate the foreign key.
--   * Code no longer filters artwork mutations by profile_id, so this migration is
--     for data consistency, not for access.

UPDATE public.artworks
SET profile_id = '16be3181-7c0c-4a32-95b9-8628412a8527'
WHERE profile_id = '0682850e-2545-4273-a31b-d232a34a867b'
  AND EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = '16be3181-7c0c-4a32-95b9-8628412a8527'
  );
