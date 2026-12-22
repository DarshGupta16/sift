/**
 * Strict E-Prime + ASD-STE100 Controlled Natural Language (CNL) rules
 * for Scout Instructions and Watchlist Rule instructions.
 */
export const CNL_SYSTEM_INVARIANT = [
  "Write instructions using strict E-Prime and ASD-STE100.",
  "Use zero forms of 'to be' (never write: am, is, are, was, were, be, being, been).",
  "Use active voice, short single-clause statements, and concrete observable terms.",
  "State an observable condition the post must satisfy (for example: 'The post presents original benchmarks, source code, or mechanical explanations.').",
].join(" ");

const TO_BE_VERB_PATTERN = /\b(am|is|are|was|were|be|being|been)\b/gi;
const TO_BE_CONTRACTION_PATTERN =
  /\b(i['’]m|you['’]re|we['’]re|they['’]re|it['’]s|that['’]s|there['’]s|here['’]s|who['’]s|what['’]s|he['’]s|she['’]s|isn['’]t|aren['’]t|wasn['’]t|weren['’]t|ain['’]t)\b/gi;

export interface CnlCheckResult {
  valid: boolean;
  violations: string[];
}

/**
 * Checks instruction text for E-Prime "to be" violations.
 */
export function checkCnlViolations(text: string): CnlCheckResult {
  const found = new Set<string>();

  for (const match of text.matchAll(TO_BE_VERB_PATTERN)) {
    found.add(match[0].toLowerCase());
  }
  for (const match of text.matchAll(TO_BE_CONTRACTION_PATTERN)) {
    found.add(match[0].toLowerCase());
  }

  return {
    valid: found.size === 0,
    violations: [...found],
  };
}
