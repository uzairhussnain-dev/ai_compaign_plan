// Strategy rules shared by WF-02 (AI output and template output are checked the same way).
// contentIssues: honest-marketing checks (no invented statistics, clients, testimonials,
// guarantees or awards). validateStrategy: shape + IDs from brand.json + calendar rules.
const STRATEGY_FORMATS = ['feed_post', 'carousel', 'story', 'reel'];
const STRATEGY_GOALS = ['awareness', 'engagement', 'profile_visits', 'follows'];
const BANNED_CLAIMS = [
  [/\d+(\.\d+)?\s*%/, 'a percentage (statistics are not allowed)'],
  [/\b\d+(\.\d+)?\s*x\b/i, 'a multiplier like "10x"'],
  [/\bguarantee(d|s)?\b/i, 'a guarantee'],
  [/\btestimonials?\b/i, 'a testimonial'],
  [/\bcase stud(y|ies)\b/i, 'a case study'],
  [/\b(our|happy|satisfied) (clients|customers)\b/i, 'a claim about clients'],
  [/\b(clients|customers) (say|said|love|trust)\b/i, 'a claim about clients'],
  [/\bproven\b/i, 'an unproven claim ("proven")'],
  [/\b(increase|boost|double|triple)\w* (your )?(sales|revenue|profits?)\b/i, 'a sales/revenue promise'],
  [/\bsave (up to )?(rs\.?|pkr)?\s*\d/i, 'a specific savings figure'],
  [/\b(award|certified|certification|#1|number one)\b/i, 'an award or certification claim'],
  [/\b\d+\+? years of experience\b/i, 'a years-of-experience claim'],
];

function contentIssues(text, where) {
  const out = [];
  for (const [re, label] of BANNED_CLAIMS) if (re.test(String(text))) out.push(`${where}: contains ${label}`);
  return out;
}

function validateStrategy(s, brand, durationDays) {
  const errors = [];
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const str = (v, min, max) => typeof v === 'string' && v.trim().length >= min && v.trim().length <= max;
  const strArray = (v, min, max) => Array.isArray(v) && v.length >= min && v.length <= max && v.every((x) => str(x, 2, 300));
  const serviceIds = new Set(brand.services.map((x) => x.id));
  const segmentIds = new Set(brand.audience_segments.map((x) => x.id));
  if (!isObj(s)) return ['strategy is not an object'];

  if (!str(s.positioning_statement, 20, 400)) errors.push('positioning_statement must be 20-400 characters');
  else errors.push(...contentIssues(s.positioning_statement, 'positioning_statement'));
  if (!strArray(s.key_messages, 3, 5)) errors.push('key_messages must be 3-5 short texts');
  else s.key_messages.forEach((m, i) => errors.push(...contentIssues(m, `key_messages[${i}]`)));

  const pillars = Array.isArray(s.content_pillars) ? s.content_pillars : [];
  if (pillars.length < 3 || pillars.length > 5) errors.push('content_pillars must have 3-5 entries');
  pillars.forEach((p, i) => {
    if (!isObj(p) || !str(p.name, 2, 40) || !str(p.purpose, 5, 200)) errors.push(`content_pillars[${i}] needs name (2-40) and purpose (5-200)`);
    else errors.push(...contentIssues(`${p.name} ${p.purpose}`, `content_pillars[${i}]`));
  });
  const pillarNames = new Set(pillars.filter(isObj).map((p) => p.name));
  if (pillarNames.size !== pillars.length) errors.push('content_pillars names must be unique');

  const personas = Array.isArray(s.personas) ? s.personas : [];
  if (personas.length < 3 || personas.length > 4) errors.push('personas must have 3-4 entries');
  personas.forEach((p, i) => {
    const w = `personas[${i}]`;
    if (!isObj(p)) return errors.push(`${w} is not an object`);
    if (!str(p.name, 3, 60)) errors.push(`${w}.name must be 3-60 characters`);
    if (!segmentIds.has(p.segment_id)) errors.push(`${w}.segment_id "${p.segment_id}" is not in brand.json`);
    if (!str(p.description, 10, 300)) errors.push(`${w}.description must be 10-300 characters`);
    if (!strArray(p.pain_points, 2, 6)) errors.push(`${w}.pain_points must have 2-6 items`);
    if (!strArray(p.goals, 1, 5)) errors.push(`${w}.goals must have 1-5 items`);
    if (p.objections !== undefined && p.objections !== null && !strArray(p.objections, 0, 6)) errors.push(`${w}.objections must be a list of texts`);
    if (!Array.isArray(p.relevant_services) || p.relevant_services.length < 1 || !p.relevant_services.every((x) => serviceIds.has(x))) {
      errors.push(`${w}.relevant_services must list service IDs from brand.json`);
    }
    errors.push(...contentIssues([p.name, p.description, ...(p.pain_points || []), ...(p.goals || []), ...(p.objections || [])].join(' | '), w));
  });

  const days = Array.isArray(s.calendar) ? s.calendar : [];
  const dayNumbers = days.map((d) => (isObj(d) ? d.day : null));
  const expectedDays = Array.from({ length: durationDays }, (_, i) => i + 1);
  if (JSON.stringify([...dayNumbers].sort((a, b) => a - b)) !== JSON.stringify(expectedDays)) errors.push(`calendar must have exactly days ${expectedDays.join(', ')}`);
  const formats = new Set();
  days.forEach((d) => {
    if (!isObj(d)) return;
    const items = Array.isArray(d.items) ? d.items : [];
    if (items.length < 1 || items.length > 3) errors.push(`calendar day ${d.day} must have 1-3 items`);
    const times = new Set();
    items.forEach((it, j) => {
      const w = `calendar day ${d.day} item ${j + 1}`;
      if (!isObj(it)) return errors.push(`${w} is not an object`);
      if (!STRATEGY_FORMATS.includes(it.format)) errors.push(`${w}: format must be one of ${STRATEGY_FORMATS.join(', ')}`);
      else formats.add(it.format);
      if (!pillarNames.has(it.pillar)) errors.push(`${w}: pillar "${it.pillar}" is not one of the content pillars`);
      if (!serviceIds.has(it.service_id)) errors.push(`${w}: service_id "${it.service_id}" is not in brand.json`);
      if (it.persona_ref !== null && it.persona_ref !== undefined && !(Number.isInteger(it.persona_ref) && it.persona_ref >= 1 && it.persona_ref <= personas.length)) {
        errors.push(`${w}: persona_ref must be 1-${personas.length} or null`);
      }
      if (!str(it.topic, 5, 160)) errors.push(`${w}: topic must be 5-160 characters`);
      else errors.push(...contentIssues(it.topic, w));
      if (!STRATEGY_GOALS.includes(it.goal)) errors.push(`${w}: goal must be one of ${STRATEGY_GOALS.join(', ')}`);
      if (typeof it.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(it.time)) errors.push(`${w}: time must be HH:MM (24h, Asia/Karachi)`);
      else if (times.has(it.time)) errors.push(`${w}: two items on day ${d.day} share the time ${it.time}`);
      else times.add(it.time);
    });
  });
  for (const f of ['carousel', 'reel', 'story']) if (!formats.has(f)) errors.push(`calendar needs at least one ${f}`);
  return errors;
}
