// WF-02 | Build Template Strategy
// Deterministic strategy from brand.json services and segments: used when AI is off,
// when the Gemini call fails, or when its output fails validation. No API, no secrets.
// Examples are hypothetical; no statistics, clients, testimonials or guarantees.
const input = $input.first().json || {};
let reason = 'ai_disabled';
if (input.ok === false) reason = `ai_output_invalid: ${input.reason}`;
else if (input.error) reason = `ai_call_failed: ${typeof input.error === 'string' ? input.error : input.error.message || JSON.stringify(input.error)}`;
else if (input.use_ai === true) reason = 'ai_call_failed: no response';

const strategy = {
  positioning_statement:
    'Simple, practical explanations of how AI chatbots, WhatsApp Business automation, lead management and n8n workflows can take repetitive work off small businesses and startups in Pakistan.',
  key_messages: [
    'Automation handles the repetitive questions and tasks, so owners can focus on customers and growth.',
    'You can start small: one WhatsApp reply, one lead list, one connected tool.',
    'Every business is different; the right automation depends on how your business already works.',
    'We explain each tool in plain language before you decide anything.',
  ],
  content_pillars: [
    { name: 'Education', purpose: 'Explain what each automation is and what it can and cannot do, in plain language.' },
    { name: 'Practical Tips', purpose: 'Small, concrete steps a business owner can try this week.' },
    { name: 'Use Cases', purpose: 'Clearly hypothetical examples of how a Pakistani shop, clinic or academy could use automation.' },
    { name: 'Myths and FAQ', purpose: 'Answer common doubts honestly, including limits and when automation is not a good fit.' },
  ],
  personas: [
    {
      name: 'Busy shop owner',
      segment_id: 'seg_small_business',
      description: 'Runs a small clothing or electronics shop and answers customer questions on WhatsApp throughout the day.',
      pain_points: ['Answering the same price and stock questions again and again', 'Missing messages while serving customers in the shop'],
      goals: ['Reply to customers faster', 'Spend less time on the phone'],
      objections: ['Worried replies will feel robotic', 'Unsure whether it is affordable'],
      relevant_services: ['svc_whatsapp', 'svc_ai_chatbot'],
    },
    {
      name: 'Early-stage startup founder',
      segment_id: 'seg_startup',
      description: 'Leads a small team and handles sales, support and operations alongside building the product.',
      pain_points: ['Leads from different channels end up in different places', 'Manual copy-paste between tools takes hours each week'],
      goals: ['Keep every lead in one list with follow-ups', 'Connect existing tools without hiring a developer'],
      objections: ['Not sure which tasks are worth automating first'],
      relevant_services: ['svc_lead_mgmt', 'svc_n8n_workflows'],
    },
    {
      name: 'Online store owner',
      segment_id: 'seg_ecommerce',
      description: 'Sells through Instagram and a small website, and confirms orders and deliveries by WhatsApp.',
      pain_points: ['Order and delivery updates are sent by hand', 'Interested buyers are forgotten when it gets busy'],
      goals: ['Send order updates automatically', 'Follow up with interested buyers on time'],
      objections: ['Concerned about losing the personal touch with buyers'],
      relevant_services: ['svc_whatsapp', 'svc_lead_mgmt'],
    },
    {
      name: 'Academy administrator',
      segment_id: 'seg_education',
      description: 'Manages admissions and parent queries for a tuition academy or training institute.',
      pain_points: ['Parents ask the same fee and timing questions every day', 'Admission enquiries are tracked on paper or in chats'],
      goals: ['Answer common questions any time of day', 'Keep track of every admission enquiry'],
      objections: ['Staff may not be comfortable with new tools'],
      relevant_services: ['svc_ai_chatbot', 'svc_n8n_workflows'],
    },
  ],
  calendar: [
    { day: 1, items: [
      { format: 'carousel', pillar: 'Education', service_id: 'svc_ai_chatbot', persona_ref: 1, topic: 'What an AI chatbot can and cannot do for a small business', goal: 'awareness', time: '19:00' },
      { format: 'story', pillar: 'Education', service_id: 'svc_ai_chatbot', persona_ref: 1, topic: 'Quick poll: which customer question do you answer most often?', goal: 'engagement', time: '13:00' },
    ] },
    { day: 2, items: [
      { format: 'reel', pillar: 'Practical Tips', service_id: 'svc_whatsapp', persona_ref: 3, topic: 'Three WhatsApp Business replies you could automate this week', goal: 'engagement', time: '20:00' },
      { format: 'story', pillar: 'Myths and FAQ', service_id: 'svc_whatsapp', persona_ref: 3, topic: 'Quick replies vs. automation on WhatsApp: what is the difference?', goal: 'awareness', time: '13:00' },
    ] },
    { day: 3, items: [
      { format: 'carousel', pillar: 'Use Cases', service_id: 'svc_lead_mgmt', persona_ref: 2, topic: 'Where leads get lost: from Instagram DMs to one simple follow-up list (example)', goal: 'awareness', time: '19:00' },
      { format: 'story', pillar: 'Practical Tips', service_id: 'svc_lead_mgmt', persona_ref: 2, topic: 'Question box: which task would you automate first?', goal: 'engagement', time: '13:00' },
    ] },
    { day: 4, items: [
      { format: 'feed_post', pillar: 'Education', service_id: 'svc_n8n_workflows', persona_ref: 4, topic: 'Workflow automation explained: connecting the tools you already use', goal: 'profile_visits', time: '19:00' },
      { format: 'story', pillar: 'Use Cases', service_id: 'svc_n8n_workflows', persona_ref: 4, topic: 'Example: an admission enquiry that lands in a sheet and sends a reminder', goal: 'engagement', time: '13:00' },
    ] },
    { day: 5, items: [
      { format: 'reel', pillar: 'Myths and FAQ', service_id: 'svc_ai_chatbot', persona_ref: null, topic: 'Is automation only for big companies? An honest answer for small businesses', goal: 'follows', time: '20:00' },
      { format: 'story', pillar: 'Education', service_id: 'svc_whatsapp', persona_ref: null, topic: 'Recap of the week: four automations explained, follow for more practical tips', goal: 'follows', time: '13:00' },
    ] },
  ],
};
return [{ json: { ok: true, source: 'template_fallback', model: null, strategy, fallback_reason: reason } }];
