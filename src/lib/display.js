const COMMENT = /<!--(?:[\s\S]*?-->|[\s\S]*$)/g;
// A cid: reference as an attribute value or inside url(), never in plain text.
const CID_REF = /((?:=|url\()\s{0,9}(?:["']|&quot;|&#39;)?\s{0,9})cid:((?:(?!&quot;|&#39;)[^"'\s)>])+)/gi;
const REMOTE_RESOURCE = /(?:\s(?:src|srcset|background|poster)\s{0,9}=\s{0,9}["']?|url\(\s{0,9}(?:["']|&quot;|&#39;)?)\s{0,9}(?:https?:)?\/\//i;
const VARIABLE = /\{\{\s*[^{}\s][^{}]{0,100}\}\}/g;

function decodeCid(ref) {
  const text = ref.replace(/&amp;/g, '&');
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function toDataUrl({ mimeType, content }) {
  const bytes = new Uint8Array(content);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const type = /^[\w.+-]+\/[\w.+-]+$/.test(mimeType) ? mimeType : 'application/octet-stream';
  return `data:${type};base64,${btoa(binary)}`;
}

const DOCTYPE = /^\s*<!doctype[^>]*>/i;
// Other targets already lead to a window the sandbox refuses.
const SELF_TARGET = /([\s/"'])target(\s{0,9}=\s{0,9}(?:["']?_self|""|''))/gi;
// The policy does not cover preconnect and dns-prefetch.
const LINK_ELEMENT = /<link\b[^>]*>?/gi;
export const POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:";

/**
 * The document for the preview's `sandbox=""` iframe. Links aim at a new
 * window, which the sandbox refuses, so a click never replaces the email.
 */
export function previewDocument(html) {
  const doctype = html.match(DOCTYPE)?.[0] ?? '';
  const rest = html.slice(doctype.length).replace(LINK_ELEMENT, '').replace(SELF_TARGET, '$1data-target$2');
  return `${doctype}<meta http-equiv="Content-Security-Policy" content="${POLICY}"><base target="_blank">${rest}`;
}

/**
 * The HTML to show, with embedded images in place (FR-03), and what to warn
 * about (FR-07). For display only: never send or save this copy.
 */
export function forDisplay({ html = '', text = '', subject = '', attachments = [] }) {
  const files = new Map();
  for (const file of attachments) if (file.contentId) files.set(file.contentId.replace(/^<|>$/g, ''), file);
  const urls = new Map();
  const missingImages = new Set();

  const shown = html.replace(CID_REF, (whole, before, ref) => {
    const cid = decodeCid(ref);
    if (!files.has(cid)) {
      missingImages.add(cid);
      return whole;
    }
    if (!urls.has(cid)) urls.set(cid, toDataUrl(files.get(cid)));
    return before + urls.get(cid);
  });

  return {
    html: shown,
    // Files that are not images inside the design
    files: attachments.filter((file) => !urls.has(file.contentId?.replace(/^<|>$/g, ''))),
    warnings: {
      missingImages: [...missingImages],
      remoteImages: REMOTE_RESOURCE.test(html.replace(COMMENT, '')),
      variables: [...new Set(`${subject}\n${html}\n${text}`.match(VARIABLE))],
    },
  };
}
