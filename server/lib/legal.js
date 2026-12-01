// Version of the Terms / Privacy Policy users must accept, and the age rule. Keep LEGAL_VERSION in sync with
// src/legal.js: bumping it asks every user to accept again on their next visit.
export const LEGAL_VERSION = '2026-12-01';
export const MIN_AGE = 18;

// "YYYY-MM-DD" -> { dob } if it's a real past date and the person is MIN_AGE+, else { error, underage? }
export function checkDob(input) {
  const s = String(input || '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return { error: 'Enter your date of birth' };
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return { error: "That date doesn't exist" };
  const now = new Date();
  if (date > now) return { error: "Date of birth can't be in the future" };
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() < mo - 1 || (now.getUTCMonth() === mo - 1 && now.getUTCDate() < d)) age--;
  if (age > 120) return { error: 'Please check the year' };
  if (age < MIN_AGE) return { error: `TripMate is only for people aged ${MIN_AGE} and over.`, underage: true };
  return { dob: s };
}
