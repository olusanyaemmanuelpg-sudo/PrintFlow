import { useState } from 'react';
import { apiRequest, setAccessToken } from '../api.js';

export function StaffLogin({ onSignedIn }) {
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [acceptingInvitation, setAcceptingInvitation] = useState(false);
  const [enrollmentUri, setEnrollmentUri] = useState('');
  const invitationToken = new URLSearchParams(
    (location.hash.split('?')[1] || ''),
  ).get('invite');

  const acceptInvitation = async () => {
    setError('');
    setAcceptingInvitation(true);
    try {
      const result = await apiRequest('/admin/staff-invitations/accept', {
        method: 'POST',
        body: JSON.stringify({ token: invitationToken }),
      });
      setEnrollmentUri(result.mfa_enrollment_uri);
      location.hash = 'staff';
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not accept this staff invitation.',
      );
    } finally {
      setAcceptingInvitation(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    const formData = new FormData(e.currentTarget);
    try {
      const result = await apiRequest('/auth/login', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({
          email: formData.get('email'),
          password: formData.get('password'),
          mfaCode: formData.get('mfaCode'),
        }),
      });
      if (!result.access_token || !result.user?.fullName) {
        throw new Error('The server returned an invalid sign-in response.');
      }

      setAccessToken(result.access_token);
      try {
        await apiRequest('/admin/staff/me');
      } catch (staffError) {
        await apiRequest('/auth/logout', { method: 'POST' }).catch(() => {});
        setAccessToken(null);
        throw new Error(
          staffError instanceof Error && staffError.message
            ? staffError.message
            : 'Staff admin access is required for this page.',
        );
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
            {invitationToken && (
              <div className="card">
                <h3>Accept staff invitation</h3>
                <p className="mute">
                  Sign in to the PrintFlow account that received this invitation before accepting it. The invite is single-use.
                </p>
                <button
                  type="button"
                  className="btn ghost"
                  disabled={acceptingInvitation}
                  onClick={acceptInvitation}
                >
                  {acceptingInvitation ? 'Accepting…' : 'Accept invitation and set up MFA'}
                </button>
              </div>
            )}
            {enrollmentUri && (
              <div className="card" role="status">
                <h3>Enroll your authenticator</h3>
                <p className="note">
                  Scan this URI in your authenticator app, then sign in below with your password and current six-digit code. Keep the enrollment URI private.
                </p>
                <textarea
                  aria-label="Private authenticator enrollment URI"
                  readOnly
                  value={enrollmentUri}
                  rows={3}
                />
              </div>
            )}
            <p className="mute" style={{ margin: '6px 0 20px' }}>
              For PrintFlow staff only. Accounts are created by an
              administrator. Enter your password and the current code from
              your authenticator app.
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
