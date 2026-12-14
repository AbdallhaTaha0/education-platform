/** Lightweight bilingual typo suggestion helper for catalog zero-results states. */

function normalizeText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

/** Returns the closest matching candidate string for a mistyped query, or null. */
export function findClosestCourseSuggestion(query: string, candidates: string[]): string | null {
  const normQuery = normalizeText(query);
  if (normQuery.length < 3) return null;

  const maxDist = Math.max(1, Math.min(3, Math.floor(normQuery.length / 3)));
  let bestCandidate: string | null = null;
  let bestScore = Infinity;

  const seen = new Set<string>();
  for (const raw of candidates) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const normCand = normalizeText(trimmed);
    if (!normCand || seen.has(normCand)) continue;
    seen.add(normCand);

    if (normCand === normQuery) {
      if (trimmed.toLowerCase() !== query.trim().toLowerCase()) {
        return trimmed;
      }
      continue;
    }

    const fullDist = editDistance(normQuery, normCand);
    let candidateScore = fullDist <= maxDist ? fullDist : Infinity;

    if (candidateScore > 1 && normCand.includes(' ')) {
      for (const word of normCand.split(' ')) {
        if (word.length < 3) continue;
        const wordDist = editDistance(normQuery, word);
        if (wordDist <= maxDist && wordDist < candidateScore) {
          candidateScore = wordDist;
        }
      }
    }

    if (candidateScore < bestScore) {
      bestScore = candidateScore;
      bestCandidate = trimmed;
    }
  }

  return bestScore <= maxDist ? bestCandidate : null;
}
