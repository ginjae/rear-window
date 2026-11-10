// Run in the real WebKit document with scripts/test-selection.sh.
const failures = [];
let passed = 0;
const load = (text) => render(text, 'file:///private/tmp/selection.md', 'markdown', 'document');
const select = (start, startOffset, end = start, endOffset = startOffset) => {
  wholeSelection = null; // a new manual selection, even if its boundaries equal a previous Select All
  const range = document.createRange();
  range.setStart(start, startOffset);
  range.setEnd(end, endOffset);
  getSelection().removeAllRanges();
  getSelection().addRange(range);
  return range;
};
const copy = () => {
  const clipboardData = new DataTransfer();
  const event = new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true });
  document.dispatchEvent(event);
  return { text: clipboardData.getData('text/plain'), handled: event.defaultPrevented };
};
const check = (name, input, setup, expected) => {
  try {
    load(input);
    setup();
    const actual = copy();
    if (actual.text !== expected || !actual.handled) throw new Error(JSON.stringify({expected, actual}));
    passed++;
  } catch (error) { failures.push(`${name}: ${error.message}`); }
};
const el = (selector) => content.querySelector(selector);
const contents = (selector) => {
  const node = el(selector);
  select(node, 0, node, node.childNodes.length);
};
check('text after repeated URL', '[foo](https://foo.bar/foo) foo', () => select(el('p').lastChild, 1, el('p').lastChild, 4), 'foo');
check('text after repeated link title', '[x](url "xxx") xxx', () => select(el('p').lastChild, 1, el('p').lastChild, 4), 'xxx');
check('entity keeps source spelling', 'A &amp; amp', () => select(el('p').firstChild, 2, el('p').firstChild, 3), '&amp;');
check('text after entity', 'A &amp; amp', () => select(el('p').firstChild, 4, el('p').firstChild, 7), 'amp');
check('numeric emoji entity', 'A &#x1F600; B', () => select(el('p').firstChild, 2, el('p').firstChild, 4), '&#x1F600;');
check('named entity', '&copy; copy', () => select(el('p').firstChild, 0, el('p').firstChild, 1), '&copy;');
check('legacy HTML entity literal suffix', '<div>&copycat</div>', () => select(el('div').firstChild, 1, el('div').firstChild, 4), 'cat');
check('Markdown keeps semicolonless entity literal', '&copycat', () => select(el('p').firstChild, 1, el('p').firstChild, 8), 'copycat');
check('long entity beats legacy prefix', '&notin; in', () => select(el('p').firstChild, 0, el('p').firstChild, 1), '&notin;');
check('escaped punctuation', '\\*literal\\*', () => select(el('p').firstChild, 0, el('p').firstChild, 1), '\\*');
check('escaped closing punctuation', '\\*literal\\*', () => select(el('p').firstChild, 8, el('p').firstChild, 9), '\\*');
check('HTML attribute cannot steal text', '<span title="foo">foo</span> foo', () => select(el('span').firstChild, 0, el('span').firstChild, 3), 'foo');
check('text after HTML tag', '<span title="foo">foo</span> foo', () => select(el('p').lastChild, 1, el('p').lastChild, 4), 'foo');
check('link boundary expands whole link', '[foo](https://foo.test) bar', () => select(el('a').firstChild, 1, el('p').lastChild, 4), '[foo](https://foo.test) bar');
check('bold crossing boundary', '**foo** bar', () => select(el('strong').firstChild, 1, el('p').lastChild, 4), '**foo** bar');
check('bold partial stays partial', '**foobar**', () => select(el('strong').firstChild, 1, el('strong').firstChild, 4), 'oob');
check('endpoint at next bold start does not copy it', 'first\n\n**second** end', () => select(el('p').firstChild, 0, el('strong').firstChild, 0), 'first');
check('start at previous bold end does not copy it', '**first** end', () => select(el('strong').firstChild, 5, el('p').lastChild, 4), ' end');
check('bold full includes delimiters', '**foo**', () => contents('strong'), '**foo**');
check('paragraph boundary includes formatting', '**foo** bar', () => contents('p'), '**foo** bar');
check('nested formatting crossing boundary', '***foo*** bar', () => select(el('strong').firstChild, 1, el('p').lastChild, 4), '***foo*** bar');
check('CJK formatting', "**'구절'**의 다음", () => contents('p'), "**'구절'**의 다음");
check('literal inline code entity', '`&amp;`', () => select(el('code').firstChild, 1, el('code').firstChild, 4), 'amp');
check('inline code delimiter', '`` a ` b `` tail', () => select(el('code').firstChild, 1, el('p').lastChild, 5), '`` a ` b `` tail');
check('code fence language cannot steal text', '```js\njs\n```', () => select(el('code').firstChild, 0, el('code').firstChild, 2), 'js');
check('indented code preserves content spaces only', '    a\n      b', () => select(el('code').firstChild, 2, el('code').firstChild, 5), '  b');
check('list URL then repeated text', '- [foo](foo) foo\n- end', () => select(el('li').lastChild, 1, el('li').lastChild, 4), 'foo');
check('blockquote multiline', '> first\n> [foo](foo) foo', () => select(el('p').lastChild, 1, el('p').lastChild, 4), 'foo');
check('blockquote continuation keeps only content indentation', '> a\n>   b', () => select(el('p').firstChild, 2, el('p').firstChild, 5), '  b');
check('details text', '<details open>\n<summary>same</summary>\n\nsame [same](same) same\n\n</details>', () => select(el('p').lastChild, 1, el('p').lastChild, 5), 'same');
check('reference link target', '[foo][ref] foo\n\n[ref]: https://foo.test', () => select(el('p').lastChild, 1, el('p').lastChild, 4), 'foo');
check('reference full selection', '[foo][ref] foo\n\n[ref]: https://foo.test', () => select(content, 0, content, content.childNodes.length), '[foo][ref] foo\n\n[ref]: https://foo.test');
check('explicit Select All preserves trailing source', '[foo][ref]\n\n[ref]: https://foo.test\n', () => selectAllContent(), '[foo][ref]\n\n[ref]: https://foo.test\n');
check('explicit Select All preserves hidden front matter', '---\ntitle: Secret metadata\n---\n\n# Visible title\n', () => selectAllContent(), '---\ntitle: Secret metadata\n---\n\n# Visible title\n');
check('manual selection excludes hidden front matter', '---\ntitle: Secret metadata\n---\n\n# Visible title\n', () => contents('h1'), 'Visible title');
check('full formatted document', '# Title\n\n**foo** and [bar](bar)\n\n- one\n- two\n', () => select(content, 0, content, content.childNodes.length), '# Title\n\n**foo** and [bar](bar)\n\n- one\n- two');
check('table escaped pipe', '| a | b |\n|---|---|\n| x\\|y | z |', () => select(el('td').firstChild, 1, el('td').firstChild, 2), '\\|');
check('table lone escaped pipe', '| a | b |\n|---|---|\n| \\| | z |', () => select(el('td').firstChild, 0, el('td').firstChild, 1), '\\|');
check('table alignment row cannot steal dashes', '| a | b |\n|---|---|\n| --- | z |', () => select(el('td').firstChild, 0, el('td').firstChild, 3), '---');
check('inline valid math copies whole source', 'before $x^2$ after', () => contents('.katex'), '$x^2$');
check('nested math fence preserves its original indentation', '- item\n\n  ```math\n  x^2\n  ```\n\n  tail', () => contents('.katex'), '  ```math\n  x^2\n  ```');
check('inline invalid math copies whole source', 'before $\\frac{$ after', () => contents('.katex-error'), '$\\frac{$');
check('text after invalid math', 'before $\\frac{$ after', () => select(el('p').lastChild, 1, el('p').lastChild, 6), 'after');
check('image URL cannot steal text', '![foo](foo) foo', () => select(el('p').lastChild, 1, el('p').lastChild, 4), 'foo');
check('image alt cannot steal adjacent text', '![foo](foo)foo', () => select(el('p').lastChild, 0, el('p').lastChild, 3), 'foo');
check('HTML entity in details summary', '<details open>\n<summary>&amp; amp</summary>\n\nbody\n\n</details>', () => select(el('summary').firstChild, 2, el('summary').firstChild, 5), 'amp');
for (const [name, setup] of [
  ['collapsed selection', () => select(el('p').firstChild, 1)],
  ['empty selection', () => getSelection().removeAllRanges()],
]) {
  load('ordinary text'); setup();
  const actual = copy();
  if (actual.handled) failures.push(`${name}: intercepted empty copy`); else passed++;
}
load('ordinary text');
const outside = document.createElement('div');
outside.textContent = 'outside'; document.body.append(outside);
select(outside.firstChild, 0, outside.firstChild, 7);
if (copy().handled) failures.push('outside selection: Markdown intercepted another element'); else passed++;
outside.remove();
if (window.webkit?.messageHandlers.selectionTest) {
  const original = '[foo][ref]\n\n[ref]: https://foo.test\n';
  load(original);
  await window.webkit.messageHandlers.selectionTest.postMessage('selectAll:');
  const actual = await window.webkit.messageHandlers.selectionTest.postMessage('copy:');
  if (actual === original) passed++;
  else failures.push(`native Cmd+A/C reference source: ${JSON.stringify({expected: original, actual})}`);
}
return { passed, failures };
