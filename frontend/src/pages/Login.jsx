import { useState } from 'react';
import { apiRequest, setAccessToken } from '../api.js';

export function Login({ next, onSignIn }) {
  const [step, setStep] = useState('in');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [createEmail, setCreateEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const names = {
    order: 'place your order',
    ticket: 'see your ticket',
    rider: 'open the rider app',
    vendor: 'open your shop',
    'apply-rider': 'apply as a rider',
    'apply-shop': 'list your shop',
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    setSubmitting(true);
    const formData = new FormData(event.currentTarget);

    try {
      if (step === 'up') {
        const registrationPhone = String(formData.get('phone'));
        await apiRequest('/auth/register', {
          method: 'POST',
          auth: false,
          body: JSON.stringify({
            fullName: formData.get('name'),
            email: formData.get('email'),
            phone: registrationPhone,
            matricNumber: formData.get('matricNumber'),
            password: formData.get('password'),
          }),
        });
        setCreateEmail(String(formData.get('email')));
        setPhone(registrationPhone);
        setStep('otp');
        setMessage(
          'If your account needs phone verification, a code has been sent. If you already have a verified account, sign in instead.',
        );
      } else if (step === 'otp') {
        await apiRequest('/auth/verify-phone', {
          method: 'POST',
          auth: false,
          body: JSON.stringify({ phone, code }),
        });
        setStep('in');
        setMessage('Phone verified. Sign in with your email and password.');
      } else {
        const result = await apiRequest('/auth/login', {
          method: 'POST',
          auth: false,
          body: JSON.stringify({
            email: formData.get('email'),
            password: formData.get('password'),
          }),
        });
        setAccessToken(result.access_token);
        await onSignIn(result.user);
      }
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : 'The request could not be completed. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const resendCode = async () => {
    setError('');
    setMessage('');
    setSubmitting(true);
    try {
      await apiRequest('/auth/verify-phone/resend', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({ phone }),
      });
      setMessage('If your account is awaiting verification, a new code was sent.');
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not resend the code. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="view on" id="v-login">
      <div className="pg">
        <div className="wrap">
          <div className="rapp">
            <h2>
              {step === 'otp'
                ? 'Verify your account'
                : next
                  ? `Sign in to ${names[next] || 'continue'}`
                  : 'Welcome to PrintFlow'}
            </h2>
            <p className="mute" style={{ marginTop: '6px' }}>
              One account for ordering, delivering and running a shop.
            </p>
            {step !== 'otp' && (
              <div className="atabs">
                <button
                  type="button"
                  className={step === 'in' ? 'on' : ''}
                  onClick={() => {
                    setStep('in');
                    setError('');
                    setMessage('');
                  }}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  className={step === 'up' ? 'on' : ''}
                  onClick={() => {
                    setStep('up');
                    setError('');
                    setMessage('');
                  }}
                >
                  Create account
                </button>
              </div>
            )}
            <form className="fm" onSubmit={submit}>
              {step === 'otp' && (
                <>
                  <p className="mute" style={{ marginBottom: '12px' }}>
                    Enter the six-digit code if one arrived at {phone}. If your
                    account is already verified, return to sign in instead.
                  </p>
                  <input
                    className="cin"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    placeholder="••••••"
                    value={code}
                    onChange={(event) =>
                      setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                    }
                    aria-label="Six-digit verification code"
                    required
                  />
                  <button className="btn w" disabled={submitting}>
                    {submitting ? 'Verifying…' : 'Verify phone'}
                  </button>
                  <button
                    className="lnk"
                    type="button"
                    onClick={resendCode}
                    disabled={submitting}
                  >
                    Resend verification code
                  </button>
                  <button
                    className="lnk"
                    type="button"
                    onClick={() => {
                      setStep('in');
                      setCode('');
                      setError('');
                      setMessage('Sign in with your existing account.');
                    }}
                    disabled={submitting}
                  >
                    Back to sign in
                  </button>
                </>
              )}
              {step === 'up' && (
                <>
                  <label>
                    Full name
                    <input
                      name="name"
                      type="text"
                      placeholder="As on your student ID"
                      autoComplete="name"
                      required
                    />
                  </label>
                  <label>
                    OAU email
                    <input
                      name="email"
                      type="email"
                      placeholder="Your OAU email"
                      autoComplete="email"
                      required
                    />
                  </label>
                  <label>
                    Phone number
                    <input
                      name="phone"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]{11}"
                      maxLength={11}
                      placeholder="080…"
                      title="Enter exactly 11 digits."
                      onInput={(event) => {
                        event.currentTarget.value = event.currentTarget.value
                          .replace(/\D/g, '')
                          .slice(0, 11);
                      }}
                      required
                    />
                  </label>
                  <label>
                    Matric number
                    <input
                      name="matricNumber"
                      type="text"
                      placeholder="e.g. CSC/2023/110"
                      pattern="[A-Z]{3}/[0-9]{4}/[0-9]{3}"
                      maxLength={12}
                      title="Use the format ABC/2023/110."
                      onInput={(event) => {
                        event.currentTarget.value =
                          event.currentTarget.value.toUpperCase();
                      }}
                      required
                    />
                  </label>
                  <label>
                    Password
                    <input
                      name="password"
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      placeholder="At least 8 characters"
                      required
                    />
                  </label>
                  <button className="btn w" disabled={submitting}>
                    {submitting ? 'Creating account…' : 'Create account'}
                  </button>
                </>
              )}
              {step === 'in' && (
                <>
                  <label>
                    OAU email
                    <input
                      name="email"
                      type="email"
                      placeholder="Your OAU email"
                      autoComplete="username"
                      defaultValue={createEmail}
                      required
                    />
                  </label>
                  <label>
                    Password
                    <input
                      name="password"
                      type="password"
                      autoComplete="current-password"
                      placeholder="Your password"
                      required
                    />
                  </label>
                  <button className="btn w" disabled={submitting}>
                    {submitting ? 'Signing in…' : 'Sign in'}
                  </button>
                  <a className="lnk" href="#forgot-password">
                    Forgot your password?
                  </a>
                </>
              )}
              {message && <p className="ok" role="status">{message}</p>}
              {error && <p className="er" role="alert">{error}</p>}
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}

export default Login;
