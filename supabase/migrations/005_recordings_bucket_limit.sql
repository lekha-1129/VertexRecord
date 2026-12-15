-- Allow large recordings (up to 500 MB) in the private recordings bucket
-- Note: Supabase Free plan enforces a 50 MB project-wide file cap; Pro+ supports larger files.
UPDATE storage.buckets
SET file_size_limit = 524288000
WHERE id = 'recordings';
