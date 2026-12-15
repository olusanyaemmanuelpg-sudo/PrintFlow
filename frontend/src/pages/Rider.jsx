import QrScanner from 'qr-scanner';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../api.js';
import { formatKobo, formatShortDate } from '../banks.js';
import { NAIRA } from './common.jsx';
import { WithdrawalSection } from './Withdrawals.jsx';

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

const asOffer = (offer) => {
  const feeKobo = Number(offer.rider_payout_kobo);
  return {
    id: offer.id,
    orderNumber: offer.order_number || '',
    shop: offer.pickup_address || 'Pickup location',
    to: destinationLabel(offer.destination),
    fee: Number.isFinite(feeKobo) ? feeKobo / 100 : 0,
  };
};

function DeliveryTicketScanner({ onScan }) {
  const videoRef = useRef(null);
  const scannerRef = useRef(null);
  const scannedRef = useRef(false);
  const [scanAttempted, setScanAttempted] = useState(false);
  const [cameraError, setCameraError] = useState('');

  useEffect(() => {
    if (!videoRef.current) return undefined;
    let active = true;
    const scanner = new QrScanner(
      videoRef.current,
      (result) => {
        if (scannedRef.current) return;
        scannedRef.current = true;
        setScanAttempted(true);
        scanner.stop();
        onScan(result.data);
      },
      {
        returnDetailedScanResult: true,
        highlightScanRegion: true,
        highlightCodeOutline: true,
      },
    );
    scannerRef.current = scanner;
    scanner.start().catch(() => {
      if (active) {
        setCameraError('Camera access is unavailable. Allow camera access and retry.');
      }
    });
    return () => {
      active = false;
      scanner.stop();
      scanner.destroy();
      scannerRef.current = null;
    };
  }, [onScan]);

  const retry = () => {
    setCameraError('');
    scannedRef.current = false;
    setScanAttempted(false);
    scannerRef.current?.start().catch(() => {
      setCameraError('Camera access is unavailable. Allow camera access and retry.');
    });
  };

  return (
    <div className="card">
      <p><b>Scan the student’s delivery ticket</b></p>
      <video
        ref={videoRef}
        muted
        playsInline
        style={{ width: '100%', maxWidth: '360px', borderRadius: '12px' }}
      />
      {cameraError && <p className="er" role="alert">{cameraError}</p>}
      {scanAttempted && (
        <button type="button" className="btn ghost" onClick={retry}>
          Scan again
        </button>
      )}
      <p className="note">The signed QR is short-lived and only validates this assigned, paid delivery.</p>
    </div>
  );
}

