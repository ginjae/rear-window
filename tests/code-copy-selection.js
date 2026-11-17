const failures = [];
let passed = 0;
const check = (name, actual, expected = true) => actual === expected ? passed++ : failures.push({name, actual, expected});
const tick = () => new Promise(resolve => setTimeout(resolve, 20));
const reset = text => {
  getSelection().removeAllRanges(); find('');
  render(text, 'file:///tmp/code-copy.md', 'markdown', 'document'); scrollTo(0,0);
};
const input = '# Copy example\n\n```js\nconst greeting = "안녕 <world> & friends";\n\tconsole.log(greeting);\n```\n\n```unknown-language\nsecond block\n```\n\n    indented code\n\n```math\nx^2\n```\n\n<pre><code>raw &amp; HTML</code></pre>';
reset(input);
const buttons = [...content.querySelectorAll('.code-copy')];
check('fenced, indented and raw code blocks have buttons; math does not', buttons.length, 4);
check('copy controls have accessible names', buttons.every(b => b.getAttribute('aria-label') === 'Copy code'));
check('copy buttons do not appear in Find', find('Copy code')[1], 0);
check('code labels contain no selectable text', buttons.every(b => !b.textContent));
check('copy controls stay outside horizontally scrolling pre', buttons.every(b => b.parentElement.classList.contains('code-block') && !b.closest('pre')));

if (window.webkit?.messageHandlers.selectionTest) {
  const native = action => window.webkit.messageHandlers.selectionTest.postMessage('codeClipboard:' + action);
  await native('save');
  try {
    selectAllContent(); await tick();
    const range = getSelection().getRangeAt(0);
    const points = [getSelection().anchorNode,getSelection().anchorOffset,getSelection().focusNode,getSelection().focusOffset];
    const expected = ['const greeting = "안녕 <world> & friends";\n\tconsole.log(greeting);', 'second block', 'indented code', 'raw & HTML'];
    for (const [i, button] of buttons.entries()) {
      button.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true,cancelable:true,button:0}));
      button.click();
      for (let k=0; k<100 && button.getAttribute('aria-busy') === 'true'; k++) await tick();
      check(`code block ${i + 1} copies exactly its code`, await native('read'), expected[i]);
      check(`code block ${i + 1} confirms success`, button.dataset.state, 'copied');
    }
    check('clicking Copy preserves native selection endpoints', points.every((p,i) => p === [getSelection().anchorNode,getSelection().anchorOffset,getSelection().focusNode,getSelection().focusOffset][i]));
    check('clicking Copy preserves explicit Select All', isWholeContentSelected(range));
    const data = new DataTransfer();
    document.dispatchEvent(new ClipboardEvent('copy', {clipboardData:data,bubbles:true,cancelable:true}));
    check('ordinary Select All copy still returns original Markdown', data.getData('text/plain'), input);
    check('rich-text clipboard omits Copy controls', !data.getData('text/html').includes('code-copy'));
    check('live status confirms the copy', copyStatus.textContent, 'Code copied to clipboard.');
    buttons[0].click(); await tick();
    check('copying again succeeds', await native('read'), expected[0]);
    await new Promise(resolve => setTimeout(resolve,1900));
    check('feedback resets to Copy', buttons[0].dataset.label, 'Copy');
  } finally { await native('restore'); }
}

// Failure must offer a retry rather than claim that text reached the clipboard.
reset('```txt\nretry example\n```');
const button = content.querySelector('.code-copy'), bridge = window.webkit.messageHandlers.copyCode;
const postMessage = bridge.postMessage;
try {
  bridge.postMessage = async () => false;
  button.click(); await tick();
  check('failed writes show Retry', button.dataset.label, 'Retry');
  check('failed writes announce failure', copyStatus.textContent, "Couldn't copy code. Try again.");
} finally { bridge.postMessage = postMessage; }
check('identical reload keeps the existing Copy control', (render('```txt\nretry example\n```','file:///tmp/code-copy.md','markdown','document'), content.querySelector('.code-copy') === button));
reset('```txt\n' + 'long code line '.repeat(100) + '\n```');
const pre = content.querySelector('pre'), copyButton = content.querySelector('.code-copy');
const beforeScroll = copyButton.getBoundingClientRect().x;
pre.scrollLeft = 200;
check('Copy stays in place while code scrolls horizontally', pre.scrollLeft > 0 && copyButton.getBoundingClientRect().x === beforeScroll);

const fixture = '# Copy code\n\n```js\nconst greeting = "안녕하세요";\nconsole.log(greeting);\n```\n\n```bash\n' + 'echo "a long line that scrolls horizontally without moving the Copy button"; '.repeat(5) + '\n```\n\n    Plain code without a language';
const script = `find('');render(${JSON.stringify(fixture)},'file:///tmp/code-copy-preview.md','markdown','document');scrollTo(0,0);await new Promise(r=>setTimeout(r,30));return true;`;
return {passed, failures, snapshots:[
  {name:'code-copy-light',script,width:900},
  {name:'code-copy-dark',script,width:900,dark:true},
  {name:'code-copy-narrow',script,width:480},
  {name:'code-copy-zoom',script,width:900,zoom:1.5},
]};
