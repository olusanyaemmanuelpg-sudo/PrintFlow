import { useState } from 'react'

export function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)

  const submit = (event) => {
    event.preventDefault()
    setSent(true)
  }

  return (
    <section className="view on" id="v-forgot-password">
      <div className="pg">
        <div className="wrap">
          <div className="rapp">
            {sent ? (
              <>
                <h2>Check your email</h2>
                <p className="mute" style={{ margin: '8px 0 20px' }}>
                  If an account exists for {email}, password reset instructions
                  will be sent to that address. This prototype does not send
                  email yet.
                </p>
                <div className="card">
                  <p>
                    For the UI demo, you can open the reset form directly. A
                    production reset page must be opened with a valid,
                    single-use token from the email.
                  </p>
                  <a className="btn w" href="#reset-password" style={{ marginTop: '16px' }}>
                    Continue to demo reset form
                  </a>
                </div>
                <a className="lnk" href="#login">Back to sign in</a>
              </>
            ) : (
              <>
                <h2>Forgot your password?</h2>
                <p className="mute" style={{ margin: '8px 0 20px' }}>
                  Enter the email address linked to your PrintFlow account. We’ll
                  send instructions to reset your password.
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
                  <button className="btn w">Send reset instructions</button>
                </form>
                <a className="lnk" href="#login">Back to sign in</a>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

export function ResetPassword() {
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [complete, setComplete] = useState(false)

  const submit = (event) => {
    event.preventDefault()
    if (password.length < 8) {
      setError('Use at least 8 characters for your new password.')
      return
    }
    if (password !== confirmPassword) {
      setError('The passwords do not match. Please check and try again.')
      return
    }
    setError('')
    setComplete(true)
  }

  return (
    <section className="view on" id="v-reset-password">
      <div className="pg">
        <div className="wrap">
          <div className="rapp">
            {complete ? (
              <>
                <h2>Password reset complete</h2>
                <p className="mute" style={{ margin: '8px 0 20px' }}>
                  The demo form accepted your new password. No password is saved
                  because this prototype is not connected to an authentication
                  backend.
                </p>
                <a className="btn w" href="#login">Back to sign in</a>
              </>
            ) : (
              <>
                <h2>Set a new password</h2>
                <p className="mute" style={{ margin: '8px 0 20px' }}>
                  Choose a new password for your PrintFlow account. In
                  production, this page must verify a single-use reset token
                  before accepting a change.
                </p>
                <form className="fm" onSubmit={submit}>
                  <label>
                    New password
                    <input
                      type="password"
                      autoComplete="new-password"
                      minLength="8"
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
                      minLength="8"
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      required
                    />
                  </label>
                  {error && <p className="er">{error}</p>}
                  <button className="btn w">Reset password</button>
                </form>
                <a className="lnk" href="#login">Back to sign in</a>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
