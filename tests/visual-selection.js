const failures = [];
let passed = 0;
const check = (name, condition, details = '') => condition ? passed++ : failures.push(`${name}: ${details}`);
const tick = () => new Promise(resolve => setTimeout(resolve, 30));
const reset = (markdown) => {
  wholeSelection = null;
  getSelection().removeAllRanges();
  find('');
  render(markdown, 'file:///tmp/selection-visual.md', 'markdown', 'document');
  scrollTo(0, 0);
};
const select = (start, from, end, to) => {
  wholeSelection = null;
  const range = new Range(); range.setStart(start, from); range.setEnd(end, to);
  getSelection().removeAllRanges(); getSelection().addRange(range);
  document.dispatchEvent(new Event('selectionchange'));
};
const geometry = () => [...content.querySelectorAll('p, .katex')].map(el => {
  const r = el.getBoundingClientRect(); return [r.x,r.y,r.width,r.height];
});
reset('Before $\\displaystyle\\frac{1}{2} + \\sum_{i=1}^{n} x_i$ after.\n\nAnother paragraph.');
let p = content.querySelector('p'), math = p.querySelector('.katex');
select(p.firstChild, 0, math, 0);
check('math start boundary alone is not painted', !math.classList.contains('selected'));
select(math, math.childNodes.length, p.lastChild, p.lastChild.length);
check('math end boundary alone is not painted', !math.classList.contains('selected'));
const walker = document.createTreeWalker(math.querySelector('.katex-html'), NodeFilter.SHOW_TEXT);
walker.nextNode(); const firstGlyph = walker.currentNode;
select(p.firstChild, 0, firstGlyph, 0);
check('nested empty start boundary is not painted', !math.classList.contains('selected'));
let lastGlyph = firstGlyph; while (walker.nextNode()) lastGlyph = walker.currentNode;
select(p.firstChild, 0, lastGlyph, 0);
check('end inside the last glyph paints the glyphs before it', math.classList.contains('selected'));
reset('Before $y$ after.');
const single = content.querySelector('.katex'), glyph = document.createTreeWalker(single.querySelector('.katex-html'), NodeFilter.SHOW_TEXT);
glyph.nextNode();
select(content.querySelector('p').firstChild, 0, glyph.currentNode, 0);
check('end before a formula\'s only glyph is not painted', !single.classList.contains('selected'));
select(glyph.currentNode, glyph.currentNode.length, content.querySelector('p').lastChild, 3);
check('start after a formula\'s only glyph is not painted', !single.classList.contains('selected'));
reset('Before $\\displaystyle\\frac{1}{2} + \\sum_{i=1}^{n} x_i$ after.\n\nAnother paragraph.');
p = content.querySelector('p'); math = p.querySelector('.katex');
const before = JSON.stringify(geometry());
select(p.firstChild, 0, p.lastChild, p.lastChild.length);
check('selected formula is painted', math.classList.contains('selected'));
check('selecting tall formula leaves layout unchanged', before === JSON.stringify(geometry()));
const mathRect = math.getBoundingClientRect(), glyphRect = math.querySelector('.katex-html').getBoundingClientRect();
check('formula box covers tall glyphs', mathRect.height >= glyphRect.height && mathRect.height > 30, JSON.stringify([mathRect.height, glyphRect.height]));
getSelection().collapse(p.firstChild, 0); document.dispatchEvent(new Event('selectionchange'));
check('collapsing selection clears formula highlight', !math.classList.contains('selected'));
select(p.lastChild, 0, p.lastChild, 4);
check('adjacent prose does not select formula', !math.classList.contains('selected'));
getSelection().setBaseAndExtent(p.lastChild, p.lastChild.length, p.firstChild, 0);
document.dispatchEvent(new Event('selectionchange'));
check('backwards selection paints formula', math.classList.contains('selected'));

reset('Before $\\rule{1em}{1em}$ after.');
const rule = content.querySelector('.katex');
select(rule, 0, rule, rule.childNodes.length);
check('formula drawn without text still highlights', rule.classList.contains('selected'));
select(content.querySelector('p').firstChild, 0, rule, 0);
check('textless formula boundary is not selected', !rule.classList.contains('selected'));

