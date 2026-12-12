import { useState } from 'react'

export function Login({ next, onSignIn }) {
  const [step, setStep] = useState('in');
  const [error, setError] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createEmail, setCreateEmail] = useState('');
  const [code, setCode] = useState('');
  const names = {
    order: 'place your order',
    ticket: 'see your ticket',
    rider: 'open the rider app',
    vendor: 'open your shop',
    'apply-rider': 'apply as a rider',
    'apply-shop': 'list your shop',
  };
  const submit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (step === 'up') {
      setCreateName(fd.get('name'));
      setCreateEmail(fd.get('email'));
      setStep('otp');
    } else if (step === 'in') {
      onSignIn(fd.get('email'), createName);
    } else if (code === '1234')
      onSignIn(createEmail || 'student@oauife.edu.ng', createName || 'Student');
    else setError(true);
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
                  onClick={() => setStep('in')}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  className={step === 'up' ? 'on' : ''}
                  onClick={() => setStep('up')}
                >
                  Create account
                </button>
              </div>
            )}
            <form className="fm" onSubmit={submit}>
              {step === 'otp' && (
                <>
                  <p className="mute" style={{ marginBottom: '12px' }}>
                    We sent a 4-digit code to your email and phone. Demo code:
                    1234.
                  </p>
                  <input
                    className="cin"
                    inputMode="numeric"
                    maxLength="4"
                    placeholder="••••"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    aria-label="Verification code"
                  />
                  {error && (
                    <p className="er">
                      That code is wrong. Check your messages and try again.
                    </p>
                  )}
                  <button className="btn w">Verify and continue</button>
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
                      required
                    />
                  </label>
                  <label>
                    OAU email
                    <input
                      name="email"
                      type="email"
                      placeholder="Your OAU email"
                      required
                    />
                  </label>
                  <label>
                    Phone number
                    <input type="tel" placeholder="080…" />
                  </label>
                  <label>
                    Matric number
                    <input type="text" placeholder="e.g. CSC/2021/001" />
                  </label>
                  <label>
                    Password
                    <input
                      type="password"
                      placeholder="At least 8 characters"
                      required
                    />
                  </label>
                  <button className="btn w">Create account</button>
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
                      required
                    />
                  </label>
                  <label>
                    Password
                    <input
                      type="password"
                      placeholder="Your password"
                      required
                    />
                  </label>
                  <button className="btn w">Sign in</button>
                  <a className="lnk" href="#forgot-password">
                    Forgot your password?
                  </a>
                </>
              )}
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}

export default Login;
