export function retrySeconds(updatedAt: number, hint: number | undefined, now: number): number {
  if (hint === undefined || !Number.isFinite(hint) || hint <= 0 || !Number.isFinite(updatedAt) || !Number.isFinite(now)) return 0;
  return Math.max(0, Math.ceil((updatedAt + hint - now) / 1000));
}
