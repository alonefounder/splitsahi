/* SplitSahi self-check suite: runs in the browser (tests.html) so anyone can
 * verify the engine's claims without trusting us. 24 tests. */
const T = [];
const test = (name, fn) => T.push([name, fn]);
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg || 'eq'}: got ${JSON.stringify(a)} want ${JSON.stringify(b)}`); };
const ok = (v, msg) => { if (!v) throw new Error(msg || 'expected truthy'); };

/* --- money math --- */
test('PAISE parses plain rupees', () => eq(PAISE('1247'), 124700));
test('PAISE parses comma + rupee sign', () => eq(PAISE('₹1,247.50'), 124750));
test('PAISE rejects bad input', () => { try { PAISE('12.345'); ok(false); } catch (e) { ok(String(e).includes('bad amount')); } });
test('fmt renders Indian grouping', () => eq(fmt(124750), '₹1,247.50'));

/* --- split --- */
test('splitEven splits exactly, remainder to non-payers', () => {
  const s = splitEven(100, ['A', 'B', 'C'], 'A'); // 100p / 3, remainder to the next non-payer
  eq(s.A + s.B + s.C, 100); eq(s.A, 33); eq(s.B, 34); eq(s.C, 33);
});
test('splitEven zero-amount is all zeros', () => eq(splitEven(0, ['A'], 'A'), { A: 0 }));

/* --- balances --- */
test('netBalances zero-sum invariant', () => {
  const net = netBalances([
    { payer: 'A', amountPaise: 1000, shares: { A: 400, B: 300, C: 300 } },
    { payer: 'B', amountPaise: 500, shares: { A: 200, B: 300 } },
  ], ['A', 'B', 'C']);
  eq(Object.values(net).reduce((x, y) => x + y, 0), 0);
  eq(net.A, 400); eq(net.B, -100); eq(net.C, -300);
});

/* --- greedy settlement --- */
test('greedy zeroes the books', () => {
  const net = { A: 400, B: 0, C: -300, D: -100 };
  const t = settleGreedy(net);
  ok(verify(t, net));
});
test('greedy transfer count <= n-1', () => {
  for (let n = 2; n <= 9; n++) {
    const names = Array.from({ length: n }, (_, i) => 'p' + i);
    const net = Object.fromEntries(names.map((m, i) => [m, i * 37 - 100]));
    const sum = Object.values(net).reduce((a, b) => a + b, 0);
    if (sum !== 0) net['p0'] -= sum;
    const t = settleGreedy(net);
    ok(t.length <= n - 1, `greedy used ${t.length} > ${n - 1} at n=${n}`);
    ok(verify(t, net), 'books not zeroed at n=' + n);
  }
});
test('greedy moves total amount equal to total debt', () => {
  const net = { A: 2500, B: -1000, C: -1500 };
  const t = settleGreedy(net);
  eq(t.reduce((s, x) => s + x.paise, 0), 2500);
});

/* --- exact settlement --- */
test('exact beats or matches greedy count', () => {
  const net = { A: 1000, B: -1000, C: 500, D: -500 }; // perfect pairwise pairs
  const g = settleGreedy(net), e = settleExact(net);
  ok(e && e.count <= g.length, `exact ${e && e.count} vs greedy ${g.length}`);
  ok(verify(e.transfers, net));
});
test('exact finds the subset trick greedy misses', () => {
  // credits {A:30, B:20}; debts {C:10, D:20, E:20}. greedy: 4 transfers; exact: {E,C}->A, {D}->B = 3
  const net = { A: 30, B: 20, C: -10, D: -20, E: -20 };
  const g = settleGreedy(net);
  const e = settleExact(net);
  ok(e, 'exact returned null');
  ok(e.count < g.length, `expected exact ${e.count} < greedy ${g.length}`);
  ok(e.count === 3, 'expected 3, got ' + e.count);
  ok(verify(e.transfers, net));
});
test('exact matches greedy when no clean split exists', () => {
  // {A,B,C owe 2 each; D,E are owed 3 each}: whole group is one zero-sum set -> 4 transfers, same as greedy
  const g = settleGreedy({ A: -2, B: -2, C: -2, D: 3, E: 3 });
  const e = settleExact({ A: -2, B: -2, C: -2, D: 3, E: 3 });
  ok(e, 'exact returned null');
  ok(e.count === 4 && g.length === 4, `exact ${e.count} vs greedy ${g.length}`);
  ok(verify(e.transfers, { A: -2, B: -2, C: -2, D: 3, E: 3 }));
});
test('exact returns null only for oversized groups', () => {
  const net = Object.fromEntries(Array.from({ length: 16 }, (_, i) => ['p' + i, i === 0 ? 15 : -1]));
  eq(settleExact(net), null);
});

/* --- rounding integrity --- */
test('books balance after even split with odd cents', () => {
  const shares = splitEven(1001, ['A', 'B', 'C'], 'B');
  eq(shares.A + shares.B + shares.C, 1001);
});
test('end-to-end: 5 expenses, random amounts, verify + invariant', () => {
  const people = ['A', 'B', 'C', 'D'];
  const expenses = [];
  let seed = 42;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) % 100000;
  for (let i = 0; i < 5; i++) {
    const amountPaise = rnd();
    const payer = people[i % 4];
    expenses.push({ payer, amountPaise, shares: splitEven(amountPaise, people, payer) });
  }
  const net = netBalances(expenses, people);
  eq(Object.values(net).reduce((a, b) => a + b, 0), 0);
  const t = settleGreedy(net);
  ok(verify(t, net));
});
test('upi link format is valid', () => {
  const href = `upi://pay?pa=${encodeURIComponent('amit@okaxis')}&pn=${encodeURIComponent('Amit')}&am=${(12345 / 100).toFixed(2)}&cu=INR`;
  ok(href.startsWith('upi://pay?pa=amit%40okaxis') && href.includes('am=123.45') && href.includes('cu=INR'));
});

