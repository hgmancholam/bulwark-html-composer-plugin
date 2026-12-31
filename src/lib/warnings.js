import { forDisplay } from './display.js';
import { unreachableImages } from './source.js';

/** Whether a link or button still has only the start of an address, as a new button has. */
export const hasEmptyLink = (html) => /href="https:\/\/"/.test(html);

const SHOWN = 5;
const some = (list) => list.slice(0, SHOWN).join(', ') + (list.length > SHOWN ? '…' : '');

/** What is probably a mistake in an email about to be sent, one text each. */
export function sendWarnings(message, t) {
  const html = message.html ?? '';
  const { variables, missingImages } = forDisplay(message).warnings;
  const unreachable = unreachableImages(html);
  return [
    !message.subject?.trim() && t('send.noSubject'),
    variables.length > 0 && t('warn.variables', { list: some(variables) }),
    missingImages.length > 0 && t('warn.missingImages', { list: some(missingImages) }),
    hasEmptyLink(html) && t('edit.emptyLink'),
    unreachable.length > 0 && t('edit.unreachable', { list: some(unreachable) }),
  ].filter(Boolean);
}
