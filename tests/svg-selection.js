const failures = [];
let passed = 0;
const check = (name, actual, expected = true) => actual === expected ? passed++ : failures.push({name, actual, expected});
const reset = (text, view = '') => {
  getSelection().removeAllRanges(); find('');
  return render(text, 'file:///tmp/preview-test.svg', 'svg', view);
};
const decoded = async () => {
  try { await content.querySelector('.svg-preview img').decode(); return true; }
  catch { return false; }
};
const copy = () => {
  const data = new DataTransfer();
  document.dispatchEvent(new ClipboardEvent('copy', {clipboardData:data,bubbles:true,cancelable:true}));
  return data;
};
const svg = '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><title>그림 &amp; 도형 😀</title><rect width="640" height="360" fill="#2383e2"/></svg>\n';
const info = reset(svg);
check('SVG opens as Preview', info.view, 'preview');
check('SVG offers Preview then Source', info.views.join(','), 'preview,source');
check('SVG reports its dimensions', info.summary, 'SVG · 640 × 360');
check('SVG decodes as an image', await decoded());
check('SVG title is available to accessibility', content.querySelector('img').alt, '그림 & 도형 😀');
check('SVG markup is isolated from the host document', content.querySelector('svg'), null);
selectAllContent();
check('Select All in Preview copies the original SVG', copy().getData('text/plain'), svg);
check('Preview supplies image HTML for rich-text apps', copy().getData('text/html').startsWith('<img'));
reset(svg, 'source');
check('Source retains the original XML', content.querySelector('pre.source code').textContent, svg);
check('Source highlights XML syntax', !!content.querySelector('.hljs-tag'));
check('Source can find SVG text', find('rect')[1], 1);
selectAllContent();
check('Source Select All preserves the complete SVG', copy().getData('text/plain'), svg);
reset(svg);
check('Preview does not search hidden SVG markup', find('rect')[1], 0);
find('');
const image = content.querySelector('img');
reset(svg);
check('identical notifications preserve the image', content.querySelector('img') === image);
const changed = svg.replace('#2383e2', '#e74c3c');
reset(changed);
check('changed SVG reloads the image', content.querySelector('img') !== image && decodeURIComponent(content.querySelector('img').src).includes('#e74c3c'));
check('changed SVG still decodes', await decoded());

const bare = '<svg viewBox="0 0 800 400"><text x="10" y="30">한글 😀</text></svg>';
check('viewBox-only SVG reports its coordinate size', reset(bare).summary, 'SVG · viewBox 800 × 400');
check('SVG without an explicit namespace previews', await decoded());
selectAllContent();
check('namespace repair does not alter the copied file', copy().getData('text/plain'), bare);
const legacySVG = '<?xml version="1.0" encoding="UTF-16"?><svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><text y="20">한글</text></svg>';
reset(legacySVG);
check('XML originally decoded from UTF-16 previews', await decoded());
check('Preview uses the encoding of the normalized image bytes', decodeURIComponent(content.querySelector('img').src).includes('encoding="UTF-8"'));
selectAllContent();
check('Preview keeps the original XML declaration on copy', copy().getData('text/plain'), legacySVG);
check('physical SVG units are converted to CSS pixels', reset('<svg xmlns="http://www.w3.org/2000/svg" width="1in" height="2.54cm"/>').summary, 'SVG · 96 × 96');
check('one absolute dimension can use the viewBox ratio', reset('<svg xmlns="http://www.w3.org/2000/svg" width="100" viewBox="0 0 1000 500"/>').summary, 'SVG · 100 × 50');
check('relative dimensions retain viewBox metadata', reset('<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0,0,800,400"/>').summary, 'SVG · viewBox 800 × 400');
check('relative dimensions use the viewBox size', content.querySelector('img').style.height, '400px');
check('an absolute height sizes the preview without width or a viewBox', reset('<svg xmlns="http://www.w3.org/2000/svg" height="+64"/>').view, 'preview');
check('the declared height remains in CSS pixels', content.querySelector('img').style.height, '64px');
check('preview sizing includes a fallback width for one-dimensional SVG', (await svgPreviewSize())[0] > 48);
check('an element named parsererror within an SVG is valid XML', reset('<svg xmlns="http://www.w3.org/2000/svg"><parsererror/></svg>').view, 'preview');
check('unspecified dimensions have a useful summary', reset('<svg xmlns="http://www.w3.org/2000/svg"/>').summary, 'SVG image');

for (const [name, text] of [
  ['malformed XML', '<svg><g></svg>'],
  ['empty file', ''],
  ['non-SVG XML', '<html><body>not an SVG</body></html>'],
  ['wrong namespace', '<svg xmlns="urn:not-svg"/>'],
]) {
  const result = reset(text);
  check(`${name} falls back to Source`, result.view, 'source');
  check(`${name} shows an error`, !!content.querySelector('p.problem'));
  check(`${name} preserves the file`, content.querySelector('pre.source code').textContent, text);
  selectAllContent();
  check(`${name} copy excludes diagnostics`, copy().getData('text/plain'), text);
}

