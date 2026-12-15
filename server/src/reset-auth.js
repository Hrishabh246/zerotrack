// ZeroTrack by Hrishabh Divya Jha — credential reset
// Erases ONLY the sign-in account (username/password).
// Your financial data (categories, budgets, transactions, investments…) is NOT touched.
// Usage (app stopped or running, from the project folder):
//   node server/src/reset-auth.js
// Inside a container:
//   docker exec zerotrack node server/src/reset-auth.js
import { db } from './db.js';

const tables = new Set(
  db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name),
);
let erased = false;
for (const t of ['sessions', 'auth_users']) {
  if (tables.has(t)) {
    const n = db.prepare(`DELETE FROM ${t}`).run().changes;
    if (n > 0) erased = true;
  }
}
if (!erased) {
  console.log('No account found — there is nothing to reset.');
} else {
  console.log('✔ Sign-in credentials erased. Your financial data was NOT touched.');
  console.log('  Open the app again → you will see "Create account" → set a new username + password.');
}
