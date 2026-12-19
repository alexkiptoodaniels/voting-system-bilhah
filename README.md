# voting-system-bilhah

## Supabase configuration

The app retrieves its Supabase settings from `/api/config`. On Vercel, add
these project environment variables:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`

Redeploy after adding or changing them. The values must be the project URL and
anon/public key from the Supabase project settings.

Run the complete `schema.sql` in the Supabase SQL Editor before going live. It
adds the `privacy_accepted_at` profile field and the secure privacy acceptance
function. This policy gate applies to both student and administrator accounts.
