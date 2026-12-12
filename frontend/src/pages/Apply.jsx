
import { useState } from 'react';

export function Apply({ kind, user, roleStatus, onSubmit }) {
  const [error, setError] = useState('');
  const rider = kind === 'rider';
  if (roleStatus === 'pending')
    return (
      <section className="view on" id="v-apply">
        <div className="pg">
          <div className="wrap">
            <div className="rapp">
              <h2>
                {rider
                  ? 'Apply to be a rider'
                  : 'Apply to list your print shop'}
              </h2>
              <p className="mute" style={{ margin: '6px 0 20px' }}>
                {rider
                  ? 'We verify every rider before they can accept deliveries.'
                  : 'We verify every shop before it can receive orders.'}
              </p>
              <div className="ok">
                <b>Application received.</b>
                <br />
                We’ll review it in about 24 hours and notify you by SMS and
                email. You can’t go online until you’re approved.
              </div>
              <a className="btn w" href="#account">
                Back to account
              </a>
            </div>
          </div>
        </div>
      </section>
    );
  const submit = (e) => {
    e.preventDefault();
    if (!onSubmit) {
      setError('Applications cannot be submitted yet because this service is not available.');
      return;
    }
    const fd = new FormData(e.currentTarget);
    onSubmit(
      rider ? 'rider' : 'shop',
      rider ? `${user.fullName}` : fd.get('shopName') || 'Kings Digital Press',
    );
  };
  return (
    <section className="view on" id="v-apply">
      <div className="pg">
        <div className="wrap">
          <div className="rapp">
            <h2>
              {rider ? 'Apply to be a rider' : 'Apply to list your print shop'}
            </h2>
            <p className="mute" style={{ margin: '6px 0 20px' }}>
              {rider
                ? 'We verify every rider before they can accept deliveries.'
                : 'We verify every shop before it can receive orders.'}
            </p>
            <form className="fm" onSubmit={submit}>
              {rider ? (
                <>
                  <label>
                    Phone number
                    <input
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
                    Hostel or area you stay in
                    <input
                      type="text"
                      placeholder="e.g. Angola Hall"
                      required
                    />
                  </label>
                  <label>
                    How will you deliver
                    <select>
                      <option>On foot</option>
                      <option>Bicycle</option>
                      <option>Motorbike</option>
                    </select>
                  </label>
                  <label>
                    OAU student ID
                    <input type="file" accept="image/*" required />
                    <span className="note">A clear photo of the front</span>
                  </label>
                  <label>
                    Selfie
                    <input type="file" accept="image/*" required />
                    <span className="note">So students can recognise you</span>
                  </label>
                  <label>
                    Payout account
                    <input
                      type="text"
                      placeholder="Bank and account number"
                      required
                    />
                  </label>
                </>
              ) : (
                <>
                  <label>
                    Shop name
                    <input
                      name="shopName"
                      type="text"
                      placeholder="e.g. Kings Digital Press"
                      required
                    />
                  </label>
                  <label>
                    Shop address
                    <input
                      type="text"
                      placeholder="Street or landmark near OAU"
                      required
                    />
                  </label>
                  <label>
                    Shop phone
                    <input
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
                    CAC or business number
                    <input type="text" placeholder="Optional" />
                  </label>
                  <label>
                    Photo of your shop front
                    <input type="file" accept="image/*" required />
                    <span className="note">Helps us verify your location</span>
                  </label>
                  <label>
                    Who delivers for you
                    <select>
                      <option>Pickup only</option>
                      <option>I have my own runner</option>
                    </select>
                  </label>
                  <label>
                    Payout account
                    <input
                      type="text"
                      placeholder="Bank and account number"
                      required
                    />
                  </label>
                </>
              )}
              <label className="chk">
                <input type="checkbox" required />
                <span>
                  {rider
                    ? 'I will only hand over documents against the student’s six-digit code, and I agree to share my location during deliveries.'
                    : 'I confirm my details are correct and I will delete customers’ files after printing.'}
                </span>
              </label>
              {error && <p className="er" role="alert">{error}</p>}
              <button className="btn w">Submit application</button>
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}

export default Apply;
