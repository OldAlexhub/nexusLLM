export function webQuery(
  raw: string,
): { query: string; explicit: boolean } | undefined;
export function organization(
  raw: string,
  previous?: string,
):
  | {
      text: string;
      sources: Array<{ title: string; url: string; excerpt: string }>;
    }
  | undefined;
export function declinesWeb(text: string): boolean;
