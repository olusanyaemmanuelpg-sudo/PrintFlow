import { useEffect, useState } from 'react';
import {
  FEES,
  NAIRA,
  printPrice,
  bindingPrice,
  deliveryFee,
  specText,
} from './common.jsx';
import { Seg, ShopList } from './components.jsx';
import { apiRequest } from '../api.js';

export function Order() {
  const [specs, setSpecs] = useState({
      color: 1,
      size: 'A4',
      copies: 2,
      bind: 'sp',
      shop: '',
      mode: 'del',
      host: 'Angola Hall',
      file: 'Choose a document',
    }),
    [sheet, setSheet] = useState(false),
    [shops, setShops] = useState([]),
    [shopsLoading, setShopsLoading] = useState(true),
    [shopsError, setShopsError] = useState(''),
    [uploading, setUploading] = useState(false),
    [uploadId, setUploadId] = useState(null),
    [uploadError, setUploadError] = useState('');
  const shop = shops.find((item) => item.id === specs.shop),
    printing = shop ? printPrice(shop, specs) : 0,
    binding = shop ? bindingPrice(shop, specs) : 0,
    delivery = deliveryFee(specs),
    amount = printing + binding + delivery;

  useEffect(() => {
    let active = true;
    const loadShops = async () => {
      try {
        const result = await apiRequest('/shops', { auth: false });
        const available = await Promise.all(
          result.shops.map(async (item) => {
            const priceResult = await apiRequest(
              `/shops/${encodeURIComponent(item.id)}/prices`,
              { auth: false },
            );
            const prices = priceResult.prices;
            if (!prices || item.availability_status !== 'online') return null;
            return {
              id: item.id,
              n: item.name,
              l: item.address || 'Address not listed',
              bw: Number(prices.black_white_per_page_kobo) / 100,
              co: Number(prices.colour_per_page_kobo) / 100,
              sp: Number(prices.spiral_per_copy_kobo) / 100,
              hd: Number(prices.hardcover_per_copy_kobo) / 100,
              r: item.rating_count
                ? (Number(item.rating_sum) / Number(item.rating_count)).toFixed(1)
                : '',
            };
          }),
        );
        if (active) {
          const listedShops = available.filter(Boolean);
          setShops(listedShops);
          setSpecs((current) => ({
            ...current,
            shop: listedShops.some((item) => item.id === current.shop)
              ? current.shop
              : listedShops[0]?.id || '',
          }));
        }
      } catch (requestError) {
        if (active) {
          setShopsError(
            requestError instanceof Error
              ? requestError.message
              : 'Could not load print shops.',
          );
        }
      } finally {
        if (active) setShopsLoading(false);
      }
    };
    loadShops();
    return () => {
      active = false;
    };
  }, []);

  const uploadDocument = async (file) => {
    setUploadError('');
    setUploadId(null);
    setSpecs((current) => ({ ...current, file: file.name }));
    setUploading(true);
    try {
      if (file.size > 25 * 1024 * 1024) {
        throw new Error('Document must be 25 MB or smaller.');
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
      if (!uploaded.ok) throw new Error('The document could not be uploaded.');
      await apiRequest(`/uploads/${encodeURIComponent(result.upload.id)}/complete`, {
        method: 'POST',
      });
      setUploadId(result.upload.id);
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

  const openCheckout = () => {
    setSheet(true);
  };

  return (
    <section className="view on" id="v-order">
      <div className="pg">
        <div className="wrap">
          <h2>New print order</h2>
          <p className="mute">Prices update as you change your specs.</p>
          <div className="ord">
            <div className="stack">
              <div className="card">
                <h3>
                  <span>1</span>Upload your document
                </h3>
                <label className="drop">
                  <input
                    type="file"
                    accept=".pdf,.docx,.jpg,.jpeg,.png"
                    onChange={(e) => {
                      if (e.target.files[0]) uploadDocument(e.target.files[0]);
                    }}
                  />
                  <div className="pdf">PDF</div>
                  <div>
                    <b>{uploading ? 'Uploading…' : specs.file}</b>
                    <div className="mute" style={{ fontSize: '14px' }}>
                    {uploadId
                      ? 'Document uploaded and awaiting malware scan.'
                      : 'Tap to choose a document (PDF, DOCX, JPEG or PNG; up to 25 MB).'}
                    </div>
                  </div>
                </label>
                {uploadError && <p className="er" role="alert">{uploadError}</p>}
                <p className="note">
                Your file stays private to your account until the backend
                completes its scan and applies its retention policy.
                </p>
              </div>
              <div className="card">
                <h3>
                  <span>2</span>Choose your specs
                </h3>
                <div className="fld">
                  <b>Print type</b>
                  <Seg
                    dataKey="color"
                    current={specs.color}
                    setSpecs={setSpecs}
                    values={[
                      { value: 0, label: 'Black & white' },
                      { value: 1, label: 'Colour' },
                    ]}
                  />
                </div>
                <div className="fld">
                  <b>Paper size</b>
                  <Seg
                    dataKey="size"
                    current={specs.size}
                    setSpecs={setSpecs}
                    values={[
                      { value: 'A5', label: 'A5' },
                      { value: 'A4', label: 'A4' },
                      { value: 'A3', label: 'A3' },
                    ]}
                  />
                </div>
                <div className="fld">
                  <b>Copies</b>
                  <div className="step">
                    <button
                      onClick={() =>
                        setSpecs((s) => ({
                          ...s,
                          copies: Math.max(1, s.copies - 1),
                        }))
                      }
                    >
                      −
                    </button>
                    <b>{specs.copies}</b>
                    <button
                      onClick={() =>
                        setSpecs((s) => ({
                          ...s,
                          copies: Math.min(50, s.copies + 1),
                        }))
                      }
                    >
                      +
                    </button>
                  </div>
                </div>
                <div className="fld">
                  <b>Binding</b>
                  <Seg
                    dataKey="bind"
                    current={specs.bind}
                    setSpecs={setSpecs}
                    values={[
                      { value: 'no', label: 'None' },
                      { value: 'sp', label: 'Spiral' },
                      { value: 'hd', label: 'Hardcover' },
                    ]}
                  />
                </div>
                <div className="fld">
                  <b>Get it</b>
                  <Seg
                    dataKey="mode"
                    current={specs.mode}
                    setSpecs={setSpecs}
                    values={[
                      { value: 'pick', label: 'Pick up at shop' },
                      { value: 'del', label: 'Deliver to my hostel' },
                    ]}
                  />
                </div>
                {specs.mode === 'del' && (
                  <div className="fld">
                    <b>Deliver to</b>
                    <div>
                      <select
                        value={specs.host}
                        onChange={(e) =>
                          setSpecs((s) => ({ ...s, host: e.target.value }))
                        }
                      >
                        {Object.keys(FEES).map((h) => (
                          <option key={h}>{h}</option>
                        ))}
                      </select>
                      <p className="note">
                        Fee of {NAIRA(delivery)} is included in the estimate.
                        Share your delivery code only when the documents reach
                        you.
                      </p>
                    </div>
                  </div>
                )}
              </div>
              <div className="card">
                <h3>
                  <span>3</span>Compare and pick a shop
                </h3>
                <ShopList
                  specs={specs}
                  selected={specs.shop}
                  actionable
                  shops={shops}
                  onSelect={(id) => setSpecs((s) => ({ ...s, shop: id }))}
                />
                {shopsLoading && <p className="mute">Loading approved print shops…</p>}
                {!shopsLoading && shopsError && (
                  <p className="er" role="alert">{shopsError}</p>
                )}
                {!shopsLoading && !shopsError && !shops.length && (
                  <p className="mute">No online print shops with current prices are available.</p>
                )}
              </div>
            </div>
            <div className="pbar">
              <div>
                <small className="mute">Total</small>
                <b>{NAIRA(amount)}</b>
              </div>
              <button className="btn" onClick={openCheckout}>
                Pay with Novac
              </button>
            </div>
            <aside className="card sum" aria-label="Order summary">
              <h3>Your order</h3>
              <dl>
                <div>
                  <dt>File</dt>
                  <dd>{specs.file}</dd>
                </div>
                <div>
                  <dt>Specs</dt>
                  <dd>{specText(specs)}</dd>
                </div>
                <div>
                  <dt>Shop</dt>
                  <dd>{shop?.n || 'No shop selected'}</dd>
                </div>
                <div>
                  <dt>Printing</dt>
                  <dd>{NAIRA(printing)}</dd>
                </div>
                <div>
                  <dt>Binding</dt>
                  <dd>{binding ? NAIRA(binding) : 'None'}</dd>
                </div>
                <div>
                  <dt>Delivery</dt>
                  <dd>
                    {specs.mode === 'del'
                      ? `${NAIRA(delivery)} to ${specs.host}`
                      : 'Pick up'}
                  </dd>
                </div>
              </dl>
              <div className="tot">
                <span>Total</span>
                <b>{NAIRA(amount)}</b>
              </div>
              <button className="btn w" onClick={openCheckout}>
                Pay with Novac
              </button>
              <p className="note">
                A QR ticket becomes available after an order is placed and
                payment is confirmed. Online checkout is not yet available.
              </p>
            </aside>
          </div>
        </div>
      </div>
      {sheet && (
        <div
          className="sheet on"
          role="dialog"
          aria-modal="true"
          aria-label="Novac checkout"
        >
          <div className="card">
            <span className="nv-logo">Novac</span>
            <p className="mute" style={{ margin: '14px 0 4px' }}>
              Checkout unavailable
            </p>
            <div style={{ font: "800 38px 'Bricolage Grotesque'" }}>
              {NAIRA(amount)}
            </div>
            <p className="note" style={{ margin: '6px 0 20px' }}>
              {uploadId
                ? 'Your document upload is awaiting its malware scan. PrintFlow does not currently have an order or payment endpoint.'
                : 'PrintFlow does not currently have an order or payment endpoint, so no payment has been started.'}
            </p>
            <button
              className="btn ghost w"
              onClick={() => setSheet(false)}
              style={{ marginTop: '16px' }}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export default Order;
