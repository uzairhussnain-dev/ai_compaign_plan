/*
 * Minimal, dependency-free template engine shared by the host renderer and
 * the n8n WF-04 Code node (paste-compatible: no imports, no ESM syntax).
 *
 * Syntax (Mustache subset):
 *   {{name}}        HTML-escaped value (dot paths allowed: {{brand.name}})
 *   {{{name}}}      raw value — ONLY for trusted partials (shared_css, motif_svg, logo_svg, brand_css)
 *   {{#name}}…{{/name}}  section: repeats for arrays, renders once if truthy
 *   {{^name}}…{{/name}}  inverted section: renders if falsy / empty array
 *   {{.}}           current item inside an array section; {{@index}} is 1-based
 *
 * Raw placeholders are restricted to an allow-list so AI-generated text can
 * never be injected unescaped.
 */
'use strict';

const RAW_ALLOWED = ['shared_css', 'motif_svg', 'logo_svg', 'brand_css'];

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function lookup(stack, name) {
  if (name === '.') return stack[stack.length - 1];
  const parts = name.split('.');
  for (let i = stack.length - 1; i >= 0; i--) {
    const scope = stack[i];
    if (scope !== null && typeof scope === 'object' && Object.prototype.hasOwnProperty.call(scope, parts[0])) {
      let v = scope;
      for (const p of parts) v = v == null ? undefined : v[p];
      return v;
    }
  }
  return undefined;
}

function renderTemplate(template, data) {
  const render = (tpl, stack) => {
    let out = tpl.replace(/\{\{([#^])\s*([\w.@]+)\s*\}\}([\s\S]*?)\{\{\/\s*\2\s*\}\}/g, (m, type, name, inner) => {
      const v = lookup(stack, name);
      const truthy = Array.isArray(v) ? v.length > 0 : Boolean(v);
      if (type === '^') return truthy ? '' : render(inner, stack);
      if (!truthy) return '';
      if (Array.isArray(v)) {
        return v.map((item, idx) => render(inner, stack.concat([
          item !== null && typeof item === 'object' ? Object.assign({}, item, { '@index': idx + 1 }) : item,
        ]))).join('');
      }
      if (typeof v === 'object') return render(inner, stack.concat([v]));
      return render(inner, stack);
    });
    out = out.replace(/\{\{\{\s*([\w.@]+)\s*\}\}\}/g, (m, name) => {
      if (!RAW_ALLOWED.includes(name)) throw new Error(`Raw placeholder not allowed: ${name}`);
      const v = lookup(stack, name);
      return v == null ? '' : String(v);
    });
    out = out.replace(/\{\{\s*([\w.@]+)\s*\}\}/g, (m, name) => {
      const v = lookup(stack, name);
      return v == null ? '' : escapeHtml(v);
    });
    return out;
  };
  const html = render(template, [data]);
  const leftover = html.match(/\{\{[^}]*\}\}/);
  if (leftover) throw new Error(`Unresolved template tag: ${leftover[0]}`);
  return html;
}

/* Brand tokens -> CSS custom properties. Values are validated hex colours,
 * numeric weights and font names, so the output is safe to inline raw. */
function brandCss(brand, size) {
  const c = brand.visual.colors;
  const t = brand.visual.typography;
  const safeFont = (f) => String(f).replace(/[^A-Za-z0-9 \-]/g, '');
  const safeStack = String(t.fallback_stack).replace(/[^A-Za-z0-9 ,'\-]/g, '');
  const hex = (v) => (/^#[0-9A-Fa-f]{6}$/.test(v) ? v : '#000000');
  const lines = [
    `--w:${Number(size.width)}px`, `--h:${Number(size.height)}px`,
    `--c-primary:${hex(c.primary)}`, `--c-primary-dark:${hex(c.primary_dark)}`, `--c-accent:${hex(c.accent)}`,
    `--c-background:${hex(c.background)}`, `--c-surface:${hex(c.surface)}`, `--c-ink:${hex(c.ink)}`,
    `--c-muted:${hex(c.muted)}`, `--c-on-primary:${hex(c.on_primary)}`,
    `--f-heading:'${safeFont(t.heading_family)}', ${safeStack}`, `--f-body:'${safeFont(t.body_family)}', ${safeStack}`,
    `--w-heading:${Number(t.heading_weight) || 800}`, `--w-body:${Number(t.body_weight) || 400}`,
  ];
  return `:root{${lines.join(';')}}`;
}

/* Derived presentation fields: no JavaScript runs at render time, so text
 * fitting is decided here from text length. */
function deriveFields(fields) {
  const d = Object.assign({}, fields);
  const len = String(d.headline || d.title || '').length;
  d.headline_class = len <= 38 ? 'hl-s' : len <= 70 ? 'hl-m' : 'hl-l';
  d.has_points = Array.isArray(d.points) && d.points.length > 0;
  if (d.slide_number && d.slide_total) {
    d.dots = Array.from({ length: Number(d.slide_total) }, (_, i) => ({ active: i + 1 === Number(d.slide_number) }));
    d.slide_counter = `${d.slide_number}/${d.slide_total}`;
  }
  if (d.slide_kind) {
    d.is_cover = d.slide_kind === 'cover';
    d.is_content = d.slide_kind === 'content';
    d.is_cta = d.slide_kind === 'cta';
  }
  return d;
}

/* Validate fields against a templates/manifest.json entry. */
function checkRequired(entry, fields) {
  const missing = entry.required.filter((k) => fields[k] === undefined || fields[k] === null || fields[k] === '');
  if (missing.length) throw new Error(`Template ${entry.id}: missing required field(s): ${missing.join(', ')}`);
  for (const [k, max] of Object.entries(entry.max_length || {})) {
    if (fields[k] != null && String(fields[k]).length > max) throw new Error(`Template ${entry.id}: field "${k}" exceeds ${max} chars`);
  }
}

/* Build a complete HTML document for one creative. */
function buildCreative({ entry, templateHtml, sharedCss, motifSvg, logoSvg, brand, fields }) {
  checkRequired(entry, fields);
  const data = Object.assign({}, deriveFields(fields), {
    brand_name: brand.brand_name,
    handle: brand.handle,
    brand_css: brandCss(brand, entry),
    shared_css: sharedCss,
    motif_svg: motifSvg,
    logo_svg: logoSvg,
    template_id: entry.id,
    width: entry.width,
    height: entry.height,
  });
  return renderTemplate(templateHtml, data);
}

if (typeof module !== 'undefined') {
  module.exports = { escapeHtml, renderTemplate, brandCss, deriveFields, checkRequired, buildCreative, RAW_ALLOWED };
}
