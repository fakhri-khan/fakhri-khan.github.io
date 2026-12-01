import { createEnrollmentHandler } from './enrollment.mjs';

Deno.serve(createEnrollmentHandler({
  url: Deno.env.get('SUPABASE_URL'),
  serverKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  anonKey: Deno.env.get('SUPABASE_ANON_KEY')
}));
