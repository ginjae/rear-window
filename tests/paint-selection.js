// Check both the selection state and its actual WebKit pixels. A valid DOM range alone misses
// WebKit's anonymous-box bugs and the native blue rectangles in otherwise empty page margins.
const failures = [];
let passed = 0;
const check = (name, condition) => condition ? passed++ : failures.push(name);
const tick = () => new Promise(resolve => setTimeout(resolve, 30));
const reset = (text, format = 'markdown', view = 'document') => {
  getSelection().removeAllRanges(); find(''); sorting = null;
  render(text, 'file:///tmp/paint-selection.' + format, format, view);
  scrollTo(0, 0);
};
const select = (node, from, to) => {
  getSelection().setBaseAndExtent(node, from, node, to);
  document.dispatchEvent(new Event('selectionchange'));
};
// Highlights hold StaticRanges, which have no text of their own.
const rangeText = (r) => { const live = new Range(); live.setStart(r.startContainer, r.startOffset); live.setEnd(r.endContainer, r.endOffset); return live.toString(); };
const paintedText = () => [...CSS.highlights.get('viewer-selection')].map(rangeText).join('');

reset('alpha **beta** gamma\n\n- Parent item\n  - Nested item');
const paragraph = content.querySelector('p'), first = paragraph.firstChild;
const original = content.innerHTML;
select(first, 1, 4);
check('partial selection paints only its characters', paintedText() === 'lph');
// Live Ranges would make WebKit update each one on every DOM change, slowing a long document.
check('selection paint holds static ranges', [...CSS.highlights.get('viewer-selection')].every(r => r instanceof StaticRange));
check('selection paint does not change rendered content', content.innerHTML === original);
check('selection paint retains native endpoints', getSelection().anchorNode === first && getSelection().anchorOffset === 1 && getSelection().focusOffset === 4);
select(first, 4, 1);
check('backwards selection paints the same characters', paintedText() === 'lph');
check('backwards selection retains its direction', getSelection().anchorOffset === 4 && getSelection().focusOffset === 1);
// A lazy block can make previously ordinary text need an inline wrapper.
const block = document.createElement('div'); block.textContent = 'Lazy content'; paragraph.append(block);
await tick();
check('lazy layout preparation retains selected text and direction', getSelection().anchorNode === first && getSelection().anchorOffset === 4 && getSelection().focusNode === first && getSelection().focusOffset === 1 && getSelection().toString() === 'lph');
find('alpha');
check('Find retains selection paint', paintedText() === 'lph' && CSS.highlights.has('find-current'));
find('');
check('clearing Find retains selection paint', paintedText() === 'lph');
select(first, 2, 2);
check('collapsed selection clears paint', !CSS.highlights.get('viewer-selection').size && !document.documentElement.classList.contains('custom-selection'));

reset('Before $\\frac{1}{2}$ after $\\frac{$');
selectAllContent(); await tick();
check('KaTeX duplicate text is excluded from text paint', ![...CSS.highlights.get('viewer-selection')].some(r => r.startContainer.parentElement.closest('.katex')));
check('invalid formula has a visible selection box', content.querySelector('.katex-error').classList.contains('selected'));
reset('A replacement file'); await tick();
check('file refresh clears detached selection paint', !CSS.highlights.get('viewer-selection').size);

reset('one,two\nalpha,beta', 'csv', 'table');
selectAllContent(); await tick();
const oldSelection = getSelection().getRangeAt(0);
paged.parent.insertAdjacentHTML('beforeend', '<tr><td class="row-number"></td><td>new row</td><td>new value</td></tr>');
await tick();
check('added rows receive selection paint', paintedText().includes('new value'));
check('added rows preserve whole-file selection intent', isWholeContentSelected(oldSelection));

const folded = JSON.stringify([Array.from({length:1001}, (_, i) => i)]);
reset(folded, 'json', 'tree');
selectAllContent(); await tick();
check('generated folded labels visibly select', content.querySelector('.size').classList.contains('selection-atom'));
getSelection().removeAllRanges(); await tick();
check('clearing selection clears generated-label paint', !content.querySelector('.selection-atom'));

reset('Before ![dot](data:image/gif;base64,R0lGODlhAQABAAAAACw=) after');
const image = content.querySelector('img'), imageText = content.querySelector('p').firstChild;
getSelection().setBaseAndExtent(imageText, 0, image, 0); await tick();
check('selection ending inside an image does not select it', !image.classList.contains('selection-atom'));
getSelection().setBaseAndExtent(imageText, 0, content.querySelector('p').lastChild, 3); await tick();
check('selection across an image selects it', image.classList.contains('selection-atom'));
getSelection().removeAllRanges(); await tick();

reset('inside');
const outside = document.createElement('div'); outside.textContent = 'outside'; document.body.append(outside);
select(outside.firstChild, 0, 7);
check('outside selection keeps native painting', !document.documentElement.classList.contains('custom-selection'));
check('outside selection clears document paint', !CSS.highlights.get('viewer-selection').size);
outside.remove();

