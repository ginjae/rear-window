// Controls live outside the scrolling <pre>; their labels are generated content so Find and
// native text selections never include UI words. Only controls we created can copy a block.
const codeCopies = new WeakMap();
const copyStatus = document.getElementById("copy-status");

function prepareCodeBlocks(blocks = content.querySelectorAll("pre"), source) {
  copyStatus.textContent = "";
  for (const pre of blocks) {
    const name = source === undefined ? "code" : "source";
    const block = document.createElement("div");
    block.className = "code-block";
    if (source === undefined) block.dataset.language = pre.dataset.language ?? "Plain Text";
    // Keep a top-level block's Markdown range on its new outer element.
    for (const key of ["start", "end"]) if (pre.dataset[key] !== undefined) {
      block.dataset[key] = pre.dataset[key];
      delete pre.dataset[key];
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "code-copy";
    button.dataset.label = "Copy";
    button.setAttribute("aria-label", `Copy ${name}`);
    button.title = `Copy ${name}`;
    button.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><g class="copy-icon"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3.5v-1h-8v8h1" stroke-linejoin="round"/></g><path class="copied-icon" d="m3 8 3.2 3.2L13 4.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    pre.before(block);
    block.append(pre, button);
    codeCopies.set(button, { pre, source, name });
  }
}

// A mouse click should preserve any text selection, including explicit whole-file selection.
content.addEventListener("pointerdown", (event) => {
  if (event.button === 0 && codeCopies.has(event.target.closest(".code-copy"))) event.preventDefault();
});

content.addEventListener("click", async (event) => {
  const button = event.target.closest(".code-copy");
  const entry = codeCopies.get(button);
  if (!entry || button.getAttribute("aria-busy") === "true") return;
  clearTimeout(entry.timer);
  button.setAttribute("aria-busy", "true");
  copyStatus.textContent = "";
  try {
    const text = entry.source ?? (entry.pre.querySelector(":scope > code") ?? entry.pre).textContent;
    if (!await window.webkit.messageHandlers.copyCode.postMessage(text)) throw new Error("Copy failed");
    if (!button.isConnected) return;
    button.dataset.state = "copied";
    button.dataset.label = "Copied";
    const subject = entry.name === "source" ? "Source" : "Code";
    button.setAttribute("aria-label", `${subject} copied. Copy again`);
    button.title = `${subject} copied`;
    copyStatus.textContent = `${subject} copied to clipboard.`;
  } catch {
    if (!button.isConnected) return;
    button.dataset.state = "error";
    button.dataset.label = "Retry";
    button.setAttribute("aria-label", "Copy failed. Try again");
    button.title = "Copy failed. Try again";
    copyStatus.textContent = "Couldn't copy code. Try again.";
  } finally {
    button.removeAttribute("aria-busy");
    if (button.isConnected) entry.timer = setTimeout(() => {
      delete button.dataset.state;
      button.dataset.label = "Copy";
      button.setAttribute("aria-label", `Copy ${entry.name}`);
      button.title = `Copy ${entry.name}`;
    }, 1800);
  }
});

function markdownSelectionHTML(range) {
  const html = document.createElement("div");
  html.append(range.cloneContents());
  for (const button of html.querySelectorAll(".code-copy")) button.remove();
  return html.innerHTML;
}
