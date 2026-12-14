/**
 * Extract the 9 national digits of a Ukrainian phone number (without +380 and leading 0).
 * Accepts: 0993633300, 380993633300, +380993633300, +380 0993633300, 099-363-33-00, etc.
 * Operator codes are not checked on purpose — only the digit count matters.
 */
export function extractPhoneDigitsUA(raw: string): string {
  let digits = raw.replace(/\D/g, "").replace(/^0+/, "");

  // Country code prefix only when there are more digits than a national number has
  if (digits.length > 9 && digits.startsWith("380")) {
    digits = digits.slice(3);
  } else if (digits.length > 9 && digits.startsWith("80")) {
    digits = digits.slice(2);
  }

  // Operator code typed with leading 0 after +380: +380 099... → 99...
  return digits.replace(/^0+/, "");
}

/**
 * Normalize Ukrainian phone number to +380XXXXXXXXX format.
 * Returns digits with + prefix if the number can't be normalized (isValidPhoneUA is false).
 */
export function normalizePhoneUA(raw: string): string {
  const digits = extractPhoneDigitsUA(raw);
  if (digits.length === 9) return `+380${digits}`;
  return `+${raw.replace(/\D/g, "")}`;
}

/**
 * Format national digits for display: XX XXX XX XX (works for partial input too).
 */
export function formatPhoneDigitsUA(digits: string): string {
  return [digits.slice(0, 2), digits.slice(2, 5), digits.slice(5, 7), digits.slice(7, 9)]
    .filter(Boolean)
    .join(" ");
}

/**
 * Format phone for display: +380 XX XXX XX XX
 */
export function formatPhoneUA(phone: string): string {
  const digits = extractPhoneDigitsUA(phone);
  if (digits.length !== 9) return normalizePhoneUA(phone);
  return `+380 ${formatPhoneDigitsUA(digits)}`;
}

/**
 * Validate Ukrainian phone number: exactly 9 digits after +380.
 */
export function isValidPhoneUA(raw: string): boolean {
  return extractPhoneDigitsUA(raw).length === 9;
}
