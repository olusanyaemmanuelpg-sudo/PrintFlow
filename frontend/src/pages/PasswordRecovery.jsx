import { useState } from 'react';
import { apiRequest } from '../api.js';

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await apiRequest('/auth/password/forgot', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({ email }),
      });
      setSent(true);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not request a reset code. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="view on" id="v-forgot-password">
      <div className="pg">
        <div className="wrap">
          <div className="rapp">
            {sent ? (
              <>
                <h2>Check your phone</h2>
                <p className="mute" style={{ margin: '8px 0 20px' }}>
                  If an account exists for {email}, a password reset code was
                  sent to its verified phone number.
                </p>
                <div className="card">
                  <p>Enter the six-digit code on the reset form to choose a new password.</p>
                  <a
                    className="btn w"
                    href="#reset-password"
                    style={{ marginTop: '16px' }}
                  >
                    Continue to reset password
                  </a>
                </div>
                <a className="lnk" href="#login">Back to sign in</a>
              </>
            ) : (
              <>
                <h2>Forgot your password?</h2>
                <p className="mute" style={{ margin: '8px 0 20px' }}>
                  Enter the email address linked to your PrintFlow account. We’ll
                  send a reset code to its verified phone number.
                </p>
                <form className="fm" onSubmit={submit}>
                  <label>
                    Email address
                    <input
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      required
                    />
                  </label>
                  {error && <p className="er" role="alert">{error}</p>}
                  <button className="btn w" disabled={submitting}>
                    {submitting ? 'Sending…' : 'Send reset code'}
                  </button>
                </form>
                <a className="lnk" href="#login">Back to sign in</a>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

export function ResetPassword() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [complete, setComplete] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    if (password !== confirmPassword) {
      setError('The passwords do not match. Please check and try again.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await apiRequest('/auth/password/reset', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({ email, code, newPassword: password }),
      });
      setComplete(true);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not reset the password. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="view on" id="v-reset-password">
      <div className="pg">
        <div className="wrap">
          <div className="rapp">
            {complete ? (
              <>
                <h2>Password reset complete</h2>
                <p className="mute" style={{ margin: '8px 0 20px' }}>
                  Your password has been updated. Sign in with your new password.
                </p>
                <a className="btn w" href="#login">Back to sign in</a>
              </>
            ) : (
              <>
                <h2>Set a new password</h2>
                <p className="mute" style={{ margin: '8px 0 20px' }}>
                  Enter your account email and the six-digit code sent to your
                  verified phone.
                </p>
                <form className="fm" onSubmit={submit}>
                  <label>
                    Email address
                    <input
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Reset code
                    <input
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      value={code}
                      onChange={(event) =>
                        setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      required
                    />
                  </label>
                  <label>
                    New password
                    <input
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Confirm new password
                    <input
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      required
                    />
                  </label>
                  {error && <p className="er" role="alert">{error}</p>}
                  <button className="btn w" disabled={submitting}>
                    {submitting ? 'Resetting…' : 'Reset password'}
                  </button>
                </form>
                <a className="lnk" href="#login">Back to sign in</a>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
