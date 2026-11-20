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
check('partial copy preserves original line endings and omits front matter', '---\r\ntitle: Metadata\r\n---\r\n\r\n# First\r\n\rSecond', () => select(el('h1').firstChild, 0, el('p').firstChild, 6), '# First\r\n\rSecond');
check('Select All preserves CRLF and front matter', '---\r\ntitle: Metadata\r\n---\r\n\r\n# First\r\n', () => selectAllContent(), '---\r\ntitle: Metadata\r\n---\r\n\r\n# First\r\n');
check('full formatted document', '# Title\n\n**foo** and [bar](bar)\n\n- one\n- two\n', () => select(content, 0, content, content.childNodes.length), '# Title\n\n**foo** and [bar](bar)\n\n- one\n- two');
check('table escaped pipe', '| a | b |\n|---|---|\n| x\\|y | z |', () => select(el('td').firstChild, 1, el('td').firstChild, 2), '\\|');
check('table lone escaped pipe', '| a | b |\n|---|---|\n| \\| | z |', () => select(el('td').firstChild, 0, el('td').firstChild, 1), '\\|');
check('table alignment row cannot steal dashes', '| a | b |\n|---|---|\n| --- | z |', () => select(el('td').firstChild, 0, el('td').firstChild, 3), '---');
check('inline valid math copies whole source', 'before $x^2$ after', () => contents('.katex'), '$x^2$');
check('nested math fence preserves its original indentation', '- item\n\n  ```math\n  x^2\n  ```\n\n  tail', () => contents('.katex'), '  ```math\n  x^2\n  ```');
check('case-insensitive math fence copies as TeX source', '```Math\nx^2\n```', () => contents('.katex'), '```Math\nx^2\n```');
check('inline invalid math copies whole source', 'before $\\frac{$ after', () => contents('.katex-error'), '$\\frac{$');
check('text after invalid math', 'before $\\frac{$ after', () => select(el('p').lastChild, 1, el('p').lastChild, 6), 'after');
check('image URL cannot steal text', '![foo](foo) foo', () => select(el('p').lastChild, 1, el('p').lastChild, 4), 'foo');
check('image alt cannot steal adjacent text', '![foo](foo)foo', () => select(el('p').lastChild, 0, el('p').lastChild, 3), 'foo');
check('HTML entity in details summary', '<details open>\n<summary>&amp; amp</summary>\n\nbody\n\n</details>', () => select(el('summary').firstChild, 2, el('summary').firstChild, 5), 'amp');
check('sibling HTML elements preserve each entity spelling', '<div>&copy;</div><div>&#169;</div>', () => contents('div + div'), '&#169;');
check('plain text beside raw HTML preserves its source', '<div>Prefix</div>\n&#169;\n', () => {
  const node = el(':scope > span[data-start]').firstChild;
  const at = node.data.indexOf('©');
  select(node, at, node, at + 1);
}, '&#169;');
const longCode = 'a'.repeat(100_001) + ' <end>';
check('copy from a long, unhighlighted code line', '```js\n' + longCode + '\n```', () => {
  const code = el('code');
  if (code.textContent !== longCode || code.children.length) throw new Error('wrong code rendering');
  const tail = code.lastChild;
  select(tail, tail.length - 5, tail, tail.length);
}, '<end>');

const checkDocument = (name, input, result, expected) => {
  try {
    load(input);
    const actual = result();
    if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(JSON.stringify({ expected, actual }));
    passed++;
  } catch (error) { failures.push(`${name}: ${error.message}`); }
};
checkDocument('a leading horizontal rule does not hide Markdown', '---\n\n# Introduction\n\n---\n\nAfter',
  () => [content.querySelectorAll('hr').length, el('h1').textContent, el('p').textContent], [2, 'Introduction', 'After']);
checkDocument('BOM and YAML front matter are omitted in Document', '\uFEFF---\r\ntitle: Metadata\r\n...\r\n\r\n# First',
  () => [content.querySelectorAll('hr').length, el('h1').textContent], [0, 'First']);
checkDocument('repeated heading anchors and explicit HTML IDs', '<a id="heading-1"></a>\n\n# Heading\n\n## Heading\n\n<h2 id="custom">Heading</h2>',
  () => [...content.querySelectorAll('h1, h2')].map(heading => heading.id), ['heading', 'heading-2', 'custom']);
checkDocument('document-level HTML is removed and ordinary links, images and details remain',
  '<base href="https://example.test/">\n<style>article { display: block; }</style>\n\n<details>\n<summary>Details</summary>\n\n[Within](#section)\n\n![Diagram](diagram.svg)\n\n</details>',
  () => [content.querySelectorAll('base, style').length, el('summary').textContent, el('a').getAttribute('href'), el('img').getAttribute('src')],
  [0, 'Details', '#section', 'diagram.svg']);
checkDocument('read-only HTML controls keep their label text', '<form><label>Example <input autofocus></label><button>OK</button></form>',
  () => [!!el('form'), el('label').textContent.trim(), el('input').disabled, el('input').hasAttribute('autofocus'), el('button').disabled],
  [false, 'Example', true, false, true]);
checkDocument('static inline SVG keeps its shape', '<svg viewBox="0 0 16 16"><rect width="16" height="16"/></svg>',
  () => [el('svg').getAttribute('viewBox'), el('rect').getAttribute('width')], ['0 0 16 16', '16']);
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
