export interface Estimate {
  requests: [number, number]
  minutes: [number, number]
}

/** Measured averages: a keyword needs 1–2.5 pages per village; a full scan runs 80 queries up to its depth limit. */
export function estimate(villages: number, keywords: number, maxQueries: number, rate: number): Estimate {
  const requests: [number, number] = keywords
    ? [villages * keywords, villages * keywords * 2.5]
    : [villages * 80, villages * maxQueries * 1.7]
  return { requests, minutes: [requests[0] / rate / 60, requests[1] / rate / 60] }
}

export function parseKeywords(text: string): string[] {
  const seen = new Set<string>()
  for (const part of text.split(/[,;\n]/)) {
    const k = part.trim().replace(/\s+/g, ' ').toLowerCase()
    if (k) seen.add(k)
  }
  return [...seen]
}
