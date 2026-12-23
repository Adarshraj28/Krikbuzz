/**
 * Grounding helpers. An AI answer is accepted only when every number it
 * mentions exists in the verified facts used to build the prompt.
 */

export function extractNumbers(text: string): string[] {
  const matches = text.match(/\d+(?:\.\d+)?/g) ?? [];
  return matches.map((m) => String(Number(m)));
}

export function isGrounded(answer: string, verifiedFacts: string): boolean {
  if (!answer || answer.trim().length === 0) return false;
  const allowed = new Set(extractNumbers(verifiedFacts));
  for (const n of extractNumbers(answer)) {
    if (!allowed.has(n)) return false;
  }
  return true;
}

/** Clean a model output for single-line display. */
export function sanitizeLine(text: string, maxLength = 220): string {
  return text
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/^["'`*\s]+|["'`*\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, maxLength)
    .trim();
}
