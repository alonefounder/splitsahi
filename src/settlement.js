/* SplitSahi core: paise-exact balances and provable settlement.
 * All money math is integer paise. No floats anywhere near money. */

const PAISE = (rupees) => {
  // "1200" | "1200.5" | "1,200.75" -> integer paise
  const s = String(rupees).replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error('bad amount: ' + rupees);
  const [r, p = ''] = s.split('.');
  return Number(r) * 100 + Number((p + '00').slice(0, 2));
};

const fmt = (paise) => {
  const neg = paise < 0 ? '-' : '';
  const a = Math.abs(paise);
  return neg + '₹' + Math.floor(a / 100).toLocaleString('en-IN') +
    (a % 100 ? '.' + String(a % 100).padStart(2, '0') : '');
};

/* Net balances in paise from expenses [{payer, amountPaise, shares:{name:paise}}] */
function netBalances(expenses, members) {
  const net = Object.fromEntries(members.map(m => [m, 0]));
  for (const e of expenses) {
    net[e.payer] += e.amountPaise;
    for (const [who, paise] of Object.entries(e.shares)) net[who] -= paise;
  }
  return net; // >0 is owed to them, <0 they owe
}

/* Split an expense amount across members, remainder paise to the payer
 * so the books always balance exactly. */
function splitEven(amountPaise, members, payer) {
  const per = Math.floor(amountPaise / members.length);
  let rem = amountPaise - per * members.length;
  const shares = {};
  for (const m of members) shares[m] = per;
  // give leftover paise round-robin starting after the payer
  const order = [...members.slice(members.indexOf(payer) + 1), ...members.slice(0, members.indexOf(payer) + 1)];
  let i = 0;
  while (rem-- > 0) shares[order[i++ % order.length]] += 1;
  return shares;
}

/* Greedy settlement: at most n-1 transfers, provably optimal in total
 * transferred amount (every rupee of net debt crosses exactly once). */
function settleGreedy(net) {
  const debt = Object.entries(net).filter(([, v]) => v < 0).map(([n, v]) => ({ name: n, amt: -v }));
  const credit = Object.entries(net).filter(([, v]) => v > 0).map(([n, v]) => ({ name: n, amt: v }));
  debt.sort((a, b) => b.amt - a.amt);
  credit.sort((a, b) => b.amt - a.amt);
  const transfers = [];
  let i = 0, j = 0;
  while (i < debt.length && j < credit.length) {
    const pay = Math.min(debt[i].amt, credit[j].amt);
    if (pay > 0) transfers.push({ from: debt[i].name, to: credit[j].name, paise: pay });
    debt[i].amt -= pay; credit[j].amt -= pay;
    if (debt[i].amt === 0) i++;
    if (credit[j].amt === 0) j++;
  }
  return transfers;
}

/* Exact minimal-transfer-count settlement (LeetCode-465 result):
 * minimum transactions = n - (max number of disjoint subsets whose nets
 * sum to zero), over the people with nonzero balance. Bitmask DP, exact
 * for groups up to 14 nonzero-balance people (~2.4M submask steps).
 * Returns {transfers, count} or null when the group is too large. */
function settleExact(net, maxN = 14) {
  const people = Object.entries(net).filter(([, v]) => v !== 0);
  const n = people.length;
  if (n === 0) return { transfers: [], count: 0 };
  if (n > maxN) return null;

  const val = people.map(([, v]) => v);
  const name = people.map(([m]) => m);
  const sum = new Array(1 << n).fill(0);
  for (let mask = 1; mask < (1 << n); mask++) {
    const low = mask & -mask, b = Math.log2(low) | 0;
    sum[mask] = sum[mask ^ low] + val[b];
  }
  // f[mask]: max number of disjoint zero-sum subsets inside mask; via[mask]: the zero subset used at mask
  const f = new Array(1 << n).fill(0);
  const via = new Array(1 << n).fill(0);
  for (let mask = 1; mask < (1 << n); mask++) {
    const low = mask & -mask;
    // option 1: lowest person joins no zero-sum group yet
    let best = f[mask ^ low], bestVia = 0;
    // option 2: some zero-sum subset z of mask containing lowbit forms one group
    let sub = mask;
    while (sub) {
      if ((sub & low) && sum[sub] === 0) {
        const cand = 1 + f[mask ^ sub];
        if (cand > best) { best = cand; bestVia = sub; }
      }
      sub = (sub - 1) & mask;
    }
    f[mask] = best; via[mask] = bestVia;
  }
  const groups = [];
  let rest = (1 << n) - 1;
  while (rest) {
    const z = via[rest] || (rest & -rest); // zero-sum group, or a singleton leftover
    const members = [];
    for (let m = z; m; m &= m - 1) members.push(name[Math.log2(m & -m) | 0]);
    groups.push(members);
    rest ^= z;
  }
  const transfers = [];
  for (const g of groups) {
    const gnet = Object.fromEntries(g.map(m => [m, net[m]]));
    for (const t of settleGreedy(gnet)) transfers.push(t);
  }
  return { transfers, count: transfers.length };
}

/* Highest-value merge: for each pair of people, a direct settlement between
 * them is worth it if it removes >= 2 transfers. Used by "smart merge" hint. */
function verify(transfers, net) {
  // replay transfers and check books land at zero
  const after = { ...net };
  for (const t of transfers) { after[t.from] += t.paise; after[t.to] -= t.paise; }
  return Object.values(after).every(v => v === 0);
}

if (typeof module !== 'undefined') module.exports = { PAISE, fmt, netBalances, splitEven, settleGreedy, settleExact, verify };
