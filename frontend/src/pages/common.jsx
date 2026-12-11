
export const SHOPS = [
  {
    id: 'moremi',
    n: 'Moremi Print Hub',
    l: 'Near Moremi Gate',
    bw: 20,
    co: 120,
    sp: 400,
    hd: 2000,
    q: 3,
    t: 8,
    r: '4.8',
  },
  {
    id: 'ajose',
    n: 'Ajose Copy Centre',
    l: 'Student Union Building',
    bw: 25,
    co: 100,
    sp: 300,
    hd: 2500,
    q: 9,
    t: 22,
    r: '4.5',
  },
  {
    id: 'awo',
    n: 'Awolowo Gate Prints',
    l: 'Awolowo Gate',
    bw: 30,
    co: 150,
    sp: 500,
    hd: 1800,
    q: 1,
    t: 4,
    r: '4.9',
  },
];
export const M = { A5: 0.6, A4: 1, A3: 2 },
  PAGES = 24;
export const FEES = {
  'Angola Hall': 300,
  'Mozambique Hall': 300,
  'Moremi Hall': 300,
  'Awolowo Hall': 400,
  'Fajuyi Hall': 400,
  'Off campus, Ile-Ife': 800,
};
export const NAIRA = (n) => '₦' + n.toLocaleString('en-NG');
export const printPrice = (s, x) =>
  Math.round(PAGES * (x.color ? s.co : s.bw) * M[x.size] * x.copies);
export const bindingPrice = (s, x) =>
  (x.bind === 'sp' ? s.sp : x.bind === 'hd' ? s.hd : 0) * x.copies;
export const deliveryFee = (x) => (x.mode === 'del' ? FEES[x.host] : 0);
export const total = (s, x) => printPrice(s, x) + bindingPrice(s, x) + deliveryFee(x);
export const specText = (x) =>
  `${x.color ? 'Colour' : 'B&W'}, ${x.size}, ×${x.copies}${x.bind === 'no' ? '' : `, ${x.bind === 'sp' ? 'spiral' : 'hardcover'}`}`
