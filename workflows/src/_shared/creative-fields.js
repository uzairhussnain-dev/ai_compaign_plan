// Maps one generated_content row to the design templates in templates/manifest.json.
// Returns [{ asset_id, asset_type, template_id, fields }]: one creative for a feed post,
// story or Reel cover, one per slide for a carousel.
function fitLine(text, max) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  // Prefer a complete sentence, then a complete word.
  const sentence = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  if (sentence > max * 0.4) return cut.slice(0, sentence + 1);
  const word = cut.lastIndexOf(' ');
  return `${cut.slice(0, word > max / 2 ? word : max - 1).replace(/[\s,;:.\-]+$/, '')}…`;
}
// Text must never look like a template tag ({{…}}) to the template engine.
const plainText = (v) => (typeof v === 'string' ? v.replace(/\{\{/g, '{ {').replace(/\}\}/g, '} }') : v);
const pad2 = (n) => String(n).padStart(2, '0');

function creativeSpecs(row, slot, brand) {
  if (!/^[A-Za-z0-9-]+$/.test(row.content_id)) throw new Error(`content_id "${row.content_id}" cannot be used in a file name`);
  const service = brand.services.find((s) => s.id === (slot && slot.service_id));
  const label = service ? fitLine(service.short, 30) : null;
  const eyebrow = fitLine((slot && slot.content_pillar) || label || 'Automation basics', 40);
  const parts = String(row.caption).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const isCta = (p) => p.replace(/[.!]$/, '') === row.cta;
  const prose = parts.filter((p) => p !== row.hook && !p.startsWith('•') && !isCta(p));
  const intro = prose[0] || null;
  const points = parts.filter((p) => p.startsWith('•')).flatMap((p) => p.split('\n')).map((l) => fitLine(l.replace(/^•\s*/, '').split(': ')[0], 44)).filter(Boolean).slice(0, 3);
  const make = (variant, n, asset_type, template_id, fields) => ({
    asset_id: `AST-${row.content_id}-${variant}-${pad2(n)}`,
    asset_type,
    template_id,
    fields: Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => [k, Array.isArray(v) ? v.map(plainText) : plainText(v)])),
  });
  if (row.format === 'feed_post') {
    return [make('feed', 1, 'feed', 'feed-post/feed-post', { service_label: label, eyebrow, headline: row.hook, body: points.length ? null : fitLine(intro, 140), points: points.length ? points : null, cta: row.cta, footer_note: 'Practical automation tips' })];
  }
  if (row.format === 'story') {
    // Instagram shows no caption on stories, so a question in the headline is answered in the image.
    const text = row.hook.includes('?') && prose.length > 1 ? prose[prose.length - 1] : intro;
    return [make('story', 1, 'story', 'story/story', { eyebrow, headline: row.hook, body: text ? fitLine(text, 170) : null, cta: row.cta })];
  }
  if (row.format === 'reel') return [make('reel', 1, 'reel_cover', 'reels/reel-cover', { eyebrow, headline: row.hook })];
  if (row.format === 'carousel') {
    const slides = JSON.parse(row.carousel_slides || '[]');
    if (slides.length < 2) throw new Error(`${row.content_id}: a carousel needs slides`);
    return slides.map((s, i) => {
      const kind = i === 0 ? 'cover' : i === slides.length - 1 ? 'cta' : 'content';
      // The call to action is a button on the last slide, so it is not repeated in the text.
      const body = kind === 'cta' ? String(s.body).replace(`${row.cta}.`, '').trim() : s.body;
      return make('carousel', i + 1, 'carousel_slide', 'carousel/slide', {
        slide_kind: kind,
        slide_number: i + 1,
        slide_total: slides.length,
        slide_index_label: kind === 'content' ? pad2(i) : null,
        eyebrow: kind === 'cover' ? label || eyebrow : null,
        // Slide titles are cut at 60 characters; the cover has room for the full headline.
        title: kind === 'cover' && /…$/.test(s.title) ? row.hook : s.title,
        body: fitLine(body, { cover: 170, content: 260, cta: 180 }[kind]),
        cta: kind === 'cta' ? row.cta : null,
      });
    });
  }
  throw new Error(`${row.content_id}: unknown format "${row.format}"`);
}
