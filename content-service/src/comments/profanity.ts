/** Basic EN/AR blocklist for AC5. Expand via admin later. */
const BLOCKED = [
  'fuck',
  'shit',
  'bitch',
  'asshole',
  'dick',
  'cunt',
  'زب',
  'كس',
  'شرموط',
  'عرص',
  'خول',
];

export function containsProfanity(text: string): boolean {
  const normalized = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return false;
  const tokens = normalized.split(' ');
  return tokens.some((t) => BLOCKED.includes(t));
}

/** Strip tags / control chars; keep plain text. */
export function sanitizeCommentBody(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .trim();
}
