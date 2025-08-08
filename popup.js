(function () {
  const chatEl = document.getElementById('chat');
  const btnReadSelection = document.getElementById('btnReadSelection');
  const btnReadPage = document.getElementById('btnReadPage');
  const btnPause = document.getElementById('btnPause');
  const btnResume = document.getElementById('btnResume');
  const btnStop = document.getElementById('btnStop');
  const autoSummarizeEl = document.getElementById('autoSummarize');
  const chunkSizeEl = document.getElementById('chunkSize');
  const voiceSelect = document.getElementById('voiceSelect');
  const rateEl = document.getElementById('rate');
  const pitchEl = document.getElementById('pitch');
  const volumeEl = document.getElementById('volume');
  const pasteInput = document.getElementById('pasteInput');
  const btnReadPasted = document.getElementById('btnReadPasted');
  const btnTestAudio = document.getElementById('btnTestAudio');

  let queuedSentences = [];
  let currentIndex = 0;
  let isReading = false;
  let stoppedByUser = false;
  let speakingNow = false;

  // Ensure speechSynthesis voices are ready before speaking
  let voicesReadyResolve;
  const voicesReady = new Promise((res) => { voicesReadyResolve = res; });
  function waitForVoices() {
    const v = speechSynthesis.getVoices();
    if (v && v.length) {
      voicesReadyResolve();
      return;
    }
    speechSynthesis.onvoiceschanged = () => {
      populateVoices();
      voicesReadyResolve();
    };
  }

  let settings = {
    autoSummarize: true,
    chunkSize: 3,
    voiceURI: null,
    rate: 1,
    pitch: 1,
    volume: 1,
  };

  function appendMessage(role, text, meta) {
    const msg = document.createElement('div');
    msg.className = `message ${role}`;
    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.textContent = role === 'assistant' ? 'RW' : 'You';
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    if (meta) {
      const metaEl = document.createElement('div');
      metaEl.className = 'meta';
      metaEl.textContent = meta;
      bubble.appendChild(metaEl);
    }
    bubble.appendChild(document.createTextNode(text));
    msg.appendChild(avatar);
    msg.appendChild(bubble);
    chatEl.appendChild(msg);
    chatEl.scrollTop = chatEl.scrollHeight;
  }

  function normalizeWhitespace(s) {
    return (s || '').replace(/\s+/g, ' ').trim();
  }

  function splitIntoSentences(text) {
    const t = normalizeWhitespace(text);
    if (!t) return [];
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
      try {
        const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
        const sentences = [];
        for (const { segment } of segmenter.segment(t)) {
          const s = normalizeWhitespace(segment);
          if (s) sentences.push(s);
        }
        return sentences;
      } catch {}
    }
    const parts = t.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [];
    return parts.map(s => normalizeWhitespace(s));
  }

  const STOPWORDS = new Set(('a,about,above,after,again,against,all,am,an,and,any,are,aren\'t,as,at,be,because,been,before,being,below,between,both,but,by,couldn\'t,did,didn\'t,do,does,doesn\'t,doing,don\'t,down,during,each,few,for,from,further,had,hadn\'t,has,hasn\'t,have,haven\'t,having,he,he\'d,he\'ll,he\'s,her,here,here\'s,hers,herself,him,himself,his,how,how\'s,i,i\'d,i\'ll,i\'m,i\'ve,if,in,into,is,isn\'t,it,it\'s,its,itself,let\'s,me,more,most,mustn\'t,my,myself,no,nor,not,of,off,on,once,only,or,other,ought,our,ours,ourselves,out,over,own,same,shan\'t,she,she\'d,she\'ll,she\'s,should,shouldn\'t,so,some,such,than,that,that\'s,the,their,theirs,them,themselves,then,there,there\'s,these,they,they\'d,they\'ll,they\'re,they\'ve,this,those,through,to,too,under,until,up,very,was,wasn\'t,we,we\'d,we\'ll,we\'re,we\'ve,were,weren\'t,what,what\'s,when,when\'s,where,where\'s,which,while,who,who\'s,whom,why,why\'s,with,won\'t,would,wouldn\'t,you,you\'d,you\'ll,you\'re,you\'ve,your,yours,yourself,yourselves').split(','));

  function simplifySummary(text) {
    // Meaning-focused simplifier – stays offline.
    // Steps:
    // 1) Normalize + keep important nouns/verbs.
    // 2) Shorten clauses, remove filler, convert passive → active when possible.
    // 3) Replace advanced connectors with simpler ones.
    // 4) Enforce short length and clear takeaway prefix.

    const raw = normalizeWhitespace(text);
    if (!raw) return 'In short: (no content)';

    // Basic lexical simplifications
    let s = raw
      .replace(/\btherefore\b/gi, 'so')
      .replace(/\bthus\b/gi, 'so')
      .replace(/\bconsequently\b/gi, 'so')
      .replace(/\bmoreover\b/gi, 'also')
      .replace(/\bfurthermore\b/gi, 'also')
      .replace(/\bnevertheless\b/gi, 'still')
      .replace(/\bnonetheless\b/gi, 'still')
      .replace(/\bhence\b/gi, 'so')
      .replace(/\bin order to\b/gi, 'to')
      .replace(/\bwith respect to\b/gi, 'about')
      .replace(/\bprior to\b/gi, 'before')
      .replace(/\bsubsequent to\b/gi, 'after');

    // Split into clauses, drop obvious filler phrases
    const clauses = s
      .split(/[,;:]+|\band\b|\bbut\b|\bhowever\b|\bwhich\b/i)
      .map(c => c.trim())
      .filter(Boolean)
      .filter(c => !/^(it|this|that|there) (is|are|was|were) (clear|evident|important|worth|noted)/i.test(c))
      .filter(c => c.length > 2);

    // Score clauses by informative words
    const infoValue = c => (c.match(/\b[a-z]{4,}\b/gi) || []).length - (c.match(/\b(also|very|really|just|quite|rather|maybe)\b/gi) || []).length;
    const top = clauses
      .sort((a, b) => infoValue(b) - infoValue(a))
      .slice(0, 2);

    // Compose a short summary
    let out = top.join('. ');

    // Trim length to ~30 words
    const words = out.split(/\s+/);
    if (words.length > 30) out = words.slice(0, 30).join(' ') + '…';

    // Simple active voice nudge
    out = out
      .replace(/\bcan be\b/gi, 'can')
      .replace(/\bshould be\b/gi, 'should')
      .replace(/\bis needed to\b/gi, 'needs to')
      .replace(/\bis required to\b/gi, 'must');

    // Final clarity touch
    return 'In short: ' + out;
  }

  function summarizeChunk(sentences) {
    if (!sentences || sentences.length === 0) return '';
    const freq = Object.create(null);
    const clean = s => s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
    for (const sent of sentences) {
      for (const w of clean(sent).split(/\s+/)) {
        if (!w || STOPWORDS.has(w)) continue;
        freq[w] = (freq[w] || 0) + 1;
      }
    }
    const scores = sentences.map((sent) => {
      let score = 0;
      for (const w of clean(sent).split(/\s+/)) {
        if (!w || STOPWORDS.has(w)) continue;
        score += freq[w] || 0;
      }
      const len = sent.split(/\s+/).length || 1;
      score = score / Math.sqrt(len);
      return score;
    });
    let bestIdx = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < scores.length; i++) {
      if (scores[i] > bestScore) {
        bestScore = scores[i];
        bestIdx = i;
      }
    }
    return simplifySummary(sentences[bestIdx]);
  }

  function getActiveTab() {
    return new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        resolve(tabs[0]);
      });
    });
  }

  async function requestTextFromPage(selectionOnly = false) {
    const tab = await getActiveTab();
    return new Promise((resolve) => {
      chrome.tabs.sendMessage(
        tab.id,
        { type: 'GET_SELECTED_OR_PAGE_TEXT', selectionOnly },
        async (response) => {
          const initial = response && response.ok ? (response.text || '') : '';
          if (initial && initial.trim()) {
            resolve(initial);
            return;
          }
          try {
            const results = await chrome.scripting.executeScript({
              target: { tabId: tab.id, allFrames: true },
              func: () => {
                function getSel() {
                  const s = window.getSelection();
                  return s && s.toString().trim() ? s.toString() : '';
                }
                function getNodes() {
                  const selectors = ['article','main','section','div[role="main"]','div[role="article"]'];
                  let container = null;
                  for (const sel of selectors) {
                    const el = document.querySelector(sel);
                    if (el && el.innerText && el.innerText.trim().length > 200) { container = el; break; }
                  }
                  if (!container) container = document.body;
                  return Array.from(container.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, blockquote, pre'))
                    .filter(n => n && n.innerText && n.innerText.trim())
                    .map(n => n.innerText.trim());
                }
                let t = getSel();
                if (!t) t = getNodes().join('\n');
                const seen = new Set();
                const out = [];
                for (const line of t.split('\n')) {
                  const k = line.replace(/\s+/g, ' ').trim();
                  if (k && !seen.has(k)) { seen.add(k); out.push(line); }
                }
                return out.join('\n');
              }
            });
            const combined = (results || [])
              .map(r => (r && r.result) ? String(r.result) : '')
              .filter(Boolean)
              .join('\n');
            resolve(combined);
          } catch (e) {
            resolve('');
          }
        }
      );
    });
  }

  function populateVoices() {
    const voices = speechSynthesis.getVoices();
    voiceSelect.innerHTML = '';
    
    // Add default option first
    const defaultOption = document.createElement('option');
    defaultOption.value = '';
    defaultOption.textContent = 'Default (Recommended)';
    voiceSelect.appendChild(defaultOption);

    // Add available voices
    voices.forEach((v) => {
      const opt = document.createElement('option');
      opt.value = v.voiceURI;
      opt.textContent = `${v.name} (${v.lang})`;
      if (settings.voiceURI && settings.voiceURI === v.voiceURI) opt.selected = true;
      voiceSelect.appendChild(opt);
    });
    
    // If no voice was previously selected, default to "Default"
    if (!settings.voiceURI) {
      defaultOption.selected = true;
    }
  }

  function getSelectedVoice() {
    const voices = speechSynthesis.getVoices();
    const uri = voiceSelect.value || settings.voiceURI;
    
    // If user selected a specific voice, try to use it
    if (uri) {
      const selected = voices.find(v => v.voiceURI === uri);
      if (selected) return selected;
    }
    
    // Fallback: prefer English voices, then any available
    const englishVoice = voices.find(v => v.lang.startsWith('en'));
    if (englishVoice) return englishVoice;
    
    // Last resort: any voice
    return voices[0] || null;
  }

  function speakSentence(text, onend) {
    // Cancel any existing speech first (silently)
    try {
      speechSynthesis.cancel();
    } catch {}
    
    speakingNow = true;
    appendMessage('assistant', `Speaking: "${text.substring(0, 50)}..."`, 'Debug');

    // Simple Web Speech implementation
    const utter = new SpeechSynthesisUtterance(text);
    
    // Get a reliable voice with better fallback
    const voices = speechSynthesis.getVoices();
    const selectedVoice = getSelectedVoice();
    
    // If no voice selected or voice fails, use default
    if (selectedVoice) {
      utter.voice = selectedVoice;
      appendMessage('assistant', `Using voice: ${selectedVoice.name}`, 'Debug');
    } else {
      appendMessage('assistant', 'Using default voice', 'Debug');
    }
    
    utter.rate = Math.max(0.1, Math.min(10, settings.rate));
    utter.pitch = Math.max(0, Math.min(2, settings.pitch));
    utter.volume = Math.max(0, Math.min(1, settings.volume));
    
    utter.onstart = () => { 
      appendMessage('assistant', `Web Speech started with voice: ${utter.voice?.name || 'default'}`, 'Debug');
    };
    
    utter.onend = () => { 
      speakingNow = false; 
      appendMessage('assistant', 'Web Speech ended successfully', 'Debug');
      onend && onend(); 
    };
    
    utter.onerror = (e) => { 
      speakingNow = false; 
      appendMessage('assistant', `Web Speech error: ${e.error || 'unknown'}`, 'Debug');
      onend && onend(); 
    };

    try {
      // Small delay to ensure cancel is processed
      setTimeout(() => {
        speechSynthesis.speak(utter);
      }, 50);
    } catch (e) {
      appendMessage('assistant', `Web Speech exception: ${e.message}`, 'Debug');
      speakingNow = false;
      onend && onend();
    }
  }

  function stopSpeaking() {
    stoppedByUser = true;
    try { 
      speechSynthesis.cancel(); 
      appendMessage('assistant', 'Speech cancelled by user', 'Debug');
    } catch {}
    isReading = false;
    speakingNow = false;
    currentIndex = 0;
  }

  function pauseSpeaking() {
    if (speechSynthesis.speaking && !speechSynthesis.paused) {
      speechSynthesis.pause();
    }
  }

  function resumeSpeaking() {
    if (speechSynthesis.paused) {
      speechSynthesis.resume();
    }
  }

  function* chunkGenerator(array, size) {
    for (let i = 0; i < array.length; i += size) {
      yield array.slice(i, i + size);
    }
  }

  function speakQueueWithSummaries(sentences) {
    queuedSentences = sentences;
    currentIndex = 0;
    isReading = true;
    stoppedByUser = false;
    const size = Math.max(1, Number(chunkSizeEl.value || settings.chunkSize || 3));

    const generator = chunkGenerator(queuedSentences, size);
    let chunkIdx = 0;

    function speakNextChunk() {
      if (!isReading || stoppedByUser) { isReading = false; return; }
      const { value: chunk, done } = generator.next();
      if (done) { isReading = false; return; }
      chunkIdx += 1;
      let i = 0;

      const speakNextInChunk = () => {
        if (!isReading || stoppedByUser) return;
        if (i >= chunk.length) {
          if (settings.autoSummarize) {
            const summary = summarizeChunk(chunk);
            appendMessage('assistant', summary, `Summary after ${size} sentences`);
            speakSentence(summary, () => {
              if (!isReading || stoppedByUser) return;
              // Next chunk after summary
              setTimeout(speakNextChunk, 0);
            });
            return;
          }
          setTimeout(speakNextChunk, 0);
          return;
        }
        const s = chunk[i];
        speakSentence(s, () => {
          currentIndex += 1;
          i += 1;
          // Yield to event loop to avoid dropping utterances on fast chains
          setTimeout(speakNextInChunk, 0);
        });
      };

      speakNextInChunk();
    }

    // Start after voices are ready to avoid first-utterance drop
    voicesReady.then(() => speakNextChunk());
  }

  async function handleRead(selectionOnly) {
    const text = await requestTextFromPage(selectionOnly);
    if (!text || !text.trim()) {
      appendMessage('assistant', 'No readable text found on this page. Try selecting text first or paste into the box below.');
      return;
    }
    const sentences = splitIntoSentences(text);
    if (sentences.length === 0) {
      appendMessage('assistant', 'Could not split text into sentences.');
      return;
    }
    appendMessage('user', selectionOnly ? 'Reading current selection…' : 'Reading page…');
    speakQueueWithSummaries(sentences);
  }

  async function handleReadPasted() {
    const raw = pasteInput.value || '';
    const text = normalizeWhitespace(raw);
    if (!text) {
      appendMessage('assistant', 'Paste some text first.');
      return;
    }
    const sentences = splitIntoSentences(text);
    if (sentences.length === 0) {
      appendMessage('assistant', 'Could not split pasted text into sentences.');
      return;
    }
    appendMessage('user', 'Reading pasted text…');
    speakQueueWithSummaries(sentences);
  }

  async function handleTestAudio() {
    appendMessage('user', 'Testing audio...');
    speakSentence('This is a test of the text to speech system. If you can hear this, the audio is working correctly.', () => {
      appendMessage('assistant', 'Audio test completed. Check if you heard the test message.');
    });
  }

  function loadSettings() {
    chrome.storage.sync.get(['autoSummarize', 'chunkSize', 'voiceURI', 'rate', 'pitch', 'volume'], (data) => {
      settings = {
        ...settings,
        ...data,
      };
      autoSummarizeEl.checked = Boolean(settings.autoSummarize);
      chunkSizeEl.value = String(settings.chunkSize || 3);
      rateEl.value = String(settings.rate || 1);
      pitchEl.value = String(settings.pitch || 1);
      volumeEl.value = String(settings.volume || 1);
      populateVoices();
    });
  }

  function saveSettings(partial) {
    settings = { ...settings, ...partial };
    chrome.storage.sync.set(partial);
  }

  btnReadSelection.addEventListener('click', () => handleRead(true));
  btnReadPage.addEventListener('click', () => handleRead(false));
  btnPause.addEventListener('click', () => pauseSpeaking());
  btnResume.addEventListener('click', () => resumeSpeaking());
  btnStop.addEventListener('click', () => stopSpeaking());
  btnReadPasted.addEventListener('click', () => handleReadPasted());
  btnTestAudio.addEventListener('click', () => handleTestAudio());

  autoSummarizeEl.addEventListener('change', () => saveSettings({ autoSummarize: autoSummarizeEl.checked }));
  chunkSizeEl.addEventListener('change', () => {
    const v = Math.max(1, Math.min(10, Number(chunkSizeEl.value || 3)));
    chunkSizeEl.value = String(v);
    saveSettings({ chunkSize: v });
  });
  voiceSelect.addEventListener('change', () => saveSettings({ voiceURI: voiceSelect.value || null }));
  rateEl.addEventListener('input', () => saveSettings({ rate: Number(rateEl.value) }));
  pitchEl.addEventListener('input', () => saveSettings({ pitch: Number(pitchEl.value) }));
  volumeEl.addEventListener('input', () => saveSettings({ volume: Number(volumeEl.value) }));

  if (typeof speechSynthesis !== 'undefined') {
    waitForVoices();
    speechSynthesis.onvoiceschanged = populateVoices;
  }

  loadSettings();
})(); 