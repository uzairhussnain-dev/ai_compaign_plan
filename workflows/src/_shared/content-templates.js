// Deterministic template content for WF-03: service x pillar text blocks combined with the
// calendar slot (topic, format). Used when AI is off, a call fails, or its output is rejected.
// Examples are hypothetical; no statistics, clients, prices or guarantees.
const SERVICE_COPY = {
  svc_ai_chatbot: {
    label: 'AI chatbots',
    intro: 'An AI chatbot answers common customer questions on your website or messaging channel, and passes the rest to a person.',
    tags: ['#AIChatbot', '#CustomerSupport'],
    education: [
      ['It answers repeat questions', 'Questions with one clear answer, such as prices or timings, are a good fit.'],
      ['It works after hours', 'A customer who writes late at night still gets a first reply.'],
      ['It cannot do everything', 'Complaints and special requests still need a person. A good setup hands them over.'],
    ],
    tips: [
      ['List your repeat questions', 'Write down the questions customers ask you most this week.'],
      ['Write short, clear answers', 'Use the same words you would use with a customer in your shop.'],
      ['Decide when a person steps in', 'Choose which topics should always go to you or your team.'],
    ],
    use_cases: [
      ['A customer asks a question', 'For example, a parent asks an academy about class timings.'],
      ['The chatbot gives the saved answer', 'It replies with the timings the academy has already written down.'],
      ['A person takes over when needed', 'If the parent wants to discuss something else, the chat goes to the staff.'],
    ],
    myths: [
      ['"It is only for big companies"', 'A small shop with the same few questions every day can use one too.'],
      ['"It replaces my staff"', 'It handles repeat questions. People still handle the conversations that matter.'],
      ['"It is never wrong"', 'It can make mistakes, so check its answers and keep them up to date.'],
    ],
  },
  svc_whatsapp: {
    label: 'WhatsApp automation',
    intro: 'WhatsApp Business automation sends greetings, answers common questions and shares updates, so fewer messages wait for you.',
    tags: ['#WhatsAppBusiness', '#WhatsAppAutomation'],
    education: [
      ['Greetings go out by themselves', 'New customers get a welcome message as soon as they write.'],
      ['Updates need less typing', 'Order or booking updates can be sent from your existing records.'],
      ['You stay in control', 'You decide what is automatic and what you answer yourself.'],
    ],
    tips: [
      ['The welcome reply', 'Greet new customers and tell them when they can expect an answer.'],
      ['The common-question reply', 'Save one clear answer about price, timing or delivery.'],
      ['The away reply', 'Let people know you are closed and when you will be back.'],
    ],
    use_cases: [
      ['A buyer sends a message', 'For example, someone asks an online store about their order.'],
      ['The order record is checked', 'The automation looks up the order status the store has saved.'],
      ['The buyer gets an update', 'A short message goes back, and the store owner can still join the chat.'],
    ],
    myths: [
      ['"Quick replies are automation"', 'With quick replies you still tap send. Automation sends the message for you.'],
      ['"It will sound robotic"', 'You write the messages, so they can sound like you.'],
      ['"Everything must be automatic"', 'Start with one message. Keep personal chats personal.'],
    ],
  },
  svc_lead_mgmt: {
    label: 'Lead management',
    intro: 'Automated lead management collects enquiries from forms, ads and chats in one place and reminds you to follow up.',
    tags: ['#LeadManagement', '#FollowUp'],
    education: [
      ['One list for every enquiry', 'Messages, forms and calls end up in the same place.'],
      ['Reminders to follow up', 'You see who is still waiting for an answer.'],
      ['It does not sell for you', 'It keeps things organised. The conversation is still yours.'],
    ],
    tips: [
      ['Pick one place for leads', 'A simple sheet is enough to begin with.'],
      ['Save the same details each time', 'Name, contact, what they asked and the date.'],
      ['Set a follow-up day', 'Add a reminder for each enquiry, so nobody is forgotten.'],
    ],
    use_cases: [
      ['Enquiries arrive everywhere', 'For example, a startup gets questions by Instagram, e-mail and phone.'],
      ['Some get lost', 'A message is read on a busy day and never answered.'],
      ['One list brings them together', 'Each enquiry is added to a single list with a follow-up date.'],
    ],
    myths: [
      ['"I can remember everyone"', 'That works on quiet days. A list also works on busy ones.'],
      ['"I need expensive software"', 'You can begin with a simple sheet and add tools later.'],
      ['"Follow-ups annoy people"', 'One polite, useful reminder is part of good service.'],
    ],
  },
  svc_n8n_workflows: {
    label: 'Workflow automation',
    intro: 'Workflow automation with n8n connects the tools you already use, so repeat steps such as data entry can run by themselves.',
    tags: ['#WorkflowAutomation', '#n8n'],
    education: [
      ['A trigger starts it', 'Something happens, such as a new form or a new order.'],
      ['The steps run in order', 'Data is copied, a message is sent or a sheet is updated.'],
      ['You check the result', 'Good workflows report problems, so a person can fix them.'],
    ],
    tips: [
      ['Find one repeat task', 'Look for something you copy and paste every day.'],
      ['Write down each step', 'If you can describe it clearly, it may be possible to automate it.'],
      ['Test with sample data first', 'Try it safely before using it with real customers.'],
    ],
    use_cases: [
      ['An enquiry form is filled in', 'For example, a parent asks an academy about admission.'],
      ['A new row appears in a sheet', 'The name, class and contact are added without copying by hand.'],
      ['The office gets a reminder', 'Someone on the team is told to call back.'],
    ],
    myths: [
      ['"I need to be a programmer"', 'Many steps are set up visually, though some need technical help.'],
      ['"I must change all my tools"', 'It usually connects the tools you already have.'],
      ['"Set it up once and forget it"', 'Tools change, so workflows need a check from time to time.'],
    ],
  },
};
const RECAP_POINTS = [
  ['AI chatbots', 'Answer common questions and hand the rest to a person.'],
  ['WhatsApp automation', 'Send greetings, answers and updates with less typing.'],
  ['Lead management', 'Keep every enquiry in one list with a follow-up date.'],
  ['Workflow automation', 'Connect your tools so repeat steps run by themselves.'],
];
const FORMAT_CTA = { feed_post: 'Save this for later', carousel: 'Save this and share it', story: 'Reply with your answer', reel: 'Follow for more practical tips' };
const BASE_TAGS = ['#SmallBusinessPakistan', '#PakistaniStartups', '#BusinessAutomation'];

