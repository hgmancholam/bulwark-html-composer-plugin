import api from '@plugin-host';
import { createOpener } from './open.js';
import { PreviewDialog, PreviewPage } from './ui/preview.js';

export const hooks = createOpener(api);

export const slots = {
  'plugin-dialog': { component: PreviewDialog },
  'app-page': { component: PreviewPage, fill: true },
};

export async function activate() {
  const setActions = () =>
    api.ui.setActions('message-row-actions', [{ id: 'preview', label: api.i18n.t('action.preview'), icon: 'eye', mailboxRoles: ['drafts'], static: true }]);
  api.i18n.onLocaleChange(setActions);
  await setActions();
}
