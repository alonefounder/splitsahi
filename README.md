# SplitSahi

**Settle group expenses in the fewest possible UPI taps — paise-exact, offline, zero sign-up.**

SplitSahi is a local-first group expense splitter built for how India actually pays. Type expenses the way you'd say them ("amit paid 1247.50 for dinner split among amit priya rahul"), and it computes who owes whom, proves its own arithmetic, and hands you one-tap UPI deep links for the final settlements.

## Why it's different

- **Provable settlement, not vibes.** Two engines: a greedy engine (≤ n−1 transfers, optimal total transferred amount) and an **exact engine** that finds the provably *minimal* transfer count via subset-sum matching for groups up to 14 people. When greedy settles in 4 transfers but exact proves 3, you see it.
- **Paise-exact, always.** All money math is integer paise. No floats touch money anywhere, so ₹1,247.50 splits three ways without the "0.30000000000000004 problem". Odd paise are distributed by a deterministic round-robin that keeps the books at exactly zero.
- **Self-verifying.** After every settlement, the app replays all transfers against the ledger and shows "✓ books verified: all balances return to exactly ₹0.00". A 24-test suite (`tests.html`) runs the same engine live in your browser.
- **Smart entry, offline.** A heuristic natural-language parser accepts messy real-world expense lines with no API keys, no network, no data leaving the device.
- **UPI-native.** Every settlement renders as a `upi://pay` deep link (VPA + exact amount) so the payer taps once and the amount is pre-filled. No app switching, no mental math, no rounding fights.
- **Local-first.** Everything lives in `localStorage`. Export to JSON anytime. There is no server, no account, no tracking.

## Run it

Open `src/index.html` — or the live GitHub Pages site. Add people (optionally their UPI IDs), type expenses, read the books, tap the UPI links.

- Self-check suite: `src/tests.html`
- No build step, no dependencies, no network calls.

## How the engines work

Net balances are computed in integer paise.

**Greedy engine**: repeatedly matches the largest debtor with the largest creditor. Guaranteed at most n−1 transfers and provably optimal in the total amount transferred (every rupee of net debt crosses exactly once).

**Exact engine**: computes the provably *minimum number of transfers*. By the optimal-account-balancing result, that minimum equals n minus the maximum number of disjoint subsets of nonzero-balance people whose nets sum to zero — each zero-sum group settles internally in |group|−1 transfers, and no settlement can do better. The engine finds that maximum exactly with a bitmask DP over all 2ⁿ subsets (submask enumeration, ~2.4M steps at n=14, instant in a browser), then reconstructs the groups and settles each greedily. When the group is larger than 14 nonzero-balance people it says so and falls back to greedy.

## Status

Built for the Global FinTech Innovation Challenge 2026 and GenHacks (AI/Dev Tools track). MIT licensed.

## Limitations (on purpose)

- Single-ledger: one group per browser profile (multi-group tabs on the roadmap).
- The natural-language parser is heuristic, not an LLM: it handles the common forms shown in the placeholder, and asks you to fix lines it can't read rather than guessing.
