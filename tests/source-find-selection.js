const failures = [];
let passed = 0;
const check = (name, actual, expected = true) => actual === expected ? passed++ : failures.push({name, actual, expected});
const base = 'file:///tmp/source-find';
const draw = (text, format, view, suffix = '') => render(text, base + suffix, format, view);
const copy = () => {
  const data = new DataTransfer();
  document.dispatchEvent(new ClipboardEvent('copy', {clipboardData: data, bubbles: true, cancelable: true}));
  return data.getData('text/plain');
};

const original = '\r\n# 안녕하세요\r\n\t<script>source</script>\r\n';
check('Markdown offers Source beside the rendered document', draw(original, 'markdown', 'document').views.join(','), 'document,source');
draw(original, 'markdown', 'source');
check('Markdown Source preserves CRLF, tabs and markup', content.querySelector('pre.source code').textContent, original);
check('source does not render its markup', content.querySelector('pre.source script'), null);
check('Source Copy has an accessible name', content.querySelector('.code-copy').getAttribute('aria-label'), 'Copy source');
selectAllContent();
check('Source Select All copies exact CRLF', copy(), original);
const selectedSource = content.querySelector('pre.source');
draw(original.replaceAll('\r\n', '\n'), 'markdown', 'source');
check('line-ending-only edits are applied', selectedSource !== content.querySelector('pre.source'));

const invalid = '{\r\n  "name":';
draw(invalid, 'json', 'tree');
check('truncated JSON displays a source diagnostic', content.querySelector('p.problem')?.textContent.startsWith('Line 2, column 10:'));
check('end-of-file indicator never adds text to Source', content.querySelector('pre.source').textContent, invalid);
selectAllContent();
check('selecting all Source does not highlight the diagnostic', !getSelection().getRangeAt(0).intersectsNode(content.querySelector('p.problem')));
check('selected Source excludes the diagnostic', copy(), invalid);
check('diagnostic is not included in Find', find('Line 2')[1], 0);

draw('İSTANBUL **beta** gamma and İ', 'markdown', 'document');
// Find matches are StaticRanges, which have no text of their own.
const matchText = (r) => { if (!r) return; const live = new Range(); live.setStart(r.startContainer, r.startOffset); live.setEnd(r.endContainer, r.endOffset); return live.toString(); };
check('expanded lowercase match maps to the original characters', (find('i'), matchText(matches[0])), 'İ');
check('search end at formatting boundary stays in the matching text node', (find('BETA'), matches[0]?.endContainer.data), 'beta');
check('matches can span inline formatting', (find('beta gamma'), matchText(matches[0])), 'beta gamma');
check('matches are static ranges', matches.every((r) => r instanceof StaticRange), true);
check('end-of-document case expansion yields a valid range', (find('İ', true), matchText(matches.at(-1))), 'İ');
check('search refresh without navigation keeps its position', find('İ', false, false).join(','), '2,2');
check('next wraps from the last match', find('İ').join(','), '1,2');
check('clearing Find removes its count and highlights', resetFind().join(',') === '0,0' && (CSS.highlights?.get('find')?.size ?? 0) === 0);

draw('```text\n' + 'a'.repeat(300) + ' unique-needle\n```', 'markdown', 'document');
find('unique-needle');
check('Find scrolls within an overflowing code block', content.querySelector('pre').scrollLeft > 0);

draw('[Jump](#content) · [Unresolved](#%)\n\n<details>\n<summary>Open me</summary>\n\n## Content\n\n</details>', 'markdown', 'document');
content.querySelector('a[href="#content"]').click();
check('section links open collapsed details even when the ID matches the viewer container', content.querySelector('details').open);
check('invalid percent escapes in a link stay in the viewer', !content.querySelector('a[href="#%"]').dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true})));

const long = Array.from({length: 80}, (_, i) => `## Section ${i}\n\nParagraph ${i}\n`).join('\n');
draw(long, 'markdown', 'document', '.md');
scrollTo(0, 640);
draw(long, 'markdown', 'source', '.md');
check('first visit to Source starts at the top', scrollY, 0);
scrollTo(0, 320);
draw(long, 'markdown', 'document', '.md');
check('returning to the document restores its reading position', scrollY, 640);
draw(long, 'markdown', 'source', '.md');
check('returning to Source restores its reading position', scrollY, 320);
draw(long, 'markdown', 'source', '-other.md');
check('switching to another document starts at the top', scrollY, 0);

const longCSV = 'number,content\n' + Array.from({length: 3000}, (_, i) => `${i},item-${i}`).join('\n');
draw(longCSV, 'csv', 'table', '.csv');
find('item-2750');
const rowTop = () => content.querySelector('tr[data-row="2750"]')?.getBoundingClientRect().top;
const beforeSwitch = rowTop();
draw(longCSV, 'csv', 'source', '.csv');
draw(longCSV, 'csv', 'table', '.csv');
check('returning to a paged table restores the visible rows', Math.abs(rowTop() - beforeSwitch) < 2);
draw(longCSV + '\nnew,row', 'csv', 'table', '.csv');
check('reloading a paged table keeps the visible rows', Math.abs(rowTop() - beforeSwitch) < 2);
resetDocument();
check('reset clears the document and Find state', !content.firstChild && !rendered && matches.length === 0);

if (window.webkit?.messageHandlers.selectionTest) {
  const native = action => window.webkit.messageHandlers.selectionTest.postMessage('codeClipboard:' + action);
  await native('save');
  try {
    draw(original, 'markdown', 'source');
    const button = content.querySelector('.code-copy');
    button.click();
    for (let i = 0; i < 100 && button.getAttribute('aria-busy') === 'true'; i++)
      await new Promise(resolve => setTimeout(resolve, 20));
    check('native Source Copy writes exactly the original text', await native('read'), original);
    check('Source Copy reports a successful write', copyStatus.textContent, 'Source copied to clipboard.');
  } finally { await native('restore'); }
}

return {passed, failures};