reset('Prefix [link text](https://example.test/) suffix\n\n- [x] completed item');
check('links do not fade selection background', getComputedStyle(content.querySelector('a')).opacity === '1');
check('selected faded task text stays readable', getComputedStyle(content.querySelector('li'), '::selection').color === getComputedStyle(document.body).color);
selectAllContent();
const range = getSelection().getRangeAt(0), original = content.firstChild;
render('Prefix [link text](https://example.test/) suffix\n\n- [x] completed item', 'file:///tmp/selection-visual.md', 'markdown', 'document');
check('identical render retains DOM and selection', content.firstChild === original && !getSelection().isCollapsed);
check('identical render retains full-file intent', isWholeContentSelected(getSelection().getRangeAt(0)));
render('New file', 'file:///tmp/selection-visual.md', 'markdown', 'document');
check('changed file clears stale full-file intent', !wholeSelection);

reset('## Target\n\n[Go to target](#target)\n\n<details open><summary>Expandable text</summary>\n\nBody\n\n</details>');
const dragClick = (el) => {
  el.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, button:0, clientX:20,clientY:20}));
  el.dispatchEvent(new PointerEvent('pointermove', {bubbles:true, buttons:1, clientX:80,clientY:20}));
  select(el.firstChild, 0, el.firstChild, el.firstChild.length);
  const event = new MouseEvent('click', {bubbles:true,cancelable:true,detail:1});
  el.dispatchEvent(event); return event;
};
check('selection drag cannot activate anchor link', dragClick(content.querySelector('a')).defaultPrevented);
check('selection drag cannot collapse summary', dragClick(content.querySelector('summary')).defaultPrevented && content.querySelector('details').open);
getSelection().removeAllRanges();
content.querySelector('summary').click();
check('normal summary activation still works', !content.querySelector('details').open);

if (window.webkit?.messageHandlers.selectionTest) {
  reset('alpha beta gamma delta'); await tick();
  const node = content.querySelector('p').firstChild;
  const point = (offset) => { const r = new Range(); r.setStart(node,offset); r.collapse(true); const box=r.getBoundingClientRect(); return [box.x,box.y+box.height/2]; };
  await window.webkit.messageHandlers.selectionTest.postMessage({from:point(0),to:point(10)});
  check('native forward drag selects requested text', getSelection().toString()==='alpha beta', getSelection().toString());
  await window.webkit.messageHandlers.selectionTest.postMessage({from:point(10),to:point(0)});
  check('native backwards drag selects requested text', getSelection().toString()==='alpha beta', getSelection().toString());
  await window.webkit.messageHandlers.selectionTest.postMessage('selectAll:');
  check('native Select All records whole-file intent', isWholeContentSelected(getSelection().getRangeAt(0)));
}

const fixture = '# Selection audit\n\nPlain text with **bold**, *italic*, ~~strikethrough~~, [a link](https://example.test/) and `inline code`.\n\n- A list item\n  - A nested item\n- [x] A finished task\n\n> A quoted paragraph\n\nTall math $\\frac{1}{2} + \\sum_{i=1}^{n} x_i$ and wrapping math $a + b + c + d + e + f + g + h + i + j + k + l + m$.\n\n$$\n\\int_0^1 x^2 dx = \\frac{1}{3}\n$$\n\n```js\nconst greeting = "hello";\nconsole.log(greeting);\n```\n\n| Name | Value |\n| --- | --- |\n| alpha | 1 |\n| beta | 2 |\n\n<details open><summary>Selectable toggle</summary>\n\nInner paragraph.\n\n</details>\n\nEnd.';
const script = `render(${JSON.stringify(fixture)}, 'file:///tmp/selection-snapshot.md', 'markdown', 'document'); selectAllContent(); await new Promise(r=>setTimeout(r,50)); return true;`;
const snapshots = [
  {name:'selection-wide',script,width:1400},
  {name:'selection-dark',script,width:1400,dark:true},
  {name:'selection-narrow',script,width:480},
  {name:'selection-zoom',script,width:1200,zoom:1.5}
];
return {passed,failures,snapshots};
