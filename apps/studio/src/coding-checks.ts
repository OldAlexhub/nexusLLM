/** Short, deterministic probes of program tracing and constrained repairs.
 * Answers are compared as data. Never run code returned by a candidate.
 */
export const codingSuite = "Nexus coding checks v1";
export const codingCases = [
  {
    prompt:
      "A React click starts with count = 4. In the same event the handler calls setCount(count+1); setCount(v => v*3); setCount(count-2); setCount(v => v+7). What is count after React processes this batch? Reply with just the integer.",
    rule: "number",
    expected: "9",
  },
  {
    prompt:
      "TypeScript: src/format.ts has only a named export formatPrice. In src/view.ts, replace the broken default import with a named import aliased to price. Fill in import { A as B } from 'C';. Reply only with JSON [A,B,C] as strings. Use a relative path and omit the file extension.",
    rule: "json",
    expected: '["formatPrice","price","./format"]',
  },
  {
    prompt:
      "Fix the Python comprehension [x*x for x in xs if x % 2]. It must keep nonzero even integers only, including negatives. Replace the condition with x A 0 and x % B C 0. Reply only with JSON [A,B,C] using operator strings and a positive integer divisor.",
    rule: "json",
    expected: '["!=",2,"=="]',
  },
  {
    prompt:
      "SQL events(user_id, cost) contains (1,5), (1,NULL), (1,8), (2,0), (2,9), (3,6), (3,6), (3,2), (4,12). What number is returned by SELECT SUM(s) FROM (SELECT user_id, SUM(cost) AS s FROM events GROUP BY user_id HAVING COUNT(cost) >= 2 AND SUM(cost) > 10) AS a? Return only the integer.",
    rule: "number",
    expected: "27",
  },
  {
    prompt:
      "What does this JavaScript log? const a=[]; setTimeout(()=>console.log(JSON.stringify(a)),0); Promise.resolve().then(()=>{a.push('p');queueMicrotask(()=>a.push('q'))}).then(()=>a.push('t')); queueMicrotask(()=>a.push('m')); a.push('s'); Return only the JSON array.",
    rule: "json",
    expected: '["s","p","m","q","t"]',
  },
  {
    prompt:
      "Fix this binary search for the FIRST index whose value is greater than or equal to x, returning the length when no match exists. const lower=(a,x)=>{let l=0,r=a.length;while(l<r){const m=(l+r)>>>1;if(a[m] OP x) l=m+K;else r=m;}return l;}; Reply only with the JSON array [OP,K] using one comparison operator string and one integer.",
    rule: "json",
    expected: '["<",1]',
  },
  {
    prompt:
      "In a CSV export each row is [contentId,views]. Rows are [[1,15],[2,12],[3,6],[3,10],[2,4],[4,2],[4,20]]. Sum views by id. Return the top three as JSON pairs [id,total] sorted by descending total, then ascending numeric id. Reply with the JSON array only.",
    rule: "json",
    expected: "[[4,22],[2,16],[3,16]]",
  },
  {
    prompt:
      "A cache holds two keys. On each access it inserts a missing key, makes the accessed key most recent, and evicts the least recently used key if over capacity. Start empty. Access keys A, B, A, C, A, B, D, B. Return only the JSON array of evicted keys in order.",
    rule: "json",
    expected: '["B","C","A"]',
  },
] as const;
export function matchesCodingSuite(s: {
  name: string;
  cases: readonly { prompt: string; rule: string; expected: string }[];
}) {
  return (
    s.name === codingSuite &&
    s.cases.length === codingCases.length &&
    codingCases.every(
      (c, i) =>
        c.prompt === s.cases[i]?.prompt &&
        c.rule === s.cases[i]?.rule &&
        c.expected === s.cases[i]?.expected,
    )
  );
}
