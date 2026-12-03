// SVG is an image, never inline document markup. Image-mode SVG disables scripts, interaction
// and external resources while retaining vector rendering, internal styles, filters and animation.
// https://www.w3.org/TR/SVG2/conform.html#secure-animated-mode
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const XHTML_NAMESPACE = "http://www.w3.org/1999/xhtml";

formats.svg = (text) => {
  const document = new DOMParser().parseFromString(text, "image/svg+xml");
  const svg = document.documentElement;
  const valid = !document.getElementsByTagNameNS(XHTML_NAMESPACE, "parsererror").length && svg?.localName === "svg" &&
    (!svg.namespaceURI || svg.namespaceURI === SVG_NAMESPACE);
  if (!valid) return {
    summary: "Not valid SVG",
    views: { source: () => {
      showSource(text, "xml");
      const message = window.document.createElement("p");
      message.className = "problem";
      message.textContent = "This file isn't valid SVG. Showing the source.";
      content.prepend(message);
    } },
  };

  // Some exporters omit xmlns. Supply it only for the preview; Source and Copy keep the file.
  let image = text;
  if (!svg.namespaceURI) {
    svg.setAttribute("xmlns", SVG_NAMESPACE);
    image = new XMLSerializer().serializeToString(document);
  }
  // The native read has already decoded the file. The preview re-encodes it as UTF-8.
  image = image.replace(/^(\uFEFF?<\?xml\s[^?]*?\bencoding\s*=\s*)(['"])[^'"]+\2/i, "$1$2UTF-8$2");
  const viewBox = svg.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
  const validBox = viewBox?.length === 4 && viewBox.every(Number.isFinite) && viewBox[2] > 0 && viewBox[3] > 0;
  const ratio = validBox ? viewBox[2] / viewBox[3] : 0;
  const width = svgPixels(svg.getAttribute("width")), height = svgPixels(svg.getAttribute("height"));
  const w = width ?? (height && ratio ? height * ratio : null);
  const h = height ?? (width && ratio ? width / ratio : null);
  const dimensions = w && h ? `${svgNumber(w)} × ${svgNumber(h)}`
    : validBox ? `viewBox ${svgNumber(viewBox[2])} × ${svgNumber(viewBox[3])}` : "";
  const title = [...svg.children].find((child) => child.localName === "title")?.textContent.trim() || "SVG image";
  return {
    summary: dimensions ? `SVG · ${dimensions}` : "SVG image",
    views: {
      preview: () => showSVG(image, title, w ?? (validBox ? viewBox[2] : null), h ?? (validBox ? viewBox[3] : null)),
      source: () => showSource(text, "xml"),
    },
  };
};

// Percentages and font-relative lengths depend on the viewport. Absolute lengths are CSS pixels.
function svgPixels(value) {
  const match = /^\s*(\+?\d*\.?\d+(?:e[+-]?\d+)?)\s*(px|in|cm|mm|q|pt|pc)?\s*$/i.exec(value ?? "");
  if (!match) return null;
  const scale = { px: 1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6, pt: 96 / 72, pc: 16 };
  const pixels = Number(match[1]) * (scale[match[2]?.toLowerCase() ?? "px"]);
  return pixels > 0 && Number.isFinite(pixels) ? pixels : null;
}

const svgNumber = (n) => Number(n.toFixed(2)).toLocaleString("en-US", { maximumFractionDigits: 2 });

function showSVG(text, title, width, height) {
  const figure = document.createElement("figure");
  figure.className = "svg-preview";
  const image = document.createElement("img");
  image.alt = title;
  image.draggable = false;
  if (Number.isFinite(width)) image.style.width = `${width}px`;
  if (Number.isFinite(height)) image.style.height = `${height}px`;
  image.addEventListener("error", () => {
    if (!figure.isConnected) return; // a view switch or a newer file has replaced this image
    const message = document.createElement("p");
    message.className = "problem";
    message.textContent = "This SVG couldn't be displayed. Choose Source to inspect it.";
    figure.replaceChildren(message);
  }, { once: true });
  // A UTF-8 MIME charset also handles files originally decoded from UTF-16 by the native viewer.
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(text);
  figure.append(image);
  content.replaceChildren(figure);
}

// Measure the unzoomed image and its page padding in CSS pixels. SVGs with incomplete dimensions
// need to load first so WebKit can supply the intrinsic size or its replaced-element fallback.
async function svgPreviewSize() {
  const image = content.querySelector(".svg-preview img");
  if (!image) return null;
  if (!image.style.width || !image.style.height) {
    try { await image.decode(); }
    catch { return null; }
  }
  const { width, height } = getComputedStyle(image);
  const { paddingLeft, paddingRight, paddingTop, paddingBottom } = getComputedStyle(document.body);
  return [
    parseFloat(width) + parseFloat(paddingLeft) + parseFloat(paddingRight),
    parseFloat(height) + parseFloat(paddingTop) + parseFloat(paddingBottom),
  ];
}

addEventListener("copy", (event) => {
  if (shown.format !== "svg" || shown.view !== "preview") return;
  const selection = getSelection();
  if (!selection.rangeCount || !isWholeContentSelected(selection.getRangeAt(0))) return;
  event.clipboardData.setData("text/plain", rendered.text);
  const image = content.querySelector(".svg-preview img");
  if (image) event.clipboardData.setData("text/html", image.outerHTML);
  event.preventDefault();
});
