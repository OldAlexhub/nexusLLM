export function webQuery(
  raw: string,
): { query: string; explicit: boolean; person?: boolean } | undefined;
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
export const publicFounder: Readonly<{
  name: string;
  company: string;
  url: string;
}>;
export function developer(raw: string): string | undefined;
export function reference(query: string): string | undefined;
export function priorPublicSubject(
  query: string,
  turns: Array<{ prompt: string; answer: string }>,
): { name: string; company?: string } | undefined;
export function publicFollowup(
  prompt: string,
  turns: Array<{ prompt: string; answer: string; skill?: string }>,
): string | undefined;
