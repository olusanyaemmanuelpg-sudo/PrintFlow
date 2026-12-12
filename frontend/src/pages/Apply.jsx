import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

const POLICY_VERSION = '1.0';

const documentRequirements = {
  rider: [
    { type: 'student_id', label: 'OAU student ID', accept: '.pdf,image/jpeg,image/png' },
    { type: 'selfie', label: 'Selfie', accept: 'image/jpeg,image/png' },
  ],
  shop: [
    { type: 'shop_front', label: 'Photo of the shop front', accept: 'image/jpeg,image/png' },
  ],
};

async function uploadEvidence(file) {
  if (file.size > 25 * 1024 * 1024) {
    throw new Error('Evidence files must be 25 MB or smaller.');
  }
  const result = await apiRequest('/uploads', {
    method: 'POST',
    body: JSON.stringify({
      filename: file.name,
      content_type: file.type,
      byte_size: file.size,
    }),
  });
  const uploaded = await fetch(result.upload_url, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file,
  });
  if (!uploaded.ok) throw new Error('The evidence file could not be uploaded.');
  const completed = await apiRequest(
    `/uploads/${encodeURIComponent(result.upload.id)}/complete`,
    { method: 'POST' },
  );
  if (completed.upload?.scan_status !== 'clean') {
    throw new Error('The file did not pass the malware scan.');
  }
  return result.upload.id;
}

export function Apply({ kind, roleStatus }) {
  const rider = kind === 'rider';
  const applicationType = rider ? 'rider' : 'shop';
  const [application, setApplication] = useState(null);
  const [documents, setDocuments] = useState({});
  const [uploading, setUploading] = useState({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [acceptedPolicy, setAcceptedPolicy] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest('/applications/me')
      .then(({ applications }) => {
        const current = applications.find(
          (item) => item.application_type === applicationType,
        );
        if (active && current) setApplication(current);
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Could not load your application status.',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applicationType]);

  const handleUpload = async (documentType, file) => {
    setError('');
    setDocuments((current) => ({ ...current, [documentType]: null }));
    setUploading((current) => ({ ...current, [documentType]: true }));
    try {
      const uploadId = await uploadEvidence(file);
      setDocuments((current) => ({ ...current, [documentType]: uploadId }));
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'The evidence file could not be scanned.',
      );
    } finally {
      setUploading((current) => ({ ...current, [documentType]: false }));
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    const form = new FormData(event.currentTarget);
    const requirements = documentRequirements[applicationType];
    if (!acceptedPolicy) {
      setError('Read and accept the application policy before submitting.');
      return;
    }
    if (requirements.some(({ type }) => !documents[type])) {
      setError('Upload and scan each required evidence file before submitting.');
      return;
    }

    const data = rider
      ? {
          area: form.get('area'),
          delivery_method: form.get('delivery_method'),
        }
      : {
          shop_name: form.get('shop_name'),
          address: form.get('address'),
          phone: form.get('phone'),
          business_number: form.get('business_number'),
          delivery_method: form.get('delivery_method'),
        };
    const payload = {
      accepted_policy: true,
      policy_version: POLICY_VERSION,
      data,
      documents: requirements.map(({ type }) => ({
        document_type: type,
        upload_id: documents[type],
      })),
    };

    setSubmitting(true);
    try {
      const result = await apiRequest(`/applications/${applicationType}s`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setApplication(result.application);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Your application could not be submitted.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const status = application?.status || roleStatus;
  if (loading) {
    return <section className="view on"><div className="pg"><div className="wrap"><p>Loading application…</p></div></div></section>;
  }
  if (status === 'pending') {
    return (
      <section className="view on" id="v-apply">
        <div className="pg">
          <div className="wrap">
            <div className="rapp">
              <h2>{rider ? 'Rider application' : 'Shop application'}</h2>
              <div className="ok">
                <b>Application received.</b>
                <br />
                Your application is awaiting staff review. You cannot use the
                {rider ? ' rider' : ' shop'} tools until it is approved.
              </div>
              {application?.decision_reason && (
                <p className="mute">Review note: {application.decision_reason}</p>
              )}
              <a className="btn w" href="#account">Back to account</a>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="view on" id="v-apply">
      <div className="pg">
        <div className="wrap">
          <div className="rapp">
            <h2>{rider ? 'Apply to be a rider' : 'Apply to list your print shop'}</h2>
            <p className="mute" style={{ margin: '6px 0 20px' }}>
              Required evidence is uploaded privately and scanned before it can
              be attached to your application.
            </p>
            {application?.status === 'rejected' && (
              <p className="note">
                Previous application: rejected
                {application.decision_reason ? ` — ${application.decision_reason}` : ''}.
                You may submit a new application with corrected details.
              </p>
            )}
            {error && <p className="er" role="alert">{error}</p>}
            <form className="fm" onSubmit={submit}>
              {rider ? (
                <>
                  <label>
                    Hostel or area you serve
                    <input name="area" type="text" maxLength={120} required />
                  </label>
                  <label>
                    Delivery method
                    <select name="delivery_method" defaultValue="on_foot">
                      <option value="on_foot">On foot</option>
                      <option value="bicycle">Bicycle</option>
                      <option value="motorbike">Motorbike</option>
                    </select>
                  </label>
                </>
              ) : (
                <>
                  <label>
                    Shop name
                    <input name="shop_name" type="text" maxLength={120} required />
                  </label>
                  <label>
                    Shop address
                    <input name="address" type="text" maxLength={255} required />
                  </label>
                  <label>
                    Shop phone
                    <input
                      name="phone"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]{11}"
                      maxLength={11}
                      placeholder="080…"
                      onInput={(event) => {
                        event.currentTarget.value = event.currentTarget.value.replace(/\D/g, '').slice(0, 11);
                      }}
                      required
                    />
                  </label>
                  <label>
                    Business number (optional)
                    <input name="business_number" type="text" maxLength={120} />
                  </label>
                  <label>
                    Delivery method
                    <select name="delivery_method" defaultValue="pickup_only">
                      <option value="pickup_only">Pickup only</option>
                      <option value="own_runner">I have my own runner</option>
                    </select>
                  </label>
                </>
              )}
              {documentRequirements[applicationType].map(({ type, label, accept }) => (
                <label key={type}>
                  {label}
                  <input
                    type="file"
                    accept={accept}
                    required
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      if (file) handleUpload(type, file);
                    }}
                  />
                  <span className="note">
                    {uploading[type]
                      ? 'Uploading and scanning…'
                      : documents[type]
                        ? 'Scanned and ready.'
                        : 'Upload a JPEG, PNG, or PDF no larger than 25 MB.'}
                  </span>
                </label>
              ))}
              <p className="note">
                We do not collect bank or payout details in this application.
                Payment setup is not part of this flow.
              </p>
              <label className="chk">
                <input
                  type="checkbox"
                  checked={acceptedPolicy}
                  onChange={(event) => setAcceptedPolicy(event.target.checked)}
                  required
                />
                <span>
                  I have read and accept the{' '}
                  <a href="/application-policy.html" target="_blank" rel="noreferrer">
                    PrintFlow application policy
                  </a>{' '}
                  (version {POLICY_VERSION}).
                </span>
              </label>
              <button
                className="btn w"
                disabled={
                  submitting ||
                  Object.values(uploading).some(Boolean) ||
                  !documentRequirements[applicationType].every(({ type }) => documents[type])
                }
              >
                {submitting ? 'Submitting…' : 'Submit application'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}

export default Apply;
