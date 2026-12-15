import { ShopList } from './components.jsx';

export function Home() {
  const hero = {
    color: 1,
    size: 'A4',
    copies: 2,
    bind: 'sp',
    shop: 'moremi',
    mode: 'del',
    host: 'Angola Hall',
  };
  return (
    <section className="view on" id="v-home">
      <div className="wrap">
        <div className="hero">
          <div>
            <h1>Print it. Pay it. Pick it up.</h1>
            <p className="lead">
              Upload your seminar paper, compare prices across OAU print shops,
              pay with Novac and collect with a QR code. No queue, no price
              surprises.
            </p>
            <div className="row">
              <a className="btn" href="#order">
                Start an order
              </a>
              <a className="btn ghost" href="#apply-shop">
                I run a print shop
              </a>
            </div>
          </div>
          <div className="crop">
            <i />
            <i />
            <i />
            <i />
            <div className="card">
              <div className="doc">
                <div className="pdf">PDF</div>
                <div>
                  <b>CSC 402 Seminar.pdf</b>
                  <div className="mute" style={{ fontSize: '14px' }}>
                    24 pages, colour, A4, 2 copies, spiral
                  </div>
                </div>
                <div className="cmyk">
                  <b style={{ background: 'var(--cy)' }} />
                  <b style={{ background: 'var(--mag)' }} />
                  <b style={{ background: 'var(--yel)' }} />
                  <b style={{ background: 'var(--ink)' }} />
                </div>
              </div>
              <ShopList specs={hero} actionable={false} />
            </div>
          </div>
        </div>
        <div className="sec" style={{ paddingTop: '24px' }}>
          <h2>Deadline day shouldn’t mean a queue</h2>
          <div className="two">
            <div className="card old">
              <h3>Today</h3>
              <ul className="list">
                <li>Walk to a shop with your flash drive</li>
                <li>Wait for your turn</li>
                <li>Explain colour, size and binding out loud</li>
                <li>Find out the price after printing starts</li>
              </ul>
            </div>
            <div className="card new">
              <h3>With PrintFlow</h3>
              <ul className="list">
                <li>Upload from your phone, anywhere</li>
                <li>Compare every shop’s price first</li>
                <li>Choose your specs once, in plain options</li>
                <li>Walk in only when your order is ready</li>
              </ul>
            </div>
          </div>
        </div>
        <div className="sec" style={{ paddingTop: '8px' }}>
          <h2>From upload to collection</h2>
          <div className="steps">
            <div>
              <h3>Upload</h3>
              <p>PDF or Word file</p>
            </div>
            <div>
              <h3>Set specs</h3>
              <p>Colour, size, copies, binding</p>
            </div>
            <div>
              <h3>Compare</h3>
              <p>See each shop’s total</p>
            </div>
            <div className="nv">
              <h3>Pay with Novac</h3>
              <p>Verified by our backend</p>
            </div>
            <div>
              <h3>Track</h3>
              <p>Live order status</p>
            </div>
            <div>
              <h3>Collect or receive</h3>
              <p>QR pickup or hostel delivery</p>
            </div>
          </div>
        </div>
        <div className="sec" style={{ paddingTop: '8px' }}>
          <h2>Pick it up, or have it brought to you</h2>
          <div className="opts">
            <div className="card">
              <h3>Pick up at the shop</h3>
              <p>Free. Show your QR code when the status says ready.</p>
            </div>
            <div className="card">
              <h3>The shop’s own runner</h3>
              <p>
                Shops with a runner deliver to hostels and set their own fee.
              </p>
            </div>
            <div className="card">
              <h3>Campus riders</h3>
              <p>
                Independent student riders accept delivery jobs and earn the
                delivery fee.
              </p>
              <a
                href="#apply-rider"
                style={{
                  fontWeight: 700,
                  display: 'inline-block',
                  marginTop: '10px',
                }}
              >
                Apply to ride
              </a>
            </div>
          </div>
          <p className="mute" style={{ margin: '14px 0 56px' }}>
            PrintFlow doesn’t run riders itself. Each shop chooses who delivers,
            and every handover needs a 6-digit code.
          </p>
          <div className="band">
            <div>
              <h2>More students walking through your door</h2>
              <p style={{ margin: '14px 0 24px', opacity: 0.85 }}>
                Set your own prices, manage your queue and update order status
                from one dashboard. Payments are confirmed before you print.
              </p>
              <a className="btn" href="#apply-shop">
                Apply to list your shop
              </a>
            </div>
            <div className="mini">
              <div>
                <span>New orders</span>
                <b>3</b>
              </div>
              <div>
                <span>In the queue</span>
                <b>2</b>
              </div>
              <div>
                <span>Paid today</span>
                <b>₦18,400</b>
              </div>
            </div>
          </div>
        </div>
      </div>
      <footer>
        <div className="wrap">
          PrintFlow OAU, built for the hackathon. Payments powered by Novac.
          Shop names and prices are sample data.{' '}
          <a href="#staff">Staff login</a>
        </div>
      </footer>
    </section>
  );
}

export default Home;
