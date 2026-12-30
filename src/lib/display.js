const COMMENT = /<!--[\s\S]*?-->/g;
// A cid: reference as an attribute value or inside url(), never in plain text.
const CID_REF = /((?:=\s*|url\(\s*)(?:["']|&quot;|&#39;)?\s*)cid:((?:(?!&quot;|&#39;)[^"'\s)>])+)/gi;
const REMOTE_RESOURCE = /(?:\s(?:src|srcset|background|poster)\s*=\s*["']?|url\(\s*(?:["']|&quot;|&#39;)?)\s*(?:https?:)?\/\//i;
const VARIABLE = /\{\{\s*[^{}\s][^{}]{0,100}\}\}/g;

function decodeCid(ref) {
  const text = ref.replace(/&amp;/g, '&');
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function toDataUrl({ mimeType, content }) {
  const bytes = new Uint8Array(content);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const type = /^[\w.+-]+\/[\w.+-]+$/.test(mimeType) ? mimeType : 'application/octet-stream';
  return `data:${type};base64,${btoa(binary)}`;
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
    warnings: {
      missingImages: [...missingImages],
      remoteImages: REMOTE_RESOURCE.test(html.replace(COMMENT, '')),
      variables: [...new Set(`${subject}\n${html}\n${text}`.match(VARIABLE))],
    },
  };
}
