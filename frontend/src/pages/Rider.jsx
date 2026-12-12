import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import { NAIRA } from './common.jsx';
import { LiveMap } from './components.jsx';

const destinationLabel = (destination) => {
  if (typeof destination === 'string') return destination;
  if (!destination || typeof destination !== 'object') {
    return 'Drop-off location';
  }
  return (
    destination.hostel ||
    destination.address ||
    destination.area ||
    'Drop-off location'
  );
};

const asOffer = (offer) => ({
  id: offer.id,
  shop: offer.pickup_address || 'Pickup location',
  to: destinationLabel(offer.destination),
  fee: Number(offer.rider_payout_kobo) / 100,
});

export function Rider({ userName }) {
  const [online, setOnline] = useState(true);
  const [job, setJob] = useState(null);
  const [offers, setOffers] = useState([]);
  const [earned, setEarned] = useState(0);
  const [deliveries, setDeliveries] = useState(0);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const activeJobId = job?.id;
  const jobStatus = job?.status;

  const loadRiderData = useCallback(async () => {
    const [offerResult, earningsResult] = await Promise.all([
      apiRequest('/rider/offers'),
      apiRequest('/riders/me/earnings'),
    ]);
    setOffers(offerResult.offers.map(asOffer));
    setEarned(Number(earningsResult.earnings.earnings_kobo) / 100);
    setDeliveries(Number(earningsResult.earnings.completed_jobs));
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        await loadRiderData();
      } catch (requestError) {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Could not load rider information.',
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [loadRiderData]);

  useEffect(() => {
    if (!activeJobId || jobStatus === 'claimed') return undefined;
    if (!navigator.geolocation) return undefined;

    const watchId = navigator.geolocation.watchPosition(
      async ({ coords }) => {
        try {
          await apiRequest(
            `/delivery-jobs/${encodeURIComponent(activeJobId)}/location`,
            {
              method: 'POST',
              body: JSON.stringify({
                latitude: coords.latitude,
                longitude: coords.longitude,
                accuracy: coords.accuracy,
              }),
            },
          );
        } catch (requestError) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Could not share your delivery location.',
          );
        }
      },
      () => setError('Allow location access to share your delivery progress.'),
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [activeJobId, jobStatus]);

  const accept = async (offer) => {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const result = await apiRequest(
        `/delivery-jobs/${encodeURIComponent(offer.id)}/claim`,
        {
          method: 'POST',
          headers: { 'Idempotency-Key': crypto.randomUUID() },
        },
      );
      setJob({
        ...offer,
        id: result.delivery_job.id,
        status: result.delivery_job.status,
      });
      setOffers((current) => current.filter((item) => item.id !== offer.id));
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not accept this delivery.',
      );
    } finally {
      setBusy(false);
    }
  };

  const pickUp = async () => {
    if (!job) return;
    setError('');
    setBusy(true);
    try {
      const result = await apiRequest(
        `/delivery-jobs/${encodeURIComponent(job.id)}/pickup`,
        { method: 'POST' },
      );
      setJob((current) => ({ ...current, status: result.delivery_job.status }));
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not update the delivery status.',
      );
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!job) return;
    setError('');
    setBusy(true);
    try {
      await apiRequest(
        `/delivery-jobs/${encodeURIComponent(job.id)}/complete`,
        {
          method: 'POST',
          body: JSON.stringify({ code }),
        },
      );
      setJob(null);
      setCode('');
      setMessage('Delivery completed.');
      await loadRiderData();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not confirm this delivery.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="view on" id="v-rider">
      <div className="pg">
        <div className="wrap">
          <div className="rapp">
            <div className="rh">
              <div>
                <h2 style={{ fontSize: '30px' }}>Hi {userName || 'Rider'}</h2>
                <p className="mute">Campus rider, OAU</p>
              </div>
              <button
                className="sw"
                role="switch"
                aria-checked={online}
                onClick={() => setOnline((value) => !value)}
              >
                <span />
                <em style={{ fontStyle: 'normal' }}>
                  {online ? 'Online' : 'Offline'}
                </em>
              </button>
            </div>
            <div className="rst">
              <div className="card">
                <span className="mute">Total earned</span>
                <b>{NAIRA(earned)}</b>
              </div>
              <div className="card">
                <span className="mute">Completed deliveries</span>
                <b>{deliveries}</b>
              </div>
            </div>
            {(error ||
              (job &&
              job.status !== 'claimed' &&
              !navigator.geolocation
                ? 'Location sharing is not available in this browser.'
                : '')) && (
              <p className="er" role="alert">
                {error ||
                  'Location sharing is not available in this browser.'}
              </p>
            )}
            {job ? (
              <div className="card job">
                <div className="jh">
                  <b>Delivery {job.id.slice(0, 8)}</b>
                  <span className="tag">You earn {NAIRA(job.fee)}</span>
                </div>
                <ol className="tl" style={{ marginTop: '14px' }}>
                  <li className={job.status === 'claimed' ? 'cur' : 'done'}>
                    <span className="d">{job.status === 'claimed' ? '' : '✓'}</span>
                    <div>
                      <b>Pick up</b>
                      <small>{job.shop}</small>
                    </div>
                  </li>
                  <li className={job.status === 'claimed' ? '' : 'cur'}>
                    <span className="d" />
                    <div>
                      <b>Drop off</b>
                      <small>{job.to}</small>
                    </div>
                  </li>
                </ol>
                {job.status !== 'claimed' ? (
                  <>
                    <div className="chip">
                      <i />
                      Sharing live location with the student
                    </div>
                    <LiveMap label="Drop-off" />
                    <p className="note">
                      Location updates are shared with the backend while this
                      delivery is active; the map preview is illustrative.
                    </p>
                    <p
                      className="mute"
                      style={{ fontSize: '14px', marginTop: '12px' }}
                    >
                      Ask the student for their six-digit delivery code.
                    </p>
                    <input
                      className="cin"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="••••••"
                      value={code}
                      onChange={(event) =>
                        setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      aria-label="Six-digit delivery code"
                    />
                    <button className="btn w" onClick={confirm} disabled={busy}>
                      {busy ? 'Confirming…' : 'Confirm delivery'}
                    </button>
                  </>
                ) : (
                  <>
                    <p className="note" style={{ margin: '0 0 12px' }}>
                      Location sharing starts when you pick up the documents and
                      stops at drop-off.
                    </p>
                    <button className="btn w" onClick={pickUp} disabled={busy}>
                      {busy ? 'Updating…' : 'I’ve picked up the documents'}
                    </button>
                  </>
                )}
              </div>
            ) : (
              <>
                {message && <div className="ok">{message}</div>}
                <div className="card empty">
                  {loading
                    ? 'Loading deliveries…'
                    : 'No active delivery. Accept a request below.'}
                </div>
              </>
            )}
            <h3 style={{ margin: '26px 0 12px' }}>New requests</h3>
            <div className="stack">
              {!online ? (
                <div className="card empty">
                  You’re offline. Go online to get delivery requests.
                </div>
              ) : loading ? (
                <div className="card empty">Loading requests…</div>
              ) : offers.length ? (
                offers.map((offer) => (
                  <div className="card" key={offer.id}>
                    <div className="jh">
                      <b style={{ font: "800 24px 'Bricolage Grotesque'" }}>
                        {NAIRA(offer.fee)}
                      </b>
                    </div>
                    <p>
                      {offer.shop} to {offer.to}
                    </p>
                    <button
                      className="btn w"
                      style={{ marginTop: '12px' }}
                      onClick={() => accept(offer)}
                      disabled={Boolean(job) || busy}
                    >
                      {job
                        ? 'Finish current delivery first'
                        : busy
                          ? 'Accepting…'
                          : 'Accept delivery'}
                    </button>
                  </div>
                ))
              ) : (
                <div className="card empty">
                  No requests right now. We’ll alert you when one comes in.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default Rider;
