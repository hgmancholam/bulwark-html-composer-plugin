import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { html as htmlLanguage } from '@codemirror/lang-html';
import { bracketMatching, foldGutter, foldKeymap, HighlightStyle, indentOnInput, syntaxHighlighting } from '@codemirror/language';
import { lintGutter, linter, lintKeymap } from '@codemirror/lint';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { Annotation, EditorState } from '@codemirror/state';
import { drawSelection, EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { createElement as h, useEffect, useRef } from 'react';
import { scan } from '../lib/source.js';

const fromOutside = Annotation.define();

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '13px', backgroundColor: 'transparent', color: 'inherit', '--hc-tag': '#0b5cad', '--hc-name': '#8a4b00', '--hc-value': '#12702f', '--hc-comment': '#64748b' },
  '.dark &': { '--hc-tag': '#7cc0ff', '--hc-name': '#f2b872', '--hc-value': '#8fdc9f', '--hc-comment': '#94a3b8' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'ui-monospace, monospace', lineHeight: '1.5' },
  '.cm-content': { caretColor: 'currentColor' },
  '.cm-cursor': { borderLeftColor: 'currentColor' },
  '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--hc-comment)', border: 'none' },
  '.cm-activeLine': { backgroundColor: 'rgba(128, 128, 128, 0.12)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'rgba(59, 130, 246, 0.35)' },
  '.cm-tooltip, .cm-panels': { backgroundColor: 'var(--color-background, #fff)', color: 'var(--color-foreground, #111)', border: '1px solid var(--color-border, #cbd5e1)' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: '#2563eb', color: '#fff' },
});

const colors = syntaxHighlighting(HighlightStyle.define([
  { tag: [tags.tagName, tags.angleBracket, tags.keyword], color: 'var(--hc-tag)' },
  { tag: [tags.attributeName, tags.propertyName], color: 'var(--hc-name)' },
  { tag: [tags.attributeValue, tags.string, tags.number, tags.color, tags.unit, tags.atom], color: 'var(--hc-value)' },
  { tag: [tags.comment, tags.documentMeta, tags.processingInstruction], color: 'var(--hc-comment)' },
]));

const SEARCH_WORDS = ['Find', 'Replace', 'next', 'previous', 'all', 'match case', 'regexp', 'by word', 'replace', 'replace all', 'close'];

/**
 * The code editor: completion of tags, attributes and styles, colors, and
 * errors marked in place. It only holds the source; undo is the caller's.
 */
export function Code({ value, onChange, onUndo, label, t, view }) {
  const box = useRef(null);
  const latest = useRef({});
  latest.current = { onChange, onUndo };

  useEffect(() => {
    const undo = (redo) => () => {
      latest.current.onUndo(redo);
      return true;
    };
    const errors = linter(({ state }) => {
      const source = state.doc.toString();
      return scan(source).problems.map(({ at, code, name }) => ({
        from: at,
        to: Math.min(source.length, at + (name ? name.length + (code === 'extra' ? 3 : 1) : 4)),
        severity: 'error',
        message: t(`edit.problem.${code}`, { line: state.doc.lineAt(at).number, name }),
      }));
    }, { delay: 400 });
    view.current = new EditorView({
      parent: box.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(), foldGutter(), lintGutter(), errors, drawSelection(), indentOnInput(), bracketMatching(), closeBrackets(), autocompletion(), highlightActiveLine(), highlightSelectionMatches(), search({ top: true }),
          htmlLanguage({ autoCloseTags: true, matchClosingTags: false }), colors, theme, EditorView.lineWrapping,
          EditorState.phrases.of(Object.fromEntries(SEARCH_WORDS.map((word) => [word, t(`code.${word.replace(' ', '_')}`)]))),
          EditorView.contentAttributes.of({ 'aria-label': label, spellcheck: 'false' }),
          keymap.of([{ key: 'Mod-z', run: undo(false) }, { key: 'Mod-y', run: undo(true) }, { key: 'Mod-Shift-z', run: undo(true) }, ...closeBracketsKeymap, ...completionKeymap, ...searchKeymap, ...foldKeymap, ...lintKeymap, ...defaultKeymap, indentWithTab]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.some((each) => each.annotation(fromOutside))) latest.current.onChange(update.state.doc.toString());
          }),
        ],
      }),
    });
    return () => {
      view.current.destroy();
      view.current = null;
    };
  }, []);

  useEffect(() => {
    const { state } = view.current;
    const old = state.doc.toString();
    if (old === value) return;
    // Only the part that differs, so the cursor and the scroll stay.
    let from = 0;
    while (from < old.length && old[from] === value[from]) from += 1;
    let same = 0;
    while (same < Math.min(old.length, value.length) - from && old[old.length - 1 - same] === value[value.length - 1 - same]) same += 1;
    view.current.dispatch({ changes: { from, to: old.length - same, insert: value.slice(from, value.length - same) }, annotations: fromOutside.of(true) });
  }, [value]);

  return h('div', { ref: box, style: { height: '100%' } });
}
