/** Shared by planning, deterministic analysis and the classic skill dispatcher. */
export const requestsR = (text: string) =>
  /\b(?:(?:using|with|in|use|run)\s+r|r\s+analysis)\b/i.test(text);
