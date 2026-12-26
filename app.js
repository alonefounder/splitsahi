/* SplitSahi app: local-first group expense settlement for UPI-era India. */
const $ = (id) => document.getElementById(id);
const store = {
  load() { try { return JSON.parse(localStorage.getItem('splitsahi') || 'null'); } catch { return null; } },
  save(s) { localStorage.setItem('splitsahi', JSON.stringify(s)); }
};

let state = store.load() || {
  group: 'Weekend trip',
  members: ['Amit', 'Priya', 'Rahul'],
  upi: {},            // name -> VPA (optional)
  expenses: []        // {id, payer, desc, amountPaise, shares:{}}
};
let nextId = state.expenses.reduce((m, e) => Math.max(m, e.id || 0), 0) + 1;

function persist() { store.save(state); render();
} }

/* ---- smart entry parser (heuristic, offline, no API keys) ----
 * Handles lines like:
 *   "amit paid 1247.50 for dinner split among amit priya rahul"
 *   "priya paid 300 for auto"            (everyone splits)
 *   "rahul 89.75 chai amit priya"        (first name = payer, listed names split)
 *   "dinner 1247.50 amit priya rahul"    (first name after amount... payer = first name)
 */
function parseEntry(line, members) {
  const raw = line.trim().replace(/\s+/g, ' ');
  if (!raw) return { error: 'type something first' };
  const words = raw.replace(/(\d),(?=\d{3}(\.\d{1,2})?\b)/g, '$1').split(/[\s,]+/).filter(Boolean);
  const lower = words.map(w => w.toLowerCase());
  const STOP = new Set(['paid', 'by', 'for', 'among', 'between', 'split', 'and', 'the', 'a', 'on']);
  const money = (w) => {
    const s = w.replace(/[₹,]/g, '');
    return /^\d+(\.\d{1,2})?$/.test(s) ? s : null;
  };
  const findName = (w) => members.find(m => m.toLowerCase() === w.toLowerCase());

  // participants: names listed after "split among/between" (or trailing names)
  let payer = null, amount = null, descWords = [], people = null;
  const afterAmong = [];
  let amongAt = -1;
  for (let i = 0; i < words.length; i++) {
    if (/^(among|between)$/i.test(words[i]) && lower[i-1] === 'split') { amongAt = i; break; }
  }
  if (amongAt >= 0) {
    for (let i = amongAt + 1; i < words.length; i++) {
      const n = findName(words[i]);
      if (n) afterAmong.push(n);
    }
    if (afterAmong.length) people = afterAmong;
  }

  for (let i = 0; i < words.length; i++) {
    if (i > amongAt && amongAt >= 0) break;           // after "split among", names were consumed
    const w = words[i], lw = lower[i];
    const amt = money(w);
    if (amt && amount === null) { amount = amt; continue; }
    const name = findName(w);
    if (name && payer === null) {
      const next = lower[i + 1] || '';
      if (next === 'paid' || next === 'by' || money(words[i + 1]) || i === 0) { payer = name; continue; }
    }
    if (name && payer !== null && i > 0 && !STOP.has(lw)) { (people = people || []).push(name); continue; }
    if (!name && !amt && !STOP.has(lw)) descWords.push(w);
  }

  if (amount === null) return { error: "no amount found — try \"amit paid 250 for lunch\"" };
  if (!payer) return { error: "who paid? name the payer first — try \"priya paid 300 for auto\"" };
  const splitPeople = people && people.includes(payer) ? people
    : people ? [payer, ...people.filter(p => p !== payer)]
    : state.members.slice();
  const amountPaise = PAISE(amount);
  const shares = splitEven(amountPaise, splitPeople, payer);
  return { payer, amountPaise, desc: descWords.join(' ') || 'expense', people: splitPeople, shares };
}

/* ---- rendering ---- */
function balances() {
  const members = state.members;
  const net = netBalances(state.expenses, members);
  const greedy = settleGreedy(net);
  const exact = settleExact(net);
  return { net, greedy, exact, settled: verify(greedy, net) };
}