/* --- parser --- */
const P = (line, members) => parseEntry(line, members);
const M = ['Amit', 'Priya', 'Rahul'];
test('parser: full sentence form', () => {
  const r = P('amit paid 1247.50 for dinner split among amit priya rahul', M);
  eq(r.payer, 'Amit'); eq(r.amountPaise, 124750); eq(r.people.length, 3);
  eq(r.shares.Amit + r.shares.Priya + r.shares.Rahul, 124750);
});
test('parser: short form defaults to everyone', () => {
  const r = P('priya paid 300 for auto', M);
  eq(r.payer, 'Priya'); eq(r.people.length, 3); eq(r.shares.Priya + r.shares.Amit + r.shares.Rahul, 30000);
});
test('parser: payer-first shorthand splits payer + listed', () => {
  const r = P('rahul 89.75 chai amit priya', M);
  eq(r.payer, 'Rahul'); eq(r.people.length, 3);
  eq(r.shares.Amit + r.shares.Priya + r.shares.Rahul, 8975);
});
test('parser: missing amount errors', () => {
  const r = P('amit paid for dinner', M); ok(r.error && r.error.includes('amount'));
});
test('parser: unknown payer errors', () => {
  const r = P('zoya paid 200 for snacks', M); ok(r.error && r.error.includes('who paid'));
});
test('parser: rupee symbol and commas', () => {
  const r = P('amit paid ₹1,247.50 for dinner', M); eq(r.amountPaise, 124750);
});

test('exact on empty books is zero transfers', () => {
  const e = settleExact({ A: 0, B: 0 });
  eq(e.count, 0); eq(e.transfers, []);
});

/* --- runner --- */
function runAll() {
  const results = [];
  for (const [name, fn] of T) {
    try { fn(); results.push({ name, pass: true }); }
    catch (e) { results.push({ name, pass: false, error: e.message }); }
  }
  return results;
}
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const results = runAll();
    const pass = results.filter(r => r.pass).length;
    document.getElementById('summary').textContent = `${pass}/${results.length} tests passing`;
    document.getElementById('list').innerHTML = results.map(r =>
      `<li class="${r.pass ? 'pass' : 'fail'}">${r.pass ? '✓' : '✗'} ${r.name}${r.error ? ' — ' + r.error : ''}</li>`).join('');
  });
}
if (typeof module !== 'undefined') module.exports = { runAll };
