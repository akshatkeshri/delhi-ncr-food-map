// Username + password login/reset without exposing account emails.
//
// Supabase Auth signs in with email, not username. This function resolves
// username -> email server-side with the admin client, verifies the password
// with Supabase Auth, and returns only the session.
//
// Deploy with Verify JWT OFF. The publishable-key check below only gates the
// endpoint to this app's clients; the password is the real authentication.

import { withSupabase } from 'npm:@supabase/server@^1';

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

export default {
  fetch: withSupabase({ auth: 'publishable' }, async (req, ctx) => {
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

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

    const { data: profile, error: profileError } = await ctx.supabaseAdmin
      .from('profiles')
      .select('id')
      .eq('username', username)
      .maybeSingle();
    if (profileError) {
      console.error('username-login profile lookup failed', profileError);
      return json({ error: 'Username login is temporarily unavailable. Try email login.' }, 500);
    }
    if (!profile) {
      if (body.action === 'reset') return json({ ok: true });
      return json({ error: 'Invalid username or password.' }, 401);
    }

    const { data: userData, error: userError } = await ctx.supabaseAdmin.auth.admin.getUserById(profile.id);
    const email = userData?.user?.email;
    if (userError || !email) {
      console.error('username-login user lookup failed', userError);
      if (body.action === 'reset') return json({ ok: true });
      return json({ error: 'Username login is temporarily unavailable. Try email login.' }, 500);
    }

    if (body.action === 'reset') {
      const { error } = await ctx.supabase.auth.resetPasswordForEmail(email, {
        redirectTo: body.redirectTo,
      });
      if (error) console.error('username-login reset failed', error);
      return json({ ok: true });
    }

    if (body.action === 'login') {
      const { data, error } = await ctx.supabase.auth.signInWithPassword({
        email,
        password: String(body.password ?? ''),
      });
      if (error || !data.session) {
        if (error?.code === 'email_not_confirmed') {
          return json({ error: 'Confirm your email first, then log in.' }, 403);
        }
        if (error?.status === 429) {
          return json({ error: 'Too many login attempts. Wait a bit and try again.' }, 429);
        }
        return json({ error: 'Invalid username or password.' }, 401);
      }
      return json({
        session: {
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
        },
      });
    }

    return json({ error: 'Unknown action' }, 400);
  }),
};