function render() {
  // members chips
  $('members').innerHTML = state.members.map(m =>
    `<span class="chip">${esc(m)}${state.upi[m] ? ' <small>@' + esc(state.upi[m]) + '</small>' : ''}` +
    `<button class="x" data-del="${esc(m)}" title="remove">×</button></span>`).join('');
  // expenses
  $('expenses').innerHTML = state.expenses.length ? state.expenses.map(e =>
    `<li><b>${esc(e.payer)}</b> paid ${fmt(e.amountPaise)} for ${esc(e.desc)}
      <span class="muted">split: ${Object.entries(e.shares).map(([n,p]) => esc(n) + ' ' + fmt(p)).join(', ')}</span></li>`).join('')
    : '<li class="muted">no expenses yet — try the smart entry box below</li>';
  // balances + settlements
  const { net, greedy, exact, settled } = balances();
  $('balances').innerHTML = state.members.map(m =>
    `<tr><td>${esc(m)}</td><td class="${net[m] > 0 ? 'pos' : net[m] < 0 ? 'neg' : ''}">${fmt(net[m])}</td></tr>`).join('');
  const renderT = (t) => `<li>${esc(t.from)} → ${esc(t.to)} <b>${fmt(t.paise)}</b> ${
    state.upi[t.to] ? `<a href="upi://pay?pa=${encodeURIComponent(state.upi[t.to])}&pn=${encodeURIComponent(t.to)}&am=${(t.paise/100).toFixed(2)}&cu=INR">pay via UPI</a>` : ''}</li>`;
  $('greedy').innerHTML = greedy.length ? greedy.map(renderT).join('') : '<li>everyone is square</li>';
  $('exactWrap').style.display = exact ? '' : 'none';
  $('exact').innerHTML = exact ? exact.transfers.map(renderT).join('') : '';
  $('exactNote').textContent = exact
    ? `${exact.count} transfer${exact.count === 1 ? '' : 's'} — proven minimal for this group`
    : 'exact mode: group too large or no clean decomposition — greedy result shown';
  $('verified').textContent = settled ? '✓ books verified: replaying every transfer returns all balances to exactly ₹0.00' : '⚠ settlement did not verify';
  // stats
  const totalPaise = state.expenses.reduce((s, e) => s + e.amountPaise, 0);
  $('stats').textContent = `${state.expenses.length} expenses · ${fmt(totalPaise)} total · ${greedy.length} transfers (greedy) vs ${state.members.length - 1} max possible`;
}

function esc(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

/* ---- events (app page only; tests.html shares this file) ---- */
const IS_APP = !!document.getElementById('members');
if (!IS_APP) { /* tests page: engine + parser only */ } else {
$('addMember').onclick = () => {
  const name = $('memberName').value.trim();
  if (!name || state.members.some(m => m.toLowerCase() === name.toLowerCase())) return;
  state.members.push(name); $('memberName').value = ''; persist();
};
$('members').addEventListener('click', (e) => {
  const del = e.target.dataset.del;
  if (!del) return;
  if (state.expenses.some(x => x.payer === del || del in x.shares)) { alert('Remove their expenses first (keep the books honest).'); return; }
  state.members = state.members.filter(m => m !== del); delete state.upi[del]; persist();
});
$('addExpense').onclick = () => {
  const raw = $('smartEntry').value.trim();
  if (!raw) return;
  const r = parseEntry(raw, state.members);
  if (r.error) { $('parseMsg').textContent = '✗ ' + r.error; return; }
  r.id = nextId++;
  state.expenses.push(r);
  $('smartEntry').value = '';
  $('parseMsg').textContent = `✓ ${r.payer} paid ${fmt(r.amountPaise)} — split ${r.people.length} way${r.people.length === 1 ? '' : 's'}`;
  persist();
};
$('addUpi').onclick = () => {
  const name = $('upiName').value.trim(), vpa = $('upiVpa').value.trim();
  if (!name || !vpa || !state.members.includes(name)) { alert('Add the member first, then their UPI ID.'); return; }
  state.upi[name] = vpa; $('upiName').value = ''; $('upiVpa').value = ''; persist();
};
$('loadDemo').onclick = () => {
  const demo = [
    ['Amit', 124750, 'dinner at Nandhana', ['Amit','Priya','Rahul']],
    ['Priya', 30000, 'auto to hotel', ['Amit','Priya','Rahul']],
    ['Rahul', 8975, 'chai x3', ['Amit','Priya','Rahul']],
    ['Amit', 55000, 'boat ride tickets', ['Amit','Priya']],
    ['Priya', 149950, 'room, both nights', ['Amit','Priya','Rahul']],
  ];
  for (const [payer, amountPaise, desc, people] of demo) {
    state.expenses.push({ id: nextId++, payer, desc, amountPaise, shares: splitEven(amountPaise, people, payer) });
  }
  persist();
};
$('exportData').onclick = () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = (state.group || 'splitsahi') + '.json'; a.click();
};
render();
}
