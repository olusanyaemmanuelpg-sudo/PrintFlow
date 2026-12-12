import { useEffect, useState } from 'react';
import { Brand } from './pages/components.jsx';
import Home from './pages/Home.jsx';
import Order from './pages/Order.jsx';
import Ticket from './pages/Ticket.jsx';
import Vendor from './pages/Vendor.jsx';
import Rider from './pages/Rider.jsx';
import Login from './pages/Login.jsx';
import Account from './pages/Account.jsx';
import Apply from './pages/Apply.jsx';
import StaffLogin from './pages/StaffLogin.jsx';
import Admin from './pages/Admin.jsx';
import { ForgotPassword, ResetPassword } from './pages/PasswordRecovery.jsx';
import { API_BASE_URL } from './api.js';

function App() {
  const [route, setRoute] = useState((location.hash || '#home').slice(1)),
    [paidSpecs, setPaidSpecs] = useState({
      color: 1,
      size: 'A4',
      copies: 2,
      bind: 'sp',
      shop: 'moremi',
      mode: 'del',
      host: 'Angola Hall',
      file: 'CSC 402 Seminar.pdf',
    }),
    [user, setUser] = useState(null),
    [next, setNext] = useState(''),
    [roles, setRoles] = useState({ rider: 'none', shop: 'none' }),
    [shopName, setShopName] = useState(''),
    [staff, setStaff] = useState(null),
    [applications, setApplications] = useState([
      {
        id: 1,
        type: 'shop',
        name: 'Kings Digital Press',
        where: 'Ile-Ife town side',
        description: 'Shop application',
        status: 'pending',
        checks: [false, false],
      },
      {
        id: 2,
        type: 'rider',
        name: 'Femi O.',
        where: 'Angola Hall',
        description: 'Rider application, on foot',
        status: 'pending',
        checks: [false, false],
      },
    ]);
  useEffect(() => {
    const update = () => {
      let v = (location.hash || '#home').slice(1) || 'home';
      const protectedRoutes = [
        'order',
        'ticket',
        'account',
        'rider',
        'vendor',
        'apply-rider',
        'apply-shop',
      ];
      if (protectedRoutes.includes(v) && !user) {
        setNext(v);
        v = 'login';
      }
      if (v === 'rider' && roles.rider !== 'approved')
        v = roles.rider === 'none' ? 'apply-rider' : 'account';
      if (v === 'vendor' && roles.shop !== 'approved')
        v = roles.shop === 'none' ? 'apply-shop' : 'account';
      if (v === 'admin' && !staff) v = 'staff';
      if (v === 'staff' && staff) v = 'admin';
      if (
        ![
          'home',
          'order',
          'ticket',
          'vendor',
          'rider',
          'login',
          'forgot-password',
          'reset-password',
          'account',
          'apply-rider',
          'apply-shop',
          'staff',
          'admin',
        ].includes(v)
      )
        v = 'home';
      setRoute(v);
      window.scrollTo(0, 0);
    };
    update();
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, [user, roles, staff]);
  const signIn = (email, name) => {
    const nm = name || email.split('@')[0] || 'Student';
    setUser({ name: nm.charAt(0).toUpperCase() + nm.slice(1), email });
    const target = next || 'home';
    setNext('');
    setRoute(target);
    location.hash = target;
  };
  const signOutStaff = async () => {
    const response = await fetch(`${API_BASE_URL}/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${staff.accessToken}` },
      credentials: 'include',
    });
    if (!response.ok) {
      throw new Error('Could not sign out. Please try again.');
    }
    setStaff(null);
    location.hash = 'staff';
  };
  const submitApplication = (kind, name) => {
    setRoles((r) => ({ ...r, [kind]: 'pending' }));
    if (kind === 'shop') setShopName(name);
    setApplications((q) => [
      {
        id: Date.now(),
        type: kind,
        name,
        where: kind === 'shop' ? 'Near OAU campus' : 'Rider applicant',
        description: kind === 'shop' ? 'Shop application' : 'Rider application',
        status: 'pending',
        checks: [false, false],
      },
      ...q,
    ]);
  };
  useEffect(() => {
    if (!staff) return;
    setApplications((list) =>
      list.map((q) => (q.status === 'pending' ? q : { ...q })),
    );
  }, [staff]);
  useEffect(() => {
    const id = setInterval(() => {}, 30000);
    return () => clearInterval(id);
  }, []);
  const signOut = () => {
    setUser(null);
    location.hash = 'home';
  };
  const nav = [
    ['home', '🏠', 'Home'],
    ['order', '🖨️', 'Order'],
    ['ticket', '🎫', 'Ticket'],
  ];
  return (
    <>
      <header className="top">
        <div className="wrap">
          <Brand />
          <nav aria-label="Main">
            {nav.map(([v, i, label]) => (
              <a
                key={v}
                href={`#${v}`}
                data-v={v}
                className={route === v ? 'on' : ''}
              >
                <i>{i}</i>
                {label}
              </a>
            ))}
            {roles.shop === 'approved' && (
              <a
                href="#vendor"
                data-v="vendor"
                className={route === 'vendor' ? 'on' : ''}
              >
                <i>🏪</i>Shop
              </a>
            )}
            {roles.rider === 'approved' && (
              <a
                href="#rider"
                data-v="rider"
                className={route === 'rider' ? 'on' : ''}
              >
                <i>🛵</i>Rider
              </a>
            )}
            <a
              href="#account"
              data-v="account"
              className={route === 'account' ? 'on' : ''}
            >
              <i>👤</i>
              <span>{user ? 'Account' : 'Sign in'}</span>
            </a>
          </nav>
        </div>
      </header>
      <main>
        {route === 'home' && <Home />}
        {route === 'order' && (
          <Order
            onPaid={(specs) => {
              setPaidSpecs(specs);
              location.hash = 'ticket';
            }}
          />
        )}
        {route === 'ticket' && <Ticket paidSpecs={paidSpecs} />}
        {route === 'vendor' && <Vendor shopName={shopName} />}{' '}
        {route === 'rider' && <Rider userName={user?.name?.split(' ')[0]} />}{' '}
        {route === 'login' && <Login next={next} onSignIn={signIn} />}{' '}
        {route === 'forgot-password' && <ForgotPassword />}
        {route === 'reset-password' && <ResetPassword />}
        {route === 'account' && user && (
          <Account user={user} roles={roles} onSignOut={signOut} />
        )}{' '}
        {(route === 'apply-rider' || route === 'apply-shop') && (
          <Apply
            kind={route === 'apply-rider' ? 'rider' : 'shop'}
            user={user || { name: 'Student' }}
            roleStatus={roles[route === 'apply-rider' ? 'rider' : 'shop']}
            onSubmit={submitApplication}
          />
        )}{' '}
        {route === 'staff' && (
          <StaffLogin
            onSignedIn={(staffUser) => {
              setStaff(staffUser);
              location.hash = 'admin';
            }}
          />
        )}{' '}
        {route === 'admin' && staff && (
          <Admin
            staff={staff}
            applications={applications}
            setApplications={setApplications}
            onDecision={(kind, status) =>
              setRoles((r) => ({
                ...r,
                [kind]: status === 'approved' ? 'approved' : 'rejected',
              }))
            }
            onSignOut={signOutStaff}
          />
        )}
      </main>
    </>
  );
}

export default App;
