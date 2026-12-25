import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

function setMeta(selector, attribute, value) {
  const element = document.head.querySelector(selector);
  if (element) element.setAttribute(attribute, value);
}

export function Shop({ shopId }) {
  const [shop, setShop] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    apiRequest(`/shops/${encodeURIComponent(shopId)}`, { auth: false })
      .then(({ shop: result }) => {
        if (active) setShop(result);
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Could not load this shop.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, [shopId]);

  useEffect(() => {
    if (!shop) return undefined;
    const title = shop.seo_title || `${shop.name} | PrintFlow OAU`;
    const description =
      shop.seo_description ||
      `${shop.name} print shop at ${shop.address || 'Obafemi Awolowo University'}. Order printing through PrintFlow OAU.`;
    const originalTitle = document.title;
    const originalDescription =
      document.head.querySelector('meta[name="description"]')?.content || '';
    const originalOgTitle =
      document.head.querySelector('meta[property="og:title"]')?.content || '';
    const originalOgDescription =
      document.head.querySelector('meta[property="og:description"]')?.content || '';
    document.title = title;
    setMeta('meta[name="description"]', 'content', description);
    setMeta('meta[property="og:title"]', 'content', title);
    setMeta('meta[property="og:description"]', 'content', description);
    return () => {
      document.title = originalTitle;
      setMeta('meta[name="description"]', 'content', originalDescription);
      setMeta('meta[property="og:title"]', 'content', originalOgTitle);
      setMeta('meta[property="og:description"]', 'content', originalOgDescription);
    };
  }, [shop]);

  return (
    <section className="view on">
      <div className="pg">
        <div className="wrap">
          {error ? (
            <div className="card"><p className="er" role="alert">{error}</p></div>
          ) : !shop ? (
            <div className="card empty">Loading shop profile…</div>
          ) : (
            <article className="card">
              <h1>{shop.name}</h1>
              <p className="mute">{shop.address || 'Obafemi Awolowo University'}</p>
              <p>
                {shop.seo_description ||
                  `Order printing from ${shop.name} through PrintFlow OAU.`}
              </p>
              <p className="note">
                {shop.availability_status === 'online'
                  ? 'Currently accepting orders'
                  : 'Currently offline'}
              </p>
              <a className="btn" href="#order">Start an order</a>
            </article>
          )}
        </div>
      </div>
    </section>
  );
}

export default Shop;
