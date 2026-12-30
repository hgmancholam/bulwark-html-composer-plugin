// Bulwark leaves these in drafts written in its own editor, whose signatures
// and quoted messages may contain any design.
const BULWARK_MARKER = /\sdata-(?:signature-block|quoted-html)/i;

// Tables with a visible border hold data; layout tables have none.
const DATA_TABLE = /<table\b(?=[^>]*\sborder\s*=\s*["']?[1-9])[^>]*>(?:(?!<table\b)[\s\S])*?<\/table\s*>/gi;

// Embedded images alone don't count: a pasted screenshot is an ordinary email.
const DESIGN_SIGNS = [
  /<table\b/i,
  /<style\b/i,
  /<[^>]+\sbgcolor\s*=/i,
  // A background on span or mark is ordinary highlighting.
  /<(?!span\b|mark\b)[^>]+\sstyle\s*=[^>]*\bbackground(?:-color|-image)?\s*:\s*(?!transparent|none|inherit|initial)/i,
];

/** Whether a draft has a design that Bulwark's editor could damage (FR-02). */
export function hasDesign(html) {
  if (!html || BULWARK_MARKER.test(html)) return false;
  const body = html.replace(/<!--[\s\S]*?-->/g, '').replace(DATA_TABLE, '');
  return DESIGN_SIGNS.some((sign) => sign.test(body));
}