// Shorten at a word boundary, without a dangling separator.
function fitText(text, max) {
  const t = String(text).replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ') > max / 2 ? cut.lastIndexOf(' ') : max - 1).replace(/[\s,;:.\-]+$/, '')}…`;
}
function pillarKey(name) {
  const n = String(name || '').toLowerCase();
  if (/myth|faq|question|doubt/.test(n)) return 'myths';
  if (/tip|how|step|practical/.test(n)) return 'tips';
  if (/use case|example|scenario|stor/.test(n)) return 'use_cases';
  return 'education';
}

function buildTemplateContent(slot) {
  const copy = SERVICE_COPY[slot.service_id];
  if (!copy) throw new Error(`no template content for service "${slot.service_id}"`);
  const recap = /\brecap\b/i.test(slot.topic);
  const points = recap ? RECAP_POINTS : copy[pillarKey(slot.content_pillar)];
  const intro = recap ? 'This week we looked at four ways automation can take repeat work off a small business.' : copy.intro;
  const hook = fitText(slot.topic, 90);
  // Only a poll or question box invites a reply; other questions are answered in the text.
  const asks = slot.format === 'story' && /\?/.test(slot.topic) && /\b(poll|question box|quiz|do you|would you)\b/i.test(slot.topic);
  const cta = slot.format === 'story' && !asks ? 'Follow for practical tips' : FORMAT_CTA[slot.format];
  const closing = 'What works depends on your business, so start small and see what helps.';
  const list = points.map(([t, b]) => `• ${t}: ${b}`).join('\n');
  const storyText = asks || recap ? intro : `${intro}\n\n${points[0][1]}`;
  const caption = slot.format === 'story' ? `${hook}\n\n${storyText}\n\n${cta}.` : `${hook}\n\n${intro}\n\n${list}\n\n${closing}\n\n${cta}.`;
  const content = {
    hook,
    caption,
    cta,
    hashtags: [...BASE_TAGS, ...(recap ? ['#AIForBusiness', '#WhatsAppBusiness'] : copy.tags)],
    carousel_slides: null,
    reel_script: null,
    alt_text: fitText(`${{ feed_post: 'Graphic', carousel: 'Carousel', story: 'Story graphic', reel: 'Short video' }[slot.format]} about ${recap ? 'automation for small businesses' : copy.label}: ${hook}`, 300),
  };
  if (slot.format === 'carousel') {
    content.carousel_slides = [
      { title: fitText(slot.topic, 60), body: intro },
      ...points.map(([title, body]) => ({ title: fitText(title, 60), body })),
      { title: 'Start small', body: `${closing} ${cta}.` },
    ];
  }
  if (slot.format === 'reel') {
    const scenes = [
      { seconds: 4, on_screen_text: hook, voiceover: hook, visual: 'Title text over the animated workflow pattern' },
      ...points.map(([title, body]) => ({ seconds: 6, on_screen_text: title, voiceover: `${title}. ${body}`, visual: 'Text card with a simple icon; no people shown' })),
      { seconds: 4, on_screen_text: cta, voiceover: `${closing} ${cta}.`, visual: 'Closing card in the brand colours' },
    ];
    content.reel_script = { duration_seconds: scenes.reduce((n, s) => n + s.seconds, 0), scenes };
  }
  return content;
}
