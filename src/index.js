import api from '@plugin-host';
import { createElement as h } from 'react';
import { createOpener, EDITOR, pages } from './open.js';
import { EditorPage } from './ui/editor.js';
import { PreviewDialog, PreviewPage } from './ui/preview.js';

export const hooks = createOpener(api);

const Page = (props) => (props.pageId === EDITOR ? h(EditorPage, { key: props.path, ...props }) : h(PreviewPage, props));

export const slots = {
  'plugin-dialog': { component: PreviewDialog },
  'app-page': { component: Page, fill: true },
};

export async function activate() {
  const t = api.i18n.t;
  const action = (id, icon) => ({ id, label: t(`action.${id}`), icon, mailboxRoles: ['drafts'], static: true });
  const show = async () => {
    await api.ui.setPages(pages(t));
    await api.ui.setActions('message-row-actions', [action('preview', 'eye'), action('edit', 'pencil')]);
    await api.ui.setActions('composer-toolbar-actions', [{ id: 'html', label: t('action.html'), icon: 'file-code' }]);
  };
  api.i18n.onLocaleChange(show);
  await show();
}
