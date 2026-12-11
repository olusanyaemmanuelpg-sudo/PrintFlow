import { useState } from 'react'

export function StaffLogin({ onSignedIn }) {
  const [step, setStep] = useState('in'),
    [email, setEmail] = useState(''),
    [code, setCode] = useState(''),
    [error, setError] = useState(false);
  const submit = (e) => {
    e.preventDefault();
    if (step === 'in') {
      const fd = new FormData(e.currentTarget);
      setEmail(fd.get('email'));
      setStep('code');
    } else if (code === '123456') {
      const name = email.split('@')[0] || 'Staff';
      onSignedIn({
        name: name.charAt(0).toUpperCase() + name.slice(1),
        role: 'Reviewer',
      });
    } else setError(true);
  };
  return (
    <section className="view on" id="v-staff">
      <div className="pg">
        <div className="wrap">
          <div className="rapp">
            <h2>{step === 'in' ? 'Staff sign in' : 'Two-step verification'}</h2>
            <p className="mute" style={{ margin: '6px 0 20px' }}>
              For PrintFlow staff only. Accounts are created by an
              administrator, so there is no sign-up. Sessions end after 30
              minutes without activity.
            </p>
            <form className="fm" onSubmit={submit}>
              {step === 'in' ? (
                <>
                  <label>
                    Staff email
                    <input
                      name="email"
                      type="email"
                      placeholder="name@printflow.ng"
                      required
                    />
                  </label>
                  <label>
                    Password
                    <input type="password" required />
                  </label>
                  <button className="btn w">Continue</button>
                </>
              ) : (
                <>
                  <p className="mute" style={{ marginBottom: '12px' }}>
                    Enter the 6-digit code from your authenticator app. Demo
                    code: 123456.
                  </p>
                  <input
                    className="cin"
                    inputMode="numeric"
                    maxLength="6"
                    placeholder="••••••"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    aria-label="Authenticator code"
                    style={{ letterSpacing: '0.25em' }}
                  />
                  {error && (
                    <p className="er">That code is wrong or has expired.</p>
                  )}
                  <button className="btn w">Verify and sign in</button>
                </>
              )}
            </form>
            <p className="note">
              Demo: use any staff email and password, then the code 123456.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

export default StaffLogin;