// Snapshot scripts return safe background samples away from glyphs. The runner checks the pixels
// as well as writing PNGs, so the original cross-block flood and missing nested labels fail CI.
const fixture = '# Selection quality\n\nShort **bold** paragraph.\n\n- Parent item\n  - Nested item\n- [x] Finished task\n\n<div class="flex-fixture" style="display:flex">Flex text</div>\n\n> A quote\n\nBefore $\\frac{1}{2}$ after.\n\n$$\\int_0^1 x^2 dx$$\n\n```js\nconst value = 1;\nconsole.log(value);\n```\n\n<details open><summary>Toggle label</summary>\n\nToggle body\n\n</details>\n\nEnd.';
const script = `
find('');render(${JSON.stringify(fixture)},'file:///tmp/paint-snapshot.md','markdown','document');
scrollTo(0,0);selectAllContent();await new Promise(r=>setTimeout(r,40));
find('Short');
const rgb=value=>value.match(/[\\d.]+/g).map(Number);
const background=rgb(getComputedStyle(document.documentElement).backgroundColor);
const tint=rgb(getComputedStyle(document.documentElement).getPropertyValue('--selection-paint'));
const selected=background.map((v,i)=>tint[i]*tint[3]+v*(1-tint[3]));
// AppKit may change focus between the probe and snapshot; both selection palettes are valid.
const palettes=['--selection','--selection-inactive'].map(name=>{const c=rgb(getComputedStyle(document.documentElement).getPropertyValue(name));return background.map((v,i)=>c[i]*c[3]+v*(1-c[3]));});
const checks=[];
const sample=(name,x,y,color,alternatives=[])=>checks.push({name,point:[x,y],color,alternatives});
const textSample=(name,el)=>{const r=new Range();r.selectNodeContents(el);const box=r.getClientRects()[0];sample(name,box.x+1,box.y+1,selected,palettes);};
const p=content.querySelector('p').getBoundingClientRect(), h=content.querySelector('h1').getBoundingClientRect(), page=content.getBoundingClientRect();
sample('paragraph margin stays clear',page.left+10,(h.bottom+p.top)/2,background);
sample('unused line width stays clear',page.right-10,p.top+p.height/2,background);
textSample('paragraph text is painted',content.querySelector('p'));
textSample('nested parent label is painted',content.querySelector('li > span'));
textSample('HTML flex text is painted',content.querySelector('.flex-fixture > span'));
const display=content.querySelector('.katex-display > .katex').getBoundingClientRect();
sample('display formula width stays tight',page.right-10,display.top+display.height/2,background);
const pre=content.querySelector('pre').getBoundingClientRect();
// Sample away from the Copy button, whose hover paint depends on the system pointer position.
if(pre.top+10<innerHeight)sample('code padding stays clear',pre.right-110,pre.top+10,rgb(getComputedStyle(content.querySelector('pre')).backgroundColor));
return {viewport:[innerWidth,innerHeight],checks};`;
const tailSelection = `
find('');
render('선택할 문서입니다.\\n\\n1. 첫 번째 항목\\n2. 마지막 항목의 텍스트입니다.\\n', 'file:///tmp/paint-tail.md', 'markdown', 'document');
scrollTo(0,0);
const lastItem = content.querySelector('li:last-child');
const range = new Range();
range.selectNodeContents(lastItem);
const line = range.getClientRects()[0];
const tail = content.getBoundingClientRect().bottom;
// An endpoint outside the article makes WebKit paint the body's selection gap.
getSelection().setBaseAndExtent(lastItem.firstChild, 0, document.body, document.body.childNodes.length);
await new Promise(r => setTimeout(r,40));
const rgb = value => value.match(/[\\d.]+/g).map(Number);
const rootStyle = getComputedStyle(document.documentElement);
const background = rgb(rootStyle.backgroundColor);
const palettes = ['--selection', '--selection-inactive'].map(name => {
  const [r, g, b, alpha] = rgb(rootStyle.getPropertyValue(name));
  return [r, g, b].map((channel, i) => channel * alpha + background[i] * (1 - alpha));
});
return {viewport: [innerWidth,innerHeight], checks: [
  {name: 'last item is painted', point: [line.left + 20, line.top + 1], color: palettes[0], alternatives: [palettes[1]]},
  {name: 'padding below the document stays clear', point: [line.left + 20, tail + 30], color: background},
]};`;
const snapshots = [
  {name:'paint-tail',script:tailSelection,width:860,height:900},
  {name:'paint-wide',script,width:1200},
  {name:'paint-dark',script,width:1200,dark:true},
  {name:'paint-narrow',script,width:480},
  {name:'paint-zoom',script,width:1200,zoom:1.5},
  {name:'paint-table',width:800,script:`find('');sorting=null;render('name,value\\nalpha,1\\nbeta,2','file:///tmp/paint.csv','csv','table');selectAllContent();await new Promise(r=>setTimeout(r,40));return true;`},
  {name:'paint-tree',width:800,dark:true,script:`find('');render('{"name":"alpha","nested":{"value":42}}','file:///tmp/paint.json','json','tree');selectAllContent();await new Promise(r=>setTimeout(r,40));return true;`},
  {name:'paint-source',width:800,script:`find('');render('{"name":"alpha","value":42}','file:///tmp/paint.json','json','source');selectAllContent();await new Promise(r=>setTimeout(r,40));return true;`},
];
return {passed, failures, snapshots};
