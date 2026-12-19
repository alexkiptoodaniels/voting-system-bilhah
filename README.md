# voting-system-bilhah

## Supabase configuration

The browser configuration is set directly in `auth.js`:

- The Supabase project URL
- The Supabase publishable/anon key

Only the publishable/anon key belongs in browser code. Never place a
Supabase `service_role` key in this file or any other client-side code.

Run the complete `schema.sql` in the Supabase SQL Editor before going live. It
adds the `privacy_accepted_at` profile field and the secure privacy acceptance
function. This policy gate applies to both student and administrator accounts.