export function Rider({ userName }) {
  const [online, setOnline] = useState(false);
  const [job, setJob] = useState(null);
  const [offers, setOffers] = useState([]);
  const [availableKobo, setAvailableKobo] = useState(0);
  const [earnedKobo, setEarnedKobo] = useState(0);
  const [paidKobo, setPaidKobo] = useState(0);
  const [deliveries, setDeliveries] = useState(0);
  const [completedDeliveries, setCompletedDeliveries] = useState([]);
  const [withdrawals, setWithdrawals] = useState([]);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [consentOffer, setConsentOffer] = useState(null);
  const [locationStatus, setLocationStatus] = useState('idle');
  const activeJobId = job?.id;
  const jobStatus = job?.status;

  const loadRiderData = useCallback(async () => {
    const [
      offerResult,
      earningsResult,
      availabilityResult,
      activeJobResult,
      deliveriesResult,
      withdrawalsResult,
    ] = await Promise.all([
      apiRequest('/rider/offers'),
      apiRequest('/riders/me/earnings'),
      apiRequest('/riders/me/availability'),
      apiRequest('/riders/me/active-job'),
      apiRequest('/riders/me/deliveries'),
      apiRequest('/riders/me/withdrawals'),
    ]);
    const earnings = earningsResult?.earnings || {};
    setOffers((offerResult.offers || []).map(asOffer));
    setAvailableKobo(Number(earnings.balance_kobo) || 0);
    setEarnedKobo(Number(earnings.earned_kobo) || 0);
    setPaidKobo(Number(earnings.paid_kobo) || 0);
    setDeliveries(Number(earnings.completed_jobs) || 0);
    setCompletedDeliveries(deliveriesResult.deliveries || []);
    setWithdrawals(withdrawalsResult.withdrawals || []);
    setOnline(availabilityResult.availability === 'online');
    const activeJob = activeJobResult.delivery_job;
    setLocationStatus(
      activeJob?.sharing && activeJob.status !== 'claimed'
        ? 'waiting'
        : 'idle',
    );
    setJob(
      activeJob
        ? {
            ...asOffer(activeJob),
            status: activeJob.status,
            sharing: activeJob.sharing,
            ticketValidated: Boolean(activeJob.ticket_validated_at),
          }
        : null,
    );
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
    if (!activeJobId || jobStatus === 'claimed' || !job?.sharing) return undefined;
    if (!navigator.geolocation) return undefined;

    let sendingLocation = false;
    const watchId = navigator.geolocation.watchPosition(
      async ({ coords }) => {
        if (sendingLocation) return;
        sendingLocation = true;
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
          setLocationStatus('sharing');
        } catch (requestError) {
          if (requestError?.code === 'LOCATION_RATE_LIMITED') return;
          setLocationStatus('error');
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Could not share your delivery location.',
          );
        } finally {
          sendingLocation = false;
        }
      },
      () => {
        setLocationStatus('error');
        setError('Allow location access to share your delivery progress.');
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [activeJobId, job?.sharing, jobStatus]);

  const accept = (offer) => {
    setError('');
    setMessage('');
    setConsentOffer(offer);
  };

  const confirmAccept = async () => {
    if (!consentOffer) return;
    const offer = consentOffer;
    setBusy(true);
    try {
      const result = await apiRequest(
        `/delivery-jobs/${encodeURIComponent(offer.id)}/claim`,
        {
          method: 'POST',
          headers: { 'Idempotency-Key': crypto.randomUUID() },
          body: JSON.stringify({ share_location: true }),
        },
      );
      setJob({
        ...offer,
        id: result.delivery_job.id,
        status: result.delivery_job.status,
        sharing: true,
        ticketValidated: false,
      });
      setOffers((current) => current.filter((item) => item.id !== offer.id));
      setConsentOffer(null);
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
      setLocationStatus('waiting');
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

  const setAvailability = async () => {
    setError('');
    setBusy(true);
    try {
      const result = await apiRequest('/riders/me/availability', {
        method: 'PATCH',
        body: JSON.stringify({ online: !online }),
      });
      setOnline(result.availability === 'online');
      await loadRiderData();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not update your availability.',
      );
    } finally {
      setBusy(false);
    }
  };

  const setLocationConsent = async () => {
    if (!job) return;
    setError('');
    setBusy(true);
    try {
      const result = await apiRequest(
        `/delivery-jobs/${encodeURIComponent(job.id)}/location-consent`,
        {
          method: 'PATCH',
          body: JSON.stringify({ share_location: !job.sharing }),
        },
      );
      setJob((current) => ({ ...current, sharing: result.sharing }));
      setLocationStatus(result.sharing ? 'waiting' : 'idle');
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not update location consent.',
      );
    } finally {
      setBusy(false);
    }
  };

  const scanDeliveryTicket = useCallback(async (token) => {
    if (!activeJobId) return;
    setError('');
    setBusy(true);
    try {
      await apiRequest(
        `/delivery-jobs/${encodeURIComponent(activeJobId)}/validate-ticket`,
        {
          method: 'POST',
          body: JSON.stringify({ ticket_token: token }),
        },
      );
      setJob((current) => ({ ...current, ticketValidated: true }));
      setMessage('Delivery ticket validated. Confirm the student’s six-digit code as well.');
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not validate this delivery ticket.',
      );
    } finally {
      setBusy(false);
    }
  }, [activeJobId]);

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
                onClick={setAvailability}
                disabled={busy || Boolean(job && online)}
              >
                <span />
                <em style={{ fontStyle: 'normal' }}>
                  {online ? 'Online' : 'Offline'}
                </em>
              </button>
            </div>
            <div className="rst">
              <div className="card">
                <span className="mute">Available balance</span>
                <b>{formatKobo(availableKobo)}</b>
              </div>
              <div className="card">
                <span className="mute">Total earned</span>
                <b>{formatKobo(earnedKobo)}</b>
              </div>
              <div className="card">
                <span className="mute">Withdrawn</span>
                <b>{formatKobo(paidKobo)}</b>
              </div>
              <div className="card">
                <span className="mute">Completed deliveries</span>
                <b>{deliveries}</b>
              </div>
            </div>
            {(error || (job?.sharing && !navigator.geolocation)) && (
              <p className="er" role="alert">
                {error ||
                  'Location sharing is not available in this browser.'}
              </p>
            )}
            {job ? (
              <div className="card job">
                <div className="jh">
                  <b>{job.orderNumber || `Delivery ${job.id.slice(0, 8)}`}</b>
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
                {message && <p className="ok" role="status">{message}</p>}
                {job.status !== 'claimed' ? (
                  <>
                    <div className="chip">
                      <i />
                      {job.sharing
                        ? 'Sharing live location with the student'
                        : 'Live location sharing is paused'}
                    </div>
                    {job.sharing && (
                      <p className="note">
                        {locationStatus === 'sharing'
                          ? 'A fresh GPS point has been sent to the student.'
                          : locationStatus === 'error'
                            ? 'Could not send a GPS point. Check location permission and keep this page open.'
                            : 'Consent is enabled. Waiting for the device to provide a GPS point; keep this page open.'}
                      </p>
                    )}
                    <p className="note">
                      Only fresh location points are visible to the student.
                      You can pause sharing at any time.
                    </p>
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={setLocationConsent}
                      disabled={busy}
                    >
                      {job.sharing ? 'Pause location sharing' : 'Resume location sharing'}
                    </button>
                    {!job.ticketValidated ? (
                      <DeliveryTicketScanner onScan={scanDeliveryTicket} />
                    ) : (
                      <p className="ok" role="status">Delivery ticket validated.</p>
                    )}
                    <p
                      className="mute"
                      style={{ fontSize: '14px', marginTop: '12px' }}
                    >
                      After scanning the ticket, ask the student for their six-digit delivery code.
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
                    <button
                      className="btn w"
                      onClick={confirm}
                      disabled={busy || !job.ticketValidated || code.length !== 6}
                    >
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

            <WithdrawalSection
              title="Withdraw delivery earnings"
              subtitle="Send your available balance to a Nigerian bank account."
              availableKobo={availableKobo}
              withdrawnKobo={paidKobo}
              withdrawals={withdrawals}
              endpoint="/riders/me/withdrawals"
              onSuccess={loadRiderData}
            />

            <div className="card hist-card">
              <h3>Completed deliveries</h3>
              {completedDeliveries.length === 0 ? (
                <p className="mute" style={{ marginTop: 8 }}>
                  Completed deliveries will appear here with their payout amounts.
                </p>
              ) : (
                <div className="hist-list">
                  {completedDeliveries.map((item) => (
                    <div className="hist-row" key={item.id}>
                      <div className="min-w-0">
                        <div className="hist-top">
                          <b>{item.order_number || `Delivery ${item.id.slice(0, 8)}`}</b>
                          <span className="pill">Delivered</span>
                        </div>
                        <div className="mute">
                          {item.pickup_address || 'Print shop'} → {destinationLabel(item.destination)}
                          {item.completed_at ? ` · ${formatShortDate(item.completed_at)}` : ''}
                        </div>
                      </div>
                      <b className="hist-amt">{formatKobo(item.rider_payout_kobo)}</b>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      {consentOffer && (
        <div
          className="sheet on"
          role="dialog"
          aria-modal="true"
          aria-label="Delivery location consent"
        >
          <div className="card fm">
            <h3>Location sharing consent</h3>
            <p className="note">
              Accepting shares your live location with the student during this delivery. The backend keeps only the latest point, makes it available only to the order owner, and deletes it when you stop sharing or the delivery completes.
            </p>
            <div className="row">
              <button
                type="button"
                className="btn ghost"
                onClick={() => setConsentOffer(null)}
                disabled={busy}
              >
                Not now
              </button>
              <button
                type="button"
                className="btn"
                onClick={confirmAccept}
                disabled={busy}
              >
                {busy ? 'Accepting…' : 'I consent and accept'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export default Rider;
