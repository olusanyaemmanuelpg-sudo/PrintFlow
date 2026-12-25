import { useEffect, useState } from 'react';
import { NAIRA } from './common.jsx';
import { Seg } from './components.jsx';
import { apiRequest, uploadPrivateDocument } from '../api.js';

const DESTINATIONS = [
  'Angola Hall',
  'Mozambique Hall',
  'Moremi Hall',
  'Awolowo Hall',
  'Fajuyi Hall',
  'Off campus, Ile-Ife',
];

function distanceKm(from, latitude, longitude) {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const lat1 = radians(from.latitude);
  const lat2 = radians(Number(latitude));
  const deltaLat = lat2 - lat1;
  const deltaLon = radians(Number(longitude) - from.longitude);
  const value =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

export function Order() {
  const [specs, setSpecs] = useState({
    print_type: 'colour',
    paper_size: 'A4',
    page_count: 24,
    copies: 2,
    binding: 'spiral',
    fulfillment_mode: 'delivery',
    destination: DESTINATIONS[0],
  });
  const [shops, setShops] = useState([]);
  const [shopsLoading, setShopsLoading] = useState(true);
  const [shopsError, setShopsError] = useState('');
  const [uploadId, setUploadId] = useState('');
  const [uploadName, setUploadName] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [quotes, setQuotes] = useState([]);
  const [quoting, setQuoting] = useState(false);
  const [selectedQuote, setSelectedQuote] = useState(null);
  const [quoteError, setQuoteError] = useState('');
  const [creatingOrder, setCreatingOrder] = useState(false);
  const [createdOrderId, setCreatedOrderId] = useState('');
  const [studentLocation, setStudentLocation] = useState(null);
  const [locationError, setLocationError] = useState('');
  const [locating, setLocating] = useState(false);

  const sortByNearby = () => {
    setLocationError('');
    if (!navigator.geolocation) {
      setLocationError('Location services are not available in this browser.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setStudentLocation({
          latitude: coords.latitude,
          longitude: coords.longitude,
        });
        setLocating(false);
      },
      (error) => {
        setLocationError(
          error.code === error.PERMISSION_DENIED
            ? 'Allow location access to sort nearby shops.'
            : 'Could not get your location. Check your device settings and try again.',
        );
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  };

  const updateSpecs = (update) => {
    setSpecs(update);
    setQuotes([]);
    setSelectedQuote(null);
    setQuoteError('');
  };

  useEffect(() => {
    let active = true;
    apiRequest('/shops', { auth: false })
      .then(({ shops: available }) => {
        if (active) {
          setShops(
            available.filter((shop) => shop.availability_status === 'online'),
          );
        }
      })
      .catch((requestError) => {
        if (active) {
          setShopsError(
            requestError instanceof Error
              ? requestError.message
              : 'Could not load print shops.',
          );
        }
      })
      .finally(() => {
        if (active) setShopsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const uploadDocument = async (file) => {
    setUploadError('');
    setUploadId('');
    setUploadName(file.name);
    setQuotes([]);
    setSelectedQuote(null);
    setUploading(true);
    try {
      const id = await uploadPrivateDocument(file, {
        tooLargeMessage: 'Document must be 25 MB or smaller.',
        uploadFailedMessage: 'The document could not be uploaded.',
        verificationFailedMessage: 'The document could not be verified.',
      });
      setUploadId(id);
    } catch (requestError) {
      setUploadError(
        requestError instanceof Error
          ? requestError.message
          : 'The document could not be uploaded.',
      );
    } finally {
      setUploading(false);
    }
  };

  const calculateQuotes = async () => {
    setQuoteError('');
    setQuotes([]);
    setSelectedQuote(null);
    setQuoting(true);
    try {
      const results = await Promise.all(
        shops.map(async (shop) => {
          try {
            const result = await apiRequest('/quotes', {
              method: 'POST',
              body: JSON.stringify({
                shop_id: shop.id,
                upload_id: uploadId,
                print_type: specs.print_type,
                paper_size: specs.paper_size,
                page_count: Number(specs.page_count),
                copies: Number(specs.copies),
                binding: specs.binding,
                fulfillment_mode: specs.fulfillment_mode,
                destination:
                  specs.fulfillment_mode === 'delivery'
                    ? specs.destination
                    : null,
              }),
            });
            return { shop, quote: result.quote };
          } catch (requestError) {
            return {
              shop,
              error:
                requestError instanceof Error
                  ? requestError.message
                  : 'Quote unavailable.',
            };
          }
        }),
      );
      const available = results.filter((result) => result.quote);
      setQuotes(available);
      if (!available.length) {
        setQuoteError(
          results[0]?.error ||
            'No online shops can quote this order right now.',
        );
      }
    } catch (requestError) {
      setQuoteError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not calculate shop quotes.',
      );
    } finally {
      setQuoting(false);
    }
  };

  const createOrder = async () => {
    if (!selectedQuote || !uploadId) return;
    setCreatingOrder(true);
    setQuoteError('');
    let createdId = '';
    try {
      const result = await apiRequest('/orders', {
        method: 'POST',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({
          quote_id: selectedQuote.id,
          upload_id: uploadId,
        }),
      });
      createdId = result.order.id;
      setCreatedOrderId(createdId);
      const payment = await apiRequest(
        `/orders/${encodeURIComponent(createdId)}/payments`,
        {
          method: 'POST',
          headers: { 'Idempotency-Key': crypto.randomUUID() },
        },
      );
      if (!payment.payment_url) {
        throw new Error('Checkout is not ready. Open your ticket to retry.');
      }
      window.location.assign(payment.payment_url);
    } catch (requestError) {
      setQuoteError(
        createdId
          ? `Order created, but checkout could not start. Open your ticket to retry. ${
              requestError instanceof Error ? requestError.message : ''
            }`
          : requestError instanceof Error
            ? requestError.message
            : 'The order could not be created.',
      );
    } finally {
      setCreatingOrder(false);
    }
  };

  return (
    <section className="view on" id="v-order">
      <div className="pg">
        <div className="wrap">
          <h2>New print order</h2>
          <p className="mute">
            PrintFlow calculates and stores the quote on the server. Payments
            use Novac hosted sandbox checkout.
          </p>
          <div className="ord">
            <div className="stack">
              <div className="card">
                <h3><span>1</span>Upload your document</h3>
                <label className="drop">
                  <input
                    type="file"
                    accept=".pdf,.docx,.jpg,.jpeg,.png"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) uploadDocument(file);
                    }}
                  />
                  <div className="pdf">FILE</div>
                  <div>
                    <b>{uploading ? 'Uploading and verifying…' : uploadName || 'Choose a document'}</b>
                    <div className="mute" style={{ fontSize: '14px' }}>
                      {uploadId
                        ? 'Document ready. This private upload expires after seven days.'
                        : 'PDF, DOCX, JPEG or PNG; up to 25 MB.'}
                    </div>
                  </div>
                </label>
                {uploadError && <p className="er" role="alert">{uploadError}</p>}
              </div>

              <div className="card">
                <h3><span>2</span>Choose your specifications</h3>
                <div className="fld">
                  <b>Print type</b>
                  <Seg
                    dataKey="print_type"
                    current={specs.print_type}
                    setSpecs={updateSpecs}
                    values={[
                      { value: 'black_white', label: 'Black & white' },
                      { value: 'colour', label: 'Colour' },
                    ]}
                  />
                </div>
                <div className="fld">
                  <b>Paper size</b>
                  <Seg
                    dataKey="paper_size"
                    current={specs.paper_size}
                    setSpecs={updateSpecs}
                    values={['A5', 'A4', 'A3'].map((value) => ({ value, label: value }))}
                  />
                </div>
                <div className="fld">
                  <label htmlFor="page-count"><b>Pages per copy</b></label>
                  <input
                    id="page-count"
                    type="number"
                    min="1"
                    max="1000"
                    value={specs.page_count}
                    onChange={(event) => updateSpecs((current) => ({
                      ...current,
                      page_count: event.target.value,
                    }))}
                  />
                  <p className="note">Enter the number of pages in your document.</p>
                </div>
                <div className="fld">
                  <label htmlFor="copies"><b>Copies</b></label>
                  <input
                    id="copies"
                    type="number"
                    min="1"
                    max="50"
                    value={specs.copies}
                    onChange={(event) => updateSpecs((current) => ({
                      ...current,
                      copies: event.target.value,
                    }))}
                  />
                </div>
                <div className="fld">
                  <b>Binding</b>
                  <Seg
                    dataKey="binding"
                    current={specs.binding}
                    setSpecs={updateSpecs}
                    values={[
                      { value: 'none', label: 'None' },
                      { value: 'spiral', label: 'Spiral' },
                      { value: 'hardcover', label: 'Hardcover' },
                    ]}
                  />
                </div>
                <div className="fld">
                  <b>Fulfilment</b>
                  <Seg
                    dataKey="fulfillment_mode"
                    current={specs.fulfillment_mode}
                    setSpecs={updateSpecs}
                    values={[
                      { value: 'pickup', label: 'Pick up at shop' },
                      { value: 'delivery', label: 'Deliver to my hostel' },
                    ]}
                  />
                </div>
                {specs.fulfillment_mode === 'delivery' && (
                  <label className="fld">
                    <b>Delivery destination</b>
                    <select
                      value={specs.destination}
                      onChange={(event) => updateSpecs((current) => ({
                        ...current,
                        destination: event.target.value,
                      }))}
                    >
                      {DESTINATIONS.map((destination) => (
                        <option key={destination} value={destination}>{destination}</option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              <div className="card">
                <h3><span>3</span>Choose a shop</h3>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={sortByNearby}
                  disabled={locating}
                >
                  {locating ? 'Finding your location…' : studentLocation ? 'Refresh nearby shops' : 'Find shops near me'}
                </button>
                <p className="note">
                  Your location is used only on this device to sort shops and is not saved.
                </p>
                {studentLocation && (
                  <p className="note" role="status">
                    Nearby shops are sorted first by straight-line distance.
                  </p>
                )}
                {locationError && <p className="er" role="alert">{locationError}</p>}
                {shopsLoading && <p className="mute">Loading approved shops…</p>}
                {shopsError && <p className="er" role="alert">{shopsError}</p>}
                {!shopsLoading && !shopsError && !shops.length && (
                  <p className="mute">No approved online shops are available.</p>
                )}
                <div className="shops">
                  {quotes
                    .slice()
                    .sort((a, b) => {
                      if (!studentLocation) return 0;
                      const distance = (shop) =>
                        shop.latitude == null || shop.longitude == null
                          ? Infinity
                          : distanceKm(
                              studentLocation,
                              shop.latitude,
                              shop.longitude,
                            );
                      return distance(a.shop) - distance(b.shop);
                    })
                    .map(({ shop, quote }) => (
                      <div className="shop-quote" key={quote.id}>
                        <button
                          type="button"
                          className={`shop${selectedQuote?.id === quote.id ? ' sel' : ''}`}
                          onClick={() => setSelectedQuote(quote)}
                        >
                          <span><b>{shop.name}</b></span>
                          <span className="pr">{NAIRA(Number(quote.total_kobo) / 100)}</span>
                          <small>
                            {shop.address || 'Address not listed'}
                            {studentLocation && shop.latitude != null && shop.longitude != null
                              ? ` · ${distanceKm(studentLocation, shop.latitude, shop.longitude).toFixed(1)} km away`
                              : ''}
                            {' · server quote expires '}{new Date(quote.expires_at).toLocaleTimeString()}
                          </small>
                        </button>
                        <a
                          className="btn ghost"
                          href={`#shop?id=${encodeURIComponent(shop.id)}`}
                        >
                          Shop details
                        </a>
                      </div>
                    ))}
                </div>
                <button
                  className="btn ghost"
                  type="button"
                  onClick={calculateQuotes}
                  disabled={!uploadId || shopsLoading || !shops.length || quoting || uploading}
                >
                  {quoting ? 'Calculating…' : 'Calculate server quotes'}
                </button>
                {quoteError && <p className="er" role="alert">{quoteError}</p>}
              </div>
            </div>

            <aside className="card sum" aria-label="Server order quote">
              <h3>Your order</h3>
              <dl>
                <div><dt>File</dt><dd>{uploadName || 'Not uploaded'}</dd></div>
                <div><dt>Specifications</dt><dd>{specs.page_count} pages · {specs.copies} copies · {specs.paper_size} · {specs.print_type.replace('_', ' ')}</dd></div>
                <div><dt>Shop</dt><dd>{selectedQuote?.shop_name || 'Select a shop quote'}</dd></div>
                {selectedQuote?.line_items && (
                  <>
                    <div><dt>Printing</dt><dd>{NAIRA(Number(selectedQuote.line_items.printing_kobo) / 100)}</dd></div>
                    <div><dt>Binding</dt><dd>{NAIRA(Number(selectedQuote.line_items.binding_kobo) / 100)}</dd></div>
                    <div><dt>Delivery</dt><dd>{NAIRA(Number(selectedQuote.line_items.delivery_fee_kobo) / 100)}</dd></div>
                  </>
                )}
              </dl>
              <div className="tot">
                <span>Server total</span>
                <b>{selectedQuote ? NAIRA(Number(selectedQuote.total_kobo) / 100) : '—'}</b>
              </div>
              <button
                className="btn w"
                onClick={createOrder}
                disabled={!selectedQuote || !uploadId || creatingOrder}
              >
                {creatingOrder ? 'Preparing checkout…' : 'Create order & pay'}
              </button>
              <p className="note">
                The backend verifies payment with Novac before the shop can
                fulfill your order. Test credentials only; no live charge.
              </p>
              {createdOrderId && (
                <a
                  className="btn ghost w"
                  href={`#ticket?orderId=${encodeURIComponent(createdOrderId)}`}
                >
                  Open ticket and retry payment
                </a>
              )}
            </aside>
          </div>
        </div>
      </div>
    </section>
  );
}

export default Order;
