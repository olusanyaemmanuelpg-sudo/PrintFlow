import { useState } from 'react';
import { API_BASE_URL } from '../api.js';

export function StaffLogin({ onSignedIn }) {
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    const formData = new FormData(e.currentTarget);
    try {
      const response = await fetch(`${API_BASE_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          email: formData.get('email'),
          password: formData.get('password'),
          mfaCode: formData.get('mfaCode'),
        }),
      });
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error?.message || 'Unable to sign in.');
      }
      if (!result.access_token || !result.user?.fullName) {
        throw new Error('The server returned an invalid sign-in response.');
      }

      onSignedIn({
        name: result.user.fullName,
        email: result.user.email,
        role: 'Staff',
        accessToken: result.access_token,
      });
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : 'Unable to sign in. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="view on" id="v-staff">
      <div className="pg">
        <div className="wrap">
          <div className="rapp">
            <h2>Staff sign in</h2>
            <p className="mute" style={{ margin: '6px 0 20px' }}>
              For PrintFlow staff only. Accounts are created by an
              administrator, so there is no sign-up. Enter your password and
              the current code from your authenticator app.
            </p>
            <form className="fm" onSubmit={submit}>
              <label>
                Staff email
                <input
                  name="email"
                  type="email"
                  autoComplete="username"
                  placeholder="name@printflow.ng"
                  required
                />
              </label>
              <label>
                Password
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              </label>
              <label>
                Authenticator code
                <input
                  className="cin"
                  name="mfaCode"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength="6"
                  placeholder="••••••"
                  aria-label="6-digit authenticator code"
                  style={{ letterSpacing: '0.25em' }}
                  required
                />
              </label>
              {error && <p className="er" role="alert">{error}</p>}
              <button className="btn w" disabled={submitting}>
                {submitting ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}

export default StaffLogin;
