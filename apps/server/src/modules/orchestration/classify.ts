import { webQuery } from "../../../../vscode/research.cjs";
import { localIntent } from "../skills/local";
import { estimateTokens } from "../reasoning";

export const patterns = {
  review:
    /code review|review (?:this |the |my )?(?:code|pr\b|patch|diff|pull request)|راجع الكود/i,
  debugging:
    /debug|exception|stack trace|segfault|race condition|crash|broken|not working|fix (?:the |this )?(?:bug|error)|مش شغال|اصلح الخطأ/i,
  database:
    /^lookup "|\bsql(?:ite)?\b|postgres|mysql|database|query the |قاعدة البيانات/i,
  statistics:
    /regression|statistic|anova|t-test|correlation|hypothesis|confidence interval|bayesian|انحدار|إحصا/i,
  forecast: /forecast|predict|time series|توقع/i,
  optimization:
    /optimi[sz]|minimi[sz]|maximi[sz]|reduce latency|linear program|تحسين الأداء/i,
  contract:
    /contracts?|lease agreement|indemnity|termination clause|nda\b|عقد|بنود/i,
  spreadsheet:
    /excel|xlsx|spreadsheet|workbook|pivot table|\.?csv\b|جدول بيانات|اكسل/i,
  document:
    /documents?|pdf|report file|attachments?|contracts?|docx|extract.*(?:fields|rates)|المستند|الملف المرفق/i,
  knowledge:
    /knowledge base|internal (?:docs|policy|wiki)|search (?:my|our) docs|handbook|قاعدة المعرفة/i,
  correction:
    /actually (?:i|my)|correct (?:my|your)|update (?:your )?memory|forget (?:that|my)|i meant|instead of|صحح|قصدي/i,
  memory:
    /remember|recall|my (?:name|preferences?|favorite|favourite)|what do you know about me|memory|فاكر|افتكر|اسمي/i,
  verification:
    /fact.check|verify|check (?:if|whether)|is it true|discrepanc|validate|تحقق|اتأكد/i,
  current:
    /\b(latest|current (?:news|events|price|rate|weather)|today.s|right now|weather|headlines|live score|recent news)\b|أخبار اليوم|الطقس/i,
  research:
    /search (?:the )?(?:web|internet|online)|web search|look .*up online|online sources|research|find sources|cite sources|ابحث|دور على النت/i,
  browser:
    /browser|click (?:on |the )?|open (?:a |the )?(?:site|website|page|https:)|fill (?:out )?(?:the |this )?form|المتصفح/i,
  file: /rename|move (?:my|the|this)|delete (?:my|the|this)|list files|find (?:my|the) file|folder|directory|ملفاتي|غير اسم/i,
  desktop:
    /my (?:pc|computer|desktop)|desktop|launch (?:the |an )?|open (?:notepad|calculator)|جهازي/i,
  automation:
    /automat|workflow|schedule|remind me|every (?:day|week|monday)|recurring|كل يوم/i,
  image:
    /\b(?:images?|screenshots?|photos?|pictures?)\b|\bocr\b|scanned|صورة|الصورة/i,
  audio: /audio|transcrib|recording|speech|voice note|التسجيل|صوت/i,
  translation:
    /translate|translation|into (?:french|spanish|english|arabic)|ترجم/i,
  writing: /poem|story|fiction|lyrics|haiku|creative|novel|joke|قصة|قصيدة/i,
  communication:
    /email|e-mail|memo\b|executive summary|cover letter|professional|proposal|رسالة|ملخص تنفيذي/i,
  coding:
    /\b(code|coding|implement|programming|javascript|typescript|python|react|api|function|algorithm|git|software|refactor|rust|html|css)\b|build (?:a|an|the|me)|برمج|الكود/i,
  science:
    /physics|chemistry|gravity|photosynthesis|quantum|molecule|biology|planet|electron|scientific|الجاذبية/i,
  logic:
    /logic|deduc|infer\b|puzzle|riddle|syllogism|contradict|if all |prove|منطق|استنتج/i,
  math: /\d\s*[-+*/×÷%^]|\b(calculate|compute|algebra|equation|integral|derivative|probability|arithmetic|theorem|sum of|percent|multiply|divide)\b|احسب|معادلة/i,
  analysis:
    /analy[sz]|analysis|dataset|compare|discrepanc|outliers?|trends?|totals?|average|قارن|حلل/i,
  planning: /\bplan\b|roadmap|milestones|step.by.step|stages?|then |خطة|بعدين/i,
  business:
    /business|market|revenue|profit|sales|pricing|swot|competitor|roi\b|payment rates|مبيعات/i,
  education:
    /teach|lesson|tutor|quiz|for beginners|explain like|homework|علمني|اشرح/i,
  egyptian:
    /مصري|ازاي|إزاي|عايز|عاوز|اللي فاتت|كده|دلوقتي|بتاع|مش |إيه|ايه|egyptian arabic/i,
  arabic: /[\u0621-\u064a]|arabic/i,
  conversation:
    /^(?:hi|hello|hey|thanks|good (?:morning|night)|مرحبا|أهلا)[\s!?.]*$/i,
};
export type Intent = keyof typeof patterns;
export const intents = Object.keys(patterns) as Intent[];
export function arithmetic(text: string) {
  return localIntent(
    text
      .trim()
      .replace(/^(?:can you |could you |please |احسب\s+|what does )/i, "")
      .replace(/\s+(?:equal|come to)\??$/i, "")
      .replace(/([٠-٩])/g, (d) => String(d.charCodeAt(0) - 1632)),
  );
}
export function classify(
  text: string,
  prior: string[] = [],
  contextTokens = 0,
  hint?: Intent,
) {
  const explicit = intents.filter((i) => patterns[i].test(text));
  if (webQuery(text) && !explicit.includes("research")) explicit.push("research");
  const follow =
    /\b(same|that|them|it|those|last year|other assumption|second issue|continue|again|previous|earlier)\b|قارنهم|اللي فاتت|نفس|تاني/i.test(
      text,
    );
  const labels = new Set(explicit);
  const local = arithmetic(text);
  if (local?.id === "calculate") labels.add("math");
  if (labels.has("egyptian")) labels.add("arabic");
  if (labels.has("contract")) labels.add("document");
  if (labels.has("correction")) labels.add("memory");
  if (labels.has("current") && !local) labels.add("research");
  if (labels.has("spreadsheet") && labels.has("verification"))
    labels.add("math");
  if (follow)
    for (const line of prior.slice(-3).reverse()) {
      const refs = intents.filter(
        (i) => i !== "conversation" && patterns[i].test(line),
      );
      if (refs.length) {
        refs.forEach((i) => labels.add(i));
        break;
      }
    }
  const ambiguous = !labels.size && !local;
  if (ambiguous && hint) labels.add(hint);
  if (!labels.size) labels.add("conversation");
  const has = (i: Intent) => labels.has(i);
  const capabilities = [...labels] as string[];
  if (/extract|fields|payment rates|استخرج/i.test(text))
    capabilities.push("structured extraction");
  if (has("math") && has("verification"))
    capabilities.push("numeric verification");
  const dependencies = (
    text.match(/\b(then|after|before|against|and|using)\b|بعدين/gi) ?? []
  ).length;
  const tools = [
    "spreadsheet",
    "document",
    "research",
    "database",
    "math",
    "audio",
    "image",
    "automation",
  ].filter((i) => has(i as Intent)).length;
  const risk =
    /medical|legal|financial|tax |delete|production|diagnos|contract/i.test(
      text,
    );
  const long = contextTokens + estimateTokens(text) > 3500;
  const extended =
    /comprehensive|end.to.end|entire (?:app|project)|full.stack|in the background|overnight|multi.stage/i.test(
      text,
    );
  const advanced =
    /complex debugg|prove|theorem|integral|architectur|multiple sources|race condition|segfault|multi.document|all (?:the )?contracts/i.test(
      text,
    );
  let level =
    local?.id === "time" ||
    patterns.conversation.test(text) ||
    has("memory") ||
    has("file") ||
    has("translation")
      ? 1
      : 2;
  if (
    !local &&
    ([
      "logic",
      "coding",
      "debugging",
      "review",
      "analysis",
      "database",
      "planning",
      "optimization",
      "spreadsheet",
    ].some((i) => has(i as Intent)) ||
      dependencies >= 2 ||
      tools >= 2 ||
      risk ||
      (long && ambiguous))
  )
    level = 3;
  if (
    !local &&
    (advanced ||
      has("statistics") ||
      (has("debugging") && dependencies > 0) ||
      tools >= 3 ||
      (long && level >= 3) ||
      (risk && has("verification")))
  )
    level = 4;
  if (
    extended ||
    (tools >= 3 && dependencies >= 2) ||
    (capabilities.length >= 6 && dependencies >= 2)
  )
    level = 5;
  return {
    strict: /\b(only|exactly|strict|json|verbatim)\b/i.test(text),
    category: [...labels][0]!,
    labels: [...labels],
    explicit,
    capabilities,
    level,
    ambiguous,
    follow,
    dependencies,
    tools,
    risk,
    long,
    verification:
      has("verification") ||
      risk ||
      has("math") ||
      has("coding") ||
      has("research"),
    confidence: ambiguous ? "low" : follow ? "contextual" : "rule",
  };
}
export type Task = ReturnType<typeof classify>;
