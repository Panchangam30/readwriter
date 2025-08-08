// Listens for messages and returns selection or page text
(function () {
  function getSelectedText() {
    const selection = window.getSelection();
    return selection && selection.toString().trim() ? selection.toString() : "";
  }

  function getReadableNodes() {
    const selectors = [
      'article',
      'main',
      'section',
      'div[role="main"]',
      'div[role="article"]'
    ];
    let container = null;
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.innerText && el.innerText.trim().length > 200) {
        container = el;
        break;
      }
    }
    if (!container) container = document.body;

    const blockSelectors = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, pre';
    const nodes = Array.from(container.querySelectorAll(blockSelectors));
    return nodes.filter(n => n.innerText && n.innerText.trim());
  }

  function extractPageText() {
    const nodes = getReadableNodes();
    const lines = nodes.map(n => n.innerText.trim());
    const joined = lines.join('\n');
    // De-duplicate simple repeated lines
    const seen = new Set();
    const uniqueLines = [];
    for (const line of joined.split('\n')) {
      const k = line.replace(/\s+/g, ' ').trim();
      if (k && !seen.has(k)) {
        seen.add(k);
        uniqueLines.push(line);
      }
    }
    return uniqueLines.join('\n');
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return;

    if (message.type === 'GET_SELECTED_OR_PAGE_TEXT') {
      let text = getSelectedText();
      if (!text) {
        text = extractPageText();
      }
      sendResponse({ ok: true, text });
      return true;
    }

    if (message.type === 'PING') {
      sendResponse({ ok: true });
      return true;
    }
  });
})(); 