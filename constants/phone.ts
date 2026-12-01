/**
 * Shared Philippine phone number input sanitization and anti-fake validation
 * used across registration, profile updates, barangay admin onboarding, and
 * barangay GCash configuration.
 */

const STRICT_PHONE_CHARS = /^\+?[0-9]+$/;
const PH_MOBILE_PATTERN = /^(?:09|\+639)(\d{9})$/;
const PH_LANDLINE_PATTERN = /^(?:0|\+63)([2-8]\d{7,8})$/;

/** Unassigned Philippine mobile prefixes (0900–0904 are not issued by PH carriers). */
const INVALID_PH_MOBILE_PREFIXES = new Set(['00', '01', '02', '03', '04']);

/** Frequently typed dummy subscriber tails (last 7 digits). */
const KNOWN_FAKE_TAILS = new Set([
  '0000000',
  '1111111',
  '2222222',
  '3333333',
  '4444444',
  '5555555',
  '6666666',
  '7777777',
  '8888888',
  '9999999',
  '1234567',
  '2345678',
  '3456789',
  '0123456',
  '7654321',
  '8765432',
  '9876543',
  '6543210',
  '1231234',
  '1122334',
]);

export type PhoneValidationResult =
  | { ok: true; normalized: string }
  | { ok: false; error: string };

/**
 * Strips all characters except digits `0-9` and an optional single leading `+`,
 * enforcing Philippine phone length bounds (max 13 with `+63`, max 11 local).
 */
export function sanitizePhoneInput(raw: string): string {
  if (!raw) return '';
  const hasLeadingPlus = raw.trimStart().startsWith('+');
  const digits = raw.replace(/[^0-9]/g, '');
  if (hasLeadingPlus) {
    return `+${digits.slice(0, 12)}`;
  }
  return digits.slice(0, 11);
}

/** Strips all non-digit characters for numeric-only inputs (e.g. slot capacities). */
export function sanitizeDigitsOnly(raw: string, maxLength?: number): string {
  const digits = raw.replace(/[^0-9]/g, '');
  return typeof maxLength === 'number' ? digits.slice(0, maxLength) : digits;
}

function hasLongSequentialRun(digits: string, minRunLength = 6): boolean {
  let ascRun = 1;
  let descRun = 1;
  for (let i = 1; i < digits.length; i += 1) {
    const prev = digits.charCodeAt(i - 1) - 48;
    const curr = digits.charCodeAt(i) - 48;
    if (curr === prev + 1) {
      ascRun += 1;
    } else {
      ascRun = 1;
    }
    if (curr === prev - 1) {
      descRun += 1;
    } else {
      descRun = 1;
    }
    if (ascRun >= minRunLength || descRun >= minRunLength) {
      return true;
    }
  }
  return false;
}

/**
 * Detects obvious dummy/placeholder phone numbers (repeated digits like
 * `09999999999` or `09170000000`, sequential runs like `09123456789` or
 * `09171234567`, low-entropy repeating patterns like `09121212121`, or
 * unassigned Philippine mobile prefixes `0900`–`0904`).
 */
export function isObviousFakePhoneNumber(normalized: string): boolean {
  const mobileMatch = PH_MOBILE_PATTERN.exec(normalized);
  if (mobileMatch?.[1]) {
    const subscriber9 = mobileMatch[1]; // 9 digits after 09 / +639
    const prefixPair = subscriber9.slice(0, 2); // XX in 09XX
    const tail7 = subscriber9.slice(2); // 7 subscriber digits after 09XX

    if (INVALID_PH_MOBILE_PREFIXES.has(prefixPair)) {
      return true;
    }
    if (KNOWN_FAKE_TAILS.has(tail7)) {
      return true;
    }
    // 6+ identical consecutive digits anywhere in subscriber part (e.g. 09999999999, 09171111111)
    if (/(.)\1{5,}/.test(subscriber9) || /(.)\1{4,}/.test(tail7)) {
      return true;
    }
    // Low entropy (only 1 or 2 distinct digits across 9 subscriber digits, e.g. 09121212121)
    if (new Set(subscriber9).size <= 2 || new Set(tail7).size <= 2) {
      return true;
    }
    // Repeating 2- or 3-digit chunk 3+ times (e.g. 09123123123, 09696969696)
    if (/(\d{2,3})\1{2,}/.test(subscriber9)) {
      return true;
    }
    // 6+ ascending or descending consecutive digits (e.g. 09123456789, 09171234567, 09987654321)
    if (hasLongSequentialRun(`9${subscriber9}`, 6)) {
      return true;
    }
    return false;
  }

  const landlineMatch = PH_LANDLINE_PATTERN.exec(normalized);
  if (landlineMatch?.[1]) {
    const body = landlineMatch[1]; // area digit + local digits (8-9 digits)
    const localDigits = body.slice(1);
    if (KNOWN_FAKE_TAILS.has(localDigits.slice(-7))) {
      return true;
    }
    if (/(.)\1{4,}/.test(localDigits)) {
      return true;
    }
    if (new Set(localDigits).size <= 2) {
      return true;
    }
    if (/(\d{2,3})\1{2,}/.test(localDigits)) {
      return true;
    }
    if (hasLongSequentialRun(localDigits, 6)) {
      return true;
    }
    return false;
  }

  return true;
}

/**
 * Validates that a phone number contains only digits and an optional leading `+`,
 * matches Philippine mobile (`09XXXXXXXXX` / `+639XXXXXXXXX`) or landline format,
 * and is not an obvious fake/placeholder number.
 */
export function validatePhilippinePhoneNumber(raw: string): PhoneValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: 'Please enter your Philippine mobile or landline number.',
    };
  }

  if (!STRICT_PHONE_CHARS.test(trimmed)) {
    return {
      ok: false,
      error: 'Phone number may only contain digits (0-9) and a leading + sign.',
    };
  }

  const isMobile = PH_MOBILE_PATTERN.test(trimmed);
  const isLandline = PH_LANDLINE_PATTERN.test(trimmed);

  if (!isMobile && !isLandline) {
    return {
      ok: false,
      error:
        'Enter a valid 11-digit Philippine mobile number (09XXXXXXXXX or +639XXXXXXXXX) or landline.',
    };
  }

  if (isObviousFakePhoneNumber(trimmed)) {
    return {
      ok: false,
      error: 'Please enter a real, active Philippine contact number (placeholder or dummy numbers are not accepted).',
    };
  }

  return { ok: true, normalized: trimmed };
}
