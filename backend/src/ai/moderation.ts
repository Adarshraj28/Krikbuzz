import { tryGenerate } from './provider';

export interface ModerationResult {
  allowed: boolean;
  reason?: string;
  source: 'rule' | 'ai' | 'fallback';
}

/** Local rules that always apply, even when the AI provider is down. */
const ABUSIVE_PATTERNS: RegExp[] = [
  /\b(fuck|fucking|fucker|motherfucker|shit|bullshit|bitch|bitches|bastard|asshole|cunt|dickhead|whore|slut|wanker|prick)\b/i,
  /\b(stfu|kys|kill yourself|go die|hope you die)\b/i,
  /\b(idiot|moron|imbecile|retard|retarded|scumbag|douchebag|piece of (shit|trash|garbage))\b/i,
  /\b(i('| )?ll (kill|hurt|beat) you|you('| )?re (dead|finished))\b/i,
  /\b(rape|raping)\b/i,
];

const SPAM_PATTERNS: RegExp[] = [
  /(https?:\/\/|www\.)\S+/i,
  /\b(free\s+(money|bet|coins)|click here|whatsapp\s*\+?\d|dm me|subscribe to my)\b/i,
];

export function sanitizeChatText(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function ruleCheck(text: string): ModerationResult | null {
  if (/(.)\1{14,}/.test(text)) return { allowed: false, reason: 'spam', source: 'rule' };
  for (const re of ABUSIVE_PATTERNS) {
    if (re.test(text)) return { allowed: false, reason: 'abusive language', source: 'rule' };
  }
  for (const re of SPAM_PATTERNS) {
    if (re.test(text)) return { allowed: false, reason: 'spam or links are not allowed', source: 'rule' };
  }
  return null;
}

/**
 * Moderate a fan message. Rules run first; the AI check is a second layer with a
 * short timeout. If the AI is unavailable the message is allowed (fail-safe for
 * availability) after passing the local rules, so chat keeps working.
 */
export async function moderateMessage(text: string): Promise<ModerationResult> {
  const ruled = ruleCheck(text);
  if (ruled) return ruled;

  const raw = await tryGenerate({
    system:
      'You are a chat moderator for a cricket fan chat. Classify the message as SAFE or UNSAFE. UNSAFE means abuse, harassment, hate speech, sexual content, threats, or spam. Reply with exactly one word: SAFE or UNSAFE.',
    prompt: `Message: ${JSON.stringify(text)}`,
    maxTokens: 4,
    temperature: 0,
    timeoutMs: 2500,
  });
  if (raw == null) return { allowed: true, source: 'fallback' };
  const verdict = raw.trim().toUpperCase();
  if (verdict.startsWith('UNSAFE')) return { allowed: false, reason: 'flagged by AI moderation', source: 'ai' };
  return { allowed: true, source: 'ai' };
}
