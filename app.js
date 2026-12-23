/* app.js: the page. All CIN knowledge lives in cin.js. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const input = $('input');
  const EXAMPLE = [
    'L17110MH1973PLC019786', 'U72900KA2010PTC086596', 'L74899DL1993GOI054155', 'AAA-7625',
    'U65990UR2020PLN010656', 'U72900KA2O10PTC086596', 'L17110MH1973PLC01978', 'L01631KA2010PTC096843'
  ];
  const PAGE = 100;          // rows drawn at a time, so a huge list stays quick
  const MAX = 20000;         // numbers checked at once
  const MAX_SHARED = 100;    // numbers that fit in a link

  let rows = [];             // [{ line, raw, result, duplicateOf, id }]
  let filter = 'all';
  let shown = PAGE;
  let openRows = new Set();  // by position in the list
  let typing = false;        // the last change was a keystroke, not a paste

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const count = (n) => n.toLocaleString('en-IN');
  const clip = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s);
  const isGood = (row) => row.result.status === 'valid' || row.result.status === 'check';

  // ------------------------------------------------------------ the number, part by part

  function drawCode(parts, isLlp) {
    let i = 0;
    return `<dl class="code${isLlp ? ' llp' : ''}">` + parts.map((p) => {
      const text = clip(p.text, p.need + 3);
      const chars = Array.from(text).map((c) => `<span style="--i:${i++}">${esc(c)}</span>`).join('')
        + '<span class="slot">0</span>'.repeat(Math.max(0, p.need - text.length));
      const words = p.bad ? 'Needs fixing' : p.meaning || (p.text ? '' : ' ');
      return `<div class="part${p.bad ? ' bad' : ''}${p.text ? '' : ' blank'}" style="--n:${p.need}">
        <div class="top-half"><div class="chars" aria-label="${esc(p.text) || 'empty'}">${chars}</div><div class="rule"></div></div>
        <div class="words"><dt>${p.label}</dt><dd>${esc(words) || '&nbsp;'}</dd></div></div>`;
    }).join('') + '</dl>';
  }

  function drawStage(row) {
    const stage = $('stage-code'), title = $('stage-title'), status = $('stage-status');
    status.className = '';
    if (!row) {
      stage.innerHTML = drawCode(CIN.parse('L17110MH1973PLC019786').parts);
      stage.firstChild.classList.add('intro-run');
      title.textContent = 'Reliance Industries’ CIN, read part by part';
      status.textContent = '';
      return;
    }
    const r = row.result;
    title.textContent = `Line ${count(row.line + 1)}`;
    if (row.typing) {
      const llp = typingLlpin(r);
      status.textContent = `${r.code.length} of ${llp ? 7 : 21} characters`;
      stage.innerHTML = drawCode(partsWhileTyping(r, llp), llp);
      return;
    } else {
      status.textContent = { valid: 'Valid', check: 'Valid, but check it', invalid: 'Not valid' }[r.status];
      status.className = { valid: 'good', check: 'warn', invalid: 'bad' }[r.status];
    }
    if (!r.parts.length) { stage.innerHTML = `<p class="raw-code">${esc(clip(r.code || r.raw, 60))}</p>`; return; }
    stage.innerHTML = drawCode(r.parts, r.kind === 'llp');
  }

  // Half a number isn't a mistake, so nothing is red until a finished part is wrong.
  // A first letter other than L or U, or two letters in a row, means an LLPIN is coming.
  const typingLlpin = (r) => r.kind === 'llp' || (r.kind === 'unknown' && /^([^LU\d]|[A-Z]{2,3})$/.test(r.code));
  function partsWhileTyping(r, llp) {
    let rest = r.code;
    const parts = r.parts.length ? r.parts : (llp ? CIN.LLP_PARTS : CIN.PARTS).map((p) => ({ ...p, text: '', meaning: '', bad: false }));
    return parts.map((p) => {
      const text = rest.slice(0, p.need);
      rest = rest.slice(p.need);
      const complete = p.text === text && text.length === p.need;
      return { ...p, text, bad: complete && p.bad, meaning: complete ? p.meaning : '' };
    });
  }

  // ------------------------------------------------------------ reading the input

  const caretLine = () => input.value.slice(0, input.selectionStart).split('\n').length - 1;

  function update() {
    const all = CIN.extract(input.value);
    const items = all.slice(0, MAX);
    const line = typing && document.activeElement === input ? caretLine() : -1;
    const first = new Map();
    rows = items.map((item, index) => {
      const result = CIN.parse(item.raw);
      const row = { ...item, index, result, duplicateOf: null, typing: false };
      if (item.line === line && result.status === 'invalid' && !item.picked && result.code.length < 21
        && !(result.kind === 'llp' && result.code.length >= 7)) row.typing = true;
      if (result.code && !row.typing) {
        if (first.has(result.code)) row.duplicateOf = first.get(result.code);
        else first.set(result.code, item.line);
      }
      return row;
    });
    // A single number opens by itself: whoever checks one wants everything about it.
    if (rows.length === 1 && isGood(rows[0])) openRows.add(0);
    const current = rows.find((r) => r.line === caretLine()) || rows[0];
    drawStage(current);
    draw();
    $('line-count').textContent = !rows.length ? '' : all.length > MAX
      ? `First ${count(MAX)} of ${count(all.length)}` : `${count(rows.length)} ${rows.length === 1 ? 'number' : 'numbers'}`;
    $('clear').hidden = !input.value;
  }

  let timer;
  function updateSoon() { clearTimeout(timer); timer = setTimeout(update, rows.length > 500 ? 250 : 40); }

  // ------------------------------------------------------------ results

  function draw() {
    const has = rows.length > 0;
    document.body.classList.toggle('has-results', has);
    $('empty').hidden = has; $('filled').hidden = !has; $('tools').hidden = !has;
    if (!has) { $('announce').textContent = ''; return; }

    const good = rows.filter(isGood);
    const bad = rows.filter((r) => !isGood(r) && !r.typing);
    $('n-all').textContent = count(rows.length);
    $('n-valid').textContent = count(good.length);
    $('n-invalid').textContent = count(bad.length);
    document.querySelectorAll('[data-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === filter)));
    $('facts').textContent = facts(good);
    $('announce').textContent = `${good.length} valid, ${bad.length} not valid`;

    const list = filter === 'valid' ? good : filter === 'invalid' ? bad : rows;
    $('rows').innerHTML = list.slice(0, shown).map(drawRow).join('');
    $('none').hidden = list.length > 0;
    $('none').textContent = filter === 'valid' ? 'None of these are valid.' : 'Nothing wrong here. Every number is valid.';
    const left = list.length - shown;
    $('more').hidden = left <= 0;
    $('more').textContent = `Show ${count(Math.min(PAGE, left))} more (${count(left)} left)`;
  }

  // One line about the whole list.
  function facts(good) {
    const unique = good.filter((r) => r.duplicateOf === null).map((r) => r.result);
    const companies = unique.filter((r) => r.kind === 'company');
    const out = [];
    const llps = unique.length - companies.length;
    if (unique.length > 1 && companies.length) {
      out.push(`${count(companies.length)} ${companies.length === 1 ? 'company' : 'companies'}${llps ? `, ${count(llps)} ${llps === 1 ? 'LLP' : 'LLPs'}` : ''}`);
      const states = new Set(companies.map((r) => r.state));
      if (states.size > 1) out.push(`${states.size} states`);
      if (companies.length > 1) out.push(`oldest from ${companies.reduce((m, r) => Math.min(m, +r.year), 9999)}`);
    }
    return out.join(' · ');
  }

  // The number with its wrong parts marked.
  function markNumber(r) {
    if (r.status !== 'invalid' || !r.parts.some((p) => p.bad)) return esc(clip(r.display || r.raw, 60));
    return r.parts.map((p) => (p.bad ? `<i>${esc(clip(p.text, 24))}</i>` : esc(p.text))).join('');
  }

  const sourceUrl = (r) => `https://www.filesure.in/company/company/${encodeURIComponent(r.display)}`;

  function drawRow(row) {
    const r = row.result, open = openRows.has(row.index);
    const cell = (label, value, note, flag) => `<td role="cell" data-label="${label}">${esc(value)}${note ? `<small>${esc(note)}</small>` : ''}${flag ? `<small class="warning">${esc(flag)}</small>` : ''}</td>`;
    const status = row.typing ? ['typing', 'Keep typing'] : { valid: ['valid', 'Valid'], check: ['check', 'Valid, check it'], invalid: ['invalid', 'Not valid'] }[r.status];
    const kind = isGood(row) ? (r.kind === 'llp' ? 'LLP' : 'Company') : '';
    const number = `<td role="cell"><div class="num">${row.typing ? esc(r.code) : markNumber(r)}</div>
      <div class="meta"><span class="tag ${status[0]}">${status[1]}</span>${kind ? `<span>${kind}</span>` : ''}<span>Line ${count(row.line + 1)}</span>${
        row.duplicateOf !== null ? `<span>Repeat of line ${count(row.duplicateOf + 1)}</span>` : ''}</div></td>`;

    let middle;
    if (isGood(row)) {
      const llp = r.kind === 'llp';
      middle = cell('Type', r.type, r.typeNote, r.flag) + cell('Listing', r.listing)
        + cell('State', llp ? 'Not in an LLPIN' : r.state, r.stateNote) + cell('Year', llp ? '–' : r.year);
    } else if (row.typing) {
      const need = typingLlpin(r) ? 7 : 21;
      middle = `<td role="cell" class="wide" colspan="4">${r.code.length} of ${need} characters so far.</td>`;
    } else {
      middle = `<td role="cell" class="wide" colspan="4"><ul class="why">${r.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>${
        r.suggestion ? `<div class="fix"><span>Did you mean</span><code>${r.suggestion}</code>
          <button class="btn small" type="button" data-fix="${row.index}">Use this</button></div>` : ''}</td>`;
    }

    const canOpen = r.parts.length > 0 && !row.typing;
    const toggle = `<td role="cell" class="end">${canOpen ? `<button class="toggle" type="button" data-open="${row.index}" aria-expanded="${open}" aria-label="Details for ${esc(r.display)}">
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 8 5 5 5-5"/></svg></button>` : ''}</td>`;
    const main = `<tr role="row" class="main${open && canOpen ? ' open' : ''}" ${canOpen ? `data-row="${row.index}"` : ''}>${number}${middle}${toggle}</tr>`;
    return main + (open && canOpen ? drawDetail(row) : '');
  }

  function drawDetail(row) {
    const r = row.result;
    const url = sourceUrl(r);
    const link = (hash, text) => `<a class="btn small" target="_blank" rel="noopener" href="${url}#${hash}">${text}<span class="sr"> (opens FileSure in a new tab)</span></a>`;
    return `<tr role="row" class="detail"><td role="cell" colspan="6">
      ${r.warnings.map((w) => `<p class="warning">${esc(w)}</p><br>`).join('')}
      ${drawCode(r.parts, r.kind === 'llp')}
      ${isGood(row) ? `<div class="links"><span>Look it up on FileSure</span>${link('people', r.kind === 'llp' ? 'Partners' : 'Directors')}${link('registration', 'Address and capital')}${link('financials', 'Financials')}${link('public-documents', 'Filings')}</div>` : ''}
    </td></tr>`;
  }

  // ------------------------------------------------------------ actions

  let toastTimer;
  function toast(message, undo) {
    const box = $('toast'), button = box.querySelector('button');
    box.querySelector('span').textContent = message;
    button.hidden = !undo;
    button.onclick = () => { undo(); box.hidden = true; };
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { box.hidden = true; }, undo ? 8000 : 3500);
  }

  function setInput(value) {
    typing = false; filter = 'all'; shown = PAGE; openRows = new Set();
    input.value = value; input.setSelectionRange(0, 0); input.scrollTop = 0;
    update();
  }
  function goToResults() {
    if (window.matchMedia('(max-width: 720px)').matches && rows.length) { input.blur(); $('results').scrollIntoView(); }
  }

  function toCsv() {
    const head = ['Line', 'Number', 'Valid', 'What is wrong', 'Company or LLP', 'Type', 'Listed', 'State', 'Year', 'Industry code', 'Registration number', 'Note'];
    const body = rows.map((row) => {
      const r = row.result;
      return [row.line + 1, r.display || r.raw, isGood(row) ? 'Yes' : 'No', r.errors.join(' '),
        r.kind === 'llp' ? 'LLP' : r.kind === 'company' ? 'Company' : '', [r.type, r.typeNote].filter(Boolean).join(', '), r.listing, r.state, r.year, r.industry, r.reg,
        [...r.warnings, row.duplicateOf !== null ? `Repeat of line ${row.duplicateOf + 1}` : ''].filter(Boolean).join(' ')];
    });
    // A cell that starts with = + - @ would run as a formula in Excel, so it gets a leading quote.
    const safe = (v) => { let s = String(v); if (/^[=+\-@\t]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
    return '\uFEFF' + [head, ...body].map((line) => line.map(safe).join(',')).join('\r\n');
  }

  input.addEventListener('input', (e) => {
    typing = e.inputType === 'insertText' || e.inputType === 'deleteContentBackward' || e.inputType === 'insertCompositionText';
    openRows.clear(); shown = PAGE;
    if (e.inputType === 'insertFromPaste') { clearTimeout(timer); filter = 'all'; update(); goToResults(); } else updateSoon();
  });
  input.addEventListener('blur', () => { if (typing) { typing = false; update(); } });
  // Moving the caret to another line shows that line in the big display.
  document.addEventListener('selectionchange', () => {
    if (document.activeElement !== input || !rows.length || typing) return;
    const row = rows.find((r) => r.line === caretLine());
    if (row) drawStage(row);
  });

  $('paste').addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) return toast('Your clipboard is empty');
      const before = input.value;
      setInput(before.trim() ? before.replace(/\s*$/, '\n') + text : text);
      goToResults();
    } catch (err) { input.focus(); toast('Your browser blocked that. Paste into the box instead.'); }
  });
  $('example').addEventListener('click', () => {
    const before = input.value;
    setInput(EXAMPLE.join('\n')); goToResults();
    if (before.trim() && before !== EXAMPLE.join('\n')) toast('Your list was replaced', () => setInput(before));
  });
  $('clear').addEventListener('click', () => {
    const before = input.value;
    setInput(''); input.focus();
    if (before.trim()) toast('List cleared', () => setInput(before));
  });
  $('more').addEventListener('click', () => { shown += PAGE; draw(); });
  document.querySelector('.filters').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]'); if (!b) return;
    filter = b.dataset.filter; shown = PAGE; draw();
  });

  $('rows').addEventListener('click', (e) => {
    const fix = e.target.closest('[data-fix]');
    if (fix) {
      const row = rows[+fix.dataset.fix], before = input.value;
      const lines = before.split(/\r\n|\r|\n/);
      lines[row.line] = lines[row.line].replace(row.raw, () => row.result.suggestion);
      typing = false; input.value = lines.join('\n'); update();
      return toast(`Line ${count(row.line + 1)} changed`, () => { input.value = before; update(); });
    }
    if (e.target.closest('a') || String(window.getSelection())) return;
    const hit = e.target.closest('[data-open], [data-row]'); if (!hit) return;
    const index = +(hit.dataset.open || hit.dataset.row);
    if (openRows.has(index)) openRows.delete(index); else openRows.add(index);
    drawStage(rows[index]); draw();
    const button = document.querySelector(`[data-open="${index}"]`);
    if (button) button.focus({ preventScroll: true });
  });

  $('csv').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toCsv()], { type: 'text/csv;charset=utf-8' }));
    a.download = 'cin-check.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  // The list goes after the #, which browsers never send to a server.
  $('share').addEventListener('click', async () => {
    if (rows.length > MAX_SHARED) return toast(`A link holds up to ${MAX_SHARED} numbers. Download the CSV instead.`);
    const url = location.href.split('#')[0] + '#n=' + rows.map((r) => encodeURIComponent(clip(r.result.display || r.raw, 60))).join(',');
    try { await navigator.clipboard.writeText(url); toast('Link copied. It opens this list.'); }
    catch (err) { history.replaceState(null, '', url); toast('Copy the link from the address bar'); }
  });

  function readLink() {
    if (!location.hash.startsWith('#n=')) return '';
    try { return location.hash.slice(3).split(',').slice(0, MAX_SHARED).map(decodeURIComponent).join('\n'); } catch (err) { return ''; }
  }
  window.addEventListener('hashchange', () => { const list = readLink(); if (list) setInput(list); });
  setInput(readLink());
})();
