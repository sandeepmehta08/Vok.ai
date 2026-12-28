/**
 * Phone number formatting utilities
 * Based on the reference Python implementation
 */

/**
 * Convert an Indian mobile number in any common format to +91XXXXXXXXXX.
 * Returns null if it is not a valid 10-digit mobile number.
 */
export const formatPhoneNumber = (phone) => {
  const match = String(phone ?? '').replace(/[\s().-]/g, '').match(/^(?:\+?91|0)?([6-9]\d{9})$/);
  return match ? `+91${match[1]}` : null;
};