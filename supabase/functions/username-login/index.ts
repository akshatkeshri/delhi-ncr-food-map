// Username + password login/reset without exposing account emails.
//
// Why an Edge Function? Supabase Auth signs in with email, not username.
// Resolving username -> email in the browser (e.g. via an anon RPC) would
// leak every user's email to anyone who knows their username. Instead this
// function looks up the email server-side with the service-role key,
// verifies the password with Supabase Auth, and returns only the session.
//
// Deploy: supabase functions deploy username-login
// Secrets SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are
// provided automatically by the Supabase Edge Functions runtime.
// Keep "Verify JWT" OFF for this function (callers are not signed in yet);
// it only ever returns a session after a correct password, and password
// reset responses are generic to avoid account enumeration.

import { createClient } from 'jsr:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const admin = createClient(url, serviceKey);
  const anon = createClient(url, anonKey);

  let body: { action?: string; username?: string; password?: string; redirectTo?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid request' }, 400);
  }
  const username = String(body.username ?? '').trim().toLowerCase().replace(/^@/, '');
  if (!/^[a-z0-9][a-z0-9._]{2,29}$/.test(username)) {
    return json({ error: 'Invalid username or password.' }, 401);
  }

  const { data: profile } = await admin
    .from('profiles')
    .select('id')
    .eq('username', username)
    .maybeSingle();
  if (!profile) {
    // Generic response: do not reveal whether the username exists.
    if (body.action === 'reset') return json({ ok: true });
    return json({ error: 'Invalid username or password.' }, 401);
  }
  const { data: userData } = await admin.auth.admin.getUserById(profile.id);
  const email = userData?.user?.email;
  if (!email) {
    if (body.action === 'reset') return json({ ok: true });
    return json({ error: 'Invalid username or password.' }, 401);
  }

  if (body.action === 'reset') {
    await anon.auth.resetPasswordForEmail(email, { redirectTo: body.redirectTo });
    return json({ ok: true });
  }

  if (body.action === 'login') {
    const { data, error } = await anon.auth.signInWithPassword({
      email,
      password: String(body.password ?? ''),
    });
    if (error || !data.session) return json({ error: 'Invalid username or password.' }, 401);
    return json({
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      },
    });
  }

  return json({ error: 'Unknown action' }, 400);
});
