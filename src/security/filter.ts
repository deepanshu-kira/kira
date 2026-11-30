// Sensitive-data filter. Runs BEFORE anything reaches an AI provider, a log or the DB.
const OTP_CTX = /(otp|one[- ]?time|verification code|verify code|passcode|security code|cvv|\bpin\b|login code)/i;
const BANK_CTX = /(a\/c|account (no|number)|ifsc|upi|net ?banking|debited|credited|card ending|cvv|password|passwd|reset (your )?password)/i;
const UPI_ID = /\b[\w.-]{2,}@(okaxis|oksbi|okhdfcbank|okicici|ybl|paytm|upi|ibl|axl|apl|sbi|icici|hdfcbank)\b/gi;

/** True if the text looks like an OTP / bank / password message. */
export function isSensitive(text: string): boolean {
  if (OTP_CTX.test(text) && /\b\d{4,8}\b/.test(text)) return true;
  if (/password\s*[:=]/i.test(text)) return true;
  if (BANK_CTX.test(text) && /\b\d{4,}\b/.test(text)) return true;
  return false;
}

/** Mail filter for Phase 2: drop mails that must never reach AI. */
export function isBlockedMail(subject: string, from: string, body: string): boolean {
  const all = `${subject}\n${from}\n${body.slice(0, 2000)}`;
  return isSensitive(all) || /(otp|verification code|reset your password|password reset|bank statement|transaction alert)/i.test(subject);
}

/** Masks codes / long numbers / UPI ids / passwords. Idempotent. */
export function redact(text: string): string {
  let s = text;
  if (OTP_CTX.test(s)) s = s.replace(/\b\d{4,8}\b/g, '[CODE]');
  s = s.replace(/\b(?:\d[ -]?){12,19}\b/g, '[NUMBER]');
  s = s.replace(UPI_ID, '[UPI]');
  s = s.replace(/(password|passwd|pwd)\s*[:=]\s*\S+/gi, '$1: [REDACTED]');
  return s;
}
