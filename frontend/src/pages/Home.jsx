import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import { NAIRA } from './common.jsx';

const priceLabel = (kobo) =>
  Number.isSafeInteger(Number(kobo)) ? `${NAIRA(Number(kobo) / 100)}` : 'Not set';

export function Home() {
  const [shops, setShops] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const loadShops = async () => {
      try {
        const { shops: approvedShops } = await apiRequest('/shops', { auth: false });
        const shopsWithPrices = await Promise.all(
          approvedShops.map(async (shop) => {
            const { prices } = await apiRequest(
              `/shops/${encodeURIComponent(shop.id)}/prices`,
              { auth: false },
            );
            return { ...shop, prices };
          }),
        );
        if (active) setShops(shopsWithPrices);
      } catch (requestError) {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Could not load approved print shops.',
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    loadShops();
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="view on" id="v-home">
      <div className="wrap">
        <div className="hero">
          <div>
            <h1>Find a campus print shop. Order with confidence.</h1>
            <p className="lead">
              Compare current shop prices, upload a document for scanning, and
              place an order. Payment is not available yet, so shops must not
              start printing until payment is confirmed.
            </p>
            <div className="row">
              <a className="btn" href="#order">Start an order</a>
              <a className="btn ghost" href="#apply-shop">I run a print shop</a>
            </div>
          </div>
          <div className="card">
            <h2>Approved print shops</h2>
            {loading && <p className="note" role="status">Loading current shops and prices…</p>}
            {error && <p className="er" role="alert">{error}</p>}
            {!loading && !error && shops.length === 0 && (
              <p className="note">No approved print shops are listed right now.</p>
            )}
            {!error && shops.map((shop) => (
              <article className="shop" key={shop.id}>
                <div>
                  <b>{shop.name}</b>
                  <small>{shop.address || 'Address not provided'}</small>
                  <small>
                    {shop.availability_status === 'online'
                      ? 'Currently accepting orders'
                      : 'Currently unavailable'}
                  </small>
                </div>
                <div className="note">
                  <div>B&amp;W / page: {priceLabel(shop.prices?.black_white_per_page_kobo)}</div>
                  <div>Colour / page: {priceLabel(shop.prices?.colour_per_page_kobo)}</div>
                  <div>Spiral / copy: {priceLabel(shop.prices?.spiral_per_copy_kobo)}</div>
                  <div>Hardcover / copy: {priceLabel(shop.prices?.hardcover_per_copy_kobo)}</div>
                </div>
              </article>
            ))}
          </div>
        </div>

        <div className="sec" style={{ paddingTop: '24px' }}>
          <h2>How PrintFlow works today</h2>
          <div className="two">
            <div className="card">
              <h3>1. Upload and compare</h3>
              <p>Documents are checked and scanned before they can be used for an order.</p>
            </div>
            <div className="card">
              <h3>2. Review the quote</h3>
              <p>The server calculates the order total from the selected shop’s saved prices.</p>
            </div>
            <div className="card">
              <h3>3. Payment is not enabled</h3>
              <p>Orders remain unpaid. Do not expect printing or fulfillment until payment is integrated and confirmed.</p>
            </div>
            <div className="card">
              <h3>4. Delivery dispatch is not connected</h3>
              <p>Automatic rider job creation is not available yet. Do not rely on a campus rider delivery.</p>
            </div>
          </div>
        </div>

        <div className="sec" style={{ paddingTop: '8px' }}>
          <div className="band">
            <div>
              <h2>Run a print shop?</h2>
              <p style={{ margin: '14px 0 24px', opacity: 0.85 }}>
                Apply to join PrintFlow. Approved shops can maintain their
                prices and manage eligible orders from the shop dashboard.
              </p>
              <a className="btn" href="#apply-shop">Apply to list your shop</a>
            </div>
          </div>
        </div>
      </div>
      <footer>
        <div className="wrap">
          PrintFlow OAU. Payments are not yet available.{' '}
          <a href="#staff">Staff login</a>
        </div>
      </footer>
    </section>
  );
}

export default Home;
