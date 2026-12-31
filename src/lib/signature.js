import { read } from './blocks.js';
import { escapeText } from './source.js';

const DATA_IMAGE = /(<img\b[^>]*?\ssrc\s*=\s*)(["'])\s*data:(image\/(?:png|jpe?g|gif|webp));base64,([a-z\d+/=\s]+)\2/gi;

export const hasSignature = (identity) => Boolean(identity?.htmlSignature?.trim() || identity?.textSignature?.trim());

/**
 * An identity's signature as a block, and the files of its images: Gmail and
 * Outlook do not show `data:` ones. Null when its code has unclosed tags,
 * which would break the design around it.
 */
export function signatureBlock({ htmlSignature, textSignature }, newId = () => `${crypto.randomUUID()}@html-composer`) {
  const files = [];
  const html = htmlSignature?.trim()
    ? htmlSignature.trim().replace(/\r\n?/g, '\n').replace(DATA_IMAGE, (_, before, quote, mimeType, data) => {
      const contentId = newId();
      files.push({ filename: `signature-${files.length + 1}.${mimeType.slice(6).replace('jpeg', 'jpg')}`, mimeType, contentId, embedded: true, content: Uint8Array.from(atob(data.replace(/\s/g, '')), (char) => char.charCodeAt(0)).buffer });
      return `${before}${quote}cid:${contentId}${quote}`;
    })
    : escapeText(textSignature.trim()).replace(/\r\n?|\n/g, '<br>\n');
  const block = `<div style="margin:0 0 16px">${html}</div>`;
  return read(block) ? { block, files } : null;
}
