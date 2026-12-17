import { useState } from 'react';
import { createAccount, emailLink, signIn, type AuthState } from '../auth';

/* The door.
 *
 *  Since 2026-12-16 there are no guests (Josmany's call: YC is over): a
 *  signed-out visitor sees this screen and nothing else — the gate in App.tsx
 *  does not mount the shell, boot, the stores or sync until `status` is
 *  `signed-in`, and `api/ai.ts` refuses a token that is not a real person's.
 *
 *  The form is the one that used to live in Settings → Security, lifted out
 *  whole: the same three ways in, all Supabase's own — a password sign-in, a
 *  new account, and an emailed link — and the same runner, where each action
 *  answers `null` for success and one sentence otherwise (src/auth.ts). The
 *  sentence stays on screen: a wrong password is worth being able to read
 *  twice. */
export default function SignIn({ account }: { account: AuthState }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  /* One runner for the three things this screen can do. */
  const attempt = async (what: () => Promise<string | null>, done: string) => {
    if (busy) return;
    setBusy(true);
    setNote(null);
    const problem = await what();
    setBusy(false);
    setNote(problem ?? done);
  };

  return (
    <div className="gate">
      <div className="gateCard">
        <div className="gateBrand">Eumae</div>
        {account.status === 'checking' ? (
          <div className="card s m">Checking…</div>
        ) : account.status === 'unconfigured' ? (
          <div className="card s m">
            This build has no sign-in configured, so it cannot reach its own server. It was built
            without VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY — both belong in the
            deployment's environment, and a build reads them as it is built.
          </div>
        ) : (
          <div className="card">
            <b>Sign in</b>
            <div className="s m" style={{ marginTop: 4, marginBottom: 10 }}>
              Eumae answers a signed-in person and nobody else. Your work stays on this device and
              syncs to your account.
            </div>
            <input
              className="sinput"
              type="email"
              id="email"
              name="email"
              value={email}
              placeholder="you@example.com"
              autoComplete="email"
              aria-label="Email"
              onChange={(e) => setEmail(e.target.value)}
            />
            <input
              className="sinput"
              type="password"
              id="password"
              name="password"
              value={password}
              placeholder="Password"
              autoComplete="current-password"
              aria-label="Password"
              onChange={(e) => setPassword(e.target.value)}
            />
            <div className="btns">
              <button
                className="pri"
                disabled={busy || !email.trim() || !password}
                onClick={() => attempt(() => signIn(email, password), 'Signed in')}
              >
                Sign in
              </button>
              <button
                disabled={busy || !email.trim() || !password}
                onClick={() => attempt(() => createAccount(email, password), 'Account created — you are signed in')}
              >
                Create account
              </button>
            </div>
            <div className="btns">
              <button
                className="gho"
                disabled={busy || !email.trim()}
                onClick={() => attempt(() => emailLink(email), 'Check your email for the link')}
              >
                Email me a link instead
              </button>
            </div>
            {note ? <div className="s m">{note}</div> : null}
            <div className="s m" style={{ marginTop: 8 }}>
              Passwords are Supabase's; nothing here stores one.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
