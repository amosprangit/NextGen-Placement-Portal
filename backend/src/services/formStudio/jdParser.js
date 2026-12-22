const { KNOWN_SKILLS, CASE_SENSITIVE_SKILLS } = require('./constants');

const splitList = (s) => String(s || '').split(/[,\n;]/).map((x) => x.trim()).filter(Boolean);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Clean/validate a JD object (from the parser OR from the admin's edited form). */
const normalizeJd = (input = {}) => {
  const out = { ...input };
  for (const k of ['company', 'role', 'location', 'jobType', 'package', 'deadline', 'summary', 'emailNote']) {
    out[k] = String(out[k] ?? '').trim();
  }
  for (const k of ['batches', 'branches', 'skills', 'selectionProcess']) {
    let v = out[k] ?? [];
    if (typeof v === 'string') v = k === 'selectionProcess' ? v.split(/[,\n;>→]|->/) : splitList(v);
    out[k] = v.map((x) => String(x).trim()).filter(Boolean);
  }
  const cg = parseFloat(out.minCgpa);
  out.minCgpa = Number.isFinite(cg) ? cg : null;
  const bl = parseInt(out.maxBacklogs, 10);
  out.maxBacklogs = Number.isFinite(bl) ? bl : null;

  let extra = out.extraQuestions ?? [];
  if (typeof extra === 'string') {
    extra = extra.split('\n').map((l) => l.trim()).filter(Boolean)
      .map((l) => ({ title: l.replace(/\*+$/, '').trim(), required: l.endsWith('*') }));
  }
  out.extraQuestions = extra.filter((q) => q && q.title).map((q) => ({ title: String(q.title), required: !!q.required }));

  out.company = out.company || 'the Company';
  out.role = out.role || 'Open Position';
  return out;
};

const field = (text, labels) => {
  for (const label of labels) {
    const m = new RegExp(`^\\s*[-*•]?\\s*${label}\\s*[:\\-–]\\s*(.+)$`, 'im').exec(text);
    if (m) return m[1].trim();
  }
  return '';
};

const parseJdRules = (text) => {
  const jd = {
    company: field(text, ['company', 'organisation', 'organization', 'company name']),
    role: field(text, ['role', 'position', 'designation', 'job title', 'profile']),
    location: field(text, ['location', 'job location', 'work location']),
    jobType: field(text, ['job type', 'type', 'employment type']),
    package: field(text, ['package', 'ctc', 'salary', 'stipend', 'compensation']),
    deadline: field(text, ['last date', 'deadline', 'apply by', 'registration deadline']),
    summary: field(text, ['summary', 'about the role', 'overview']),
  };

  let m = /(\d(?:\.\d+)?)\s*(?:\+|and above|or above)?\s*(?:cgpa|cpi|gpa)/i.exec(text) ||
          /(?:cgpa|cpi|gpa)\D{0,25}(\d(?:\.\d+)?)/i.exec(text);
  jd.minCgpa = m ? parseFloat(m[1]) : null;

  m = /(?:batch|passing out|graduat\w+)\D{0,25}((?:20\d\d)(?:\s*[,/&-]\s*20\d\d)*)/i.exec(text);
  jd.batches = m ? m[1].match(/20\d\d/g) || [] : [];

  jd.branches = splitList(field(text, ['branches', 'eligible branches', 'branch']));

  m = /(\d+)\s*(?:active\s*)?backlogs?/i.exec(text) || /backlogs?[^\n\d]{0,25}(\d+)/i.exec(text);
  jd.maxBacklogs = m ? parseInt(m[1], 10) : null;
  if (/no\s+(?:active\s+)?backlogs?/i.test(text)) jd.maxBacklogs = 0;

  const low = text.toLowerCase();
  jd.skills = KNOWN_SKILLS.filter((s) => {
    const body = escapeRe(CASE_SENSITIVE_SKILLS.has(s) ? s : s.toLowerCase());
    const re = new RegExp(`(?<![A-Za-z])${body}(?![A-Za-z])`);
    return re.test(CASE_SENSITIVE_SKILLS.has(s) ? text : low);
  });
  jd.selectionProcess = field(text, ['selection process', 'rounds', 'hiring process', 'process']);
  return jd;
};

const JD_SCHEMA_PROMPT = `You extract structured data from a campus-placement Job Description.
Return ONLY valid JSON (no markdown) with exactly these keys:
{"company": str, "role": str, "location": str, "jobType": str, "package": str,
 "minCgpa": number|null, "batches": [str], "branches": [str],
 "maxBacklogs": number|null, "skills": [str], "selectionProcess": [str],
 "deadline": str, "summary": str}
Use "" / [] / null when the JD does not say. "summary" is max 2 sentences.
Do not invent facts.`;

const parseJdWithClaude = async (text, { apiKey, model }, fetchImpl = fetch) => {
  const key = apiKey || process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  try {
    const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: model || 'claude-sonnet-5-5',
        max_tokens: 1500,
        system: JD_SCHEMA_PROMPT,
        messages: [{ role: 'user', content: text }],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    let raw = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    raw = raw.trim().replace(/^```(?:json)?/m, '').replace(/```$/m, '').trim();
    return JSON.parse(raw);
  } catch {
    return null; // fall back to the rule-based parser
  }
};

const parseJd = async (text, aiOptions, fetchImpl) => {
  const viaClaude = await parseJdWithClaude(text, aiOptions || {}, fetchImpl);
  if (viaClaude) return { jd: normalizeJd(viaClaude), engine: 'Claude' };
  return { jd: normalizeJd(parseJdRules(text)), engine: 'rule-based parser' };
};

module.exports = { normalizeJd, parseJdRules, parseJd, parseJdWithClaude, splitList };