window.svgScriptExecuted = false;
const safeSVG = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" onload="document.getElementById(\'safe\').setAttribute(\'fill\',\'lime\')"><rect id="safe" width="64" height="64" fill="#e74c3c"/><script>window.parent.svgScriptExecuted=true;document.getElementById("safe").setAttribute("fill","blue");</script><style>body { background: red !important; }</style></svg>';
const hostBackground = getComputedStyle(document.body).backgroundColor;
reset(safeSVG);
check('SVG containing scripts still displays as an image', await decoded());
check('SVG cannot run scripts in the host', window.svgScriptExecuted, false);
check('SVG styles cannot alter the host page', getComputedStyle(document.body).backgroundColor, hostBackground);
const stale = content.querySelector('img');
render('A newer document', 'file:///tmp/newer.md', 'markdown', 'document');
stale.dispatchEvent(new Event('error'));
check('stale decode errors cannot overwrite a newer document', content.querySelector('p').textContent, 'A newer document');

if (window.webkit?.messageHandlers.selectionTest) {
  reset(svg); await decoded();
  await window.webkit.messageHandlers.selectionTest.postMessage('selectAll:');
  check('native Select All / Copy returns the SVG source', await window.webkit.messageHandlers.selectionTest.postMessage('copy:'), svg);
}

const artwork = '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="576" viewBox="0 0 400 240"><title>SVG preview</title><defs><linearGradient id="gradient"><stop stop-color="#2383e2"/><stop offset="1" stop-color="#9b59b6"/></linearGradient><circle id="dot" r="14" fill="#2383e2"/></defs><rect x="20" y="20" width="120" height="80" rx="8" fill="#e74c3c"/><circle cx="270" cy="65" r="42" fill="url(#gradient)"/><use href="#dot" x="65" y="160"/><path d="M125 170 Q200 100 285 170 T380 170" fill="none" stroke="#37352f" stroke-width="5"/><text x="20" y="220" font-size="20" fill="#37352f">SVG · 벡터 미리보기</text></svg>';
reset('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200"><rect width="1600" height="1200" fill="#2383e2"/></svg>');
await decoded();
check('fit geometry includes the full artwork and preview padding', (await svgPreviewSize()).join(','), '1648,1248');
const large = content.querySelector('img').getBoundingClientRect(), scroller = document.scrollingElement;
check('large SVG retains its original width', Math.abs(large.width - 2 - 1600) < 0.5);
check('large SVG retains its original height', Math.abs(large.height - 2 - 1200) < 0.5);
check('oversized SVG has horizontal scroll range', scroller.scrollWidth > scroller.clientWidth);
check('oversized SVG has vertical scroll range', scroller.scrollHeight > scroller.clientHeight);
scrollTo(100,100);
check('both SVG scroll axes are usable', scrollX > 0 && scrollY > 0);
scrollTo(0,0);
reset(artwork); await decoded();
const actual = content.querySelector('img').getBoundingClientRect();
check('SVG uses its original width at actual size', Math.abs(actual.width - 2 - 960) < 0.5);
check('SVG preserves its aspect ratio', Math.abs((actual.width - 2) / (actual.height - 2) - 400 / 240) < 0.02);

const setup = `find('');render(${JSON.stringify(artwork)},'file:///tmp/svg-preview.svg','svg','preview');scrollTo(0,0);const img=content.querySelector('img');await img.decode();`;
const script = setup + `
const box=img.getBoundingClientRect(), checks=[];
if(Math.abs(box.width-2-960)>0.5 || Math.abs(box.height-2-576)>0.5)throw new Error('Resizing the window changed the SVG dimensions');
const scroller=document.scrollingElement;
if(box.width+48>innerWidth && scroller.scrollWidth<=scroller.clientWidth)throw new Error('Horizontal SVG overflow is not scrollable');
if(box.height+48>innerHeight && scroller.scrollHeight<=scroller.clientHeight)throw new Error('Vertical SVG overflow is not scrollable');
const sample=(name,x,y,color,alternatives=[])=>{const point=[box.left+1+(box.width-2)*x/400,box.top+1+(box.height-2)*y/240];if(point[0]>=0&&point[0]<innerWidth&&point[1]>=0&&point[1]<innerHeight)checks.push({name,point,color,alternatives});};
sample('SVG rectangle renders',60,60,[231,76,60]);
sample('SVG local use reference renders',65,160,[35,131,226]);
sample('SVG transparency shows checkerboard',10,10,[255,255,255],[[240,240,240]]);
return {viewport:[innerWidth,innerHeight],checks};`;
return {passed,failures,snapshots:[
  {name:'svg-preview-light',script,width:1200},
  {name:'svg-preview-dark',script,width:1200,dark:true},
  {name:'svg-preview-narrow',script,width:480},
  {name:'svg-preview-small-window',script,width:480,height:360},
  {name:'svg-preview-zoom',script,width:900,zoom:1.5},
  {name:'svg-preview-source',width:900,dark:true,script:`find('');render(${JSON.stringify(artwork)},'file:///tmp/svg-source.svg','svg','source');scrollTo(0,0);return true;`},
  {name:'svg-preview-inert',width:600,script:`find('');render(${JSON.stringify(safeSVG)},'file:///tmp/svg-inert.svg','svg','preview');scrollTo(0,0);const img=content.querySelector('img');await img.decode();const r=img.getBoundingClientRect();return {viewport:[innerWidth,innerHeight],checks:[{name:'SVG script and onload cannot change the image',point:[r.x+r.width/2,r.y+r.height/2],color:[231,76,60]}]};`},
]};
