/*
 * cin.js: reads CINs and LLPINs. No page code in here, so it can be tested alone.
 *
 *   L      17110     MH      1973   PLC    019786
 *   listed industry  state   year   type   registration number
 *   1      5         2       4      3      6              = 21 characters
 *
 *   extract(text)  -> splits a pasted block into items, one per number
 *   parse(raw)     -> says what one number means, or exactly what is wrong with it
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CIN = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- code tables

  // Some states have several codes: a registrar with its own code (PN, TZ), an older
  // code (OR, TG, UR), or a registrar opened on 16 February 2026 (MR, ME, DC, UW, WR).
  const STATES = {
    AN: ['Andaman and Nicobar Islands'], AP: ['Andhra Pradesh'], AR: ['Arunachal Pradesh'],
    AS: ['Assam'], BR: ['Bihar'], CH: ['Chandigarh'], CT: ['Chhattisgarh'],
    DN: ['Dadra and Nagar Haveli'], DD: ['Daman and Diu'], DL: ['Delhi'],
    DC: ['Delhi', 'Delhi-II registrar'], GA: ['Goa'], GJ: ['Gujarat'], HR: ['Haryana'],
    HP: ['Himachal Pradesh'], JK: ['Jammu and Kashmir'], JH: ['Jharkhand'], KA: ['Karnataka'],
    KL: ['Kerala'], LH: ['Ladakh'], LD: ['Lakshadweep'], MP: ['Madhya Pradesh'],
    MH: ['Maharashtra'], PN: ['Maharashtra', 'Pune registrar'],
    MR: ['Maharashtra', 'Mumbai-II registrar'], ME: ['Maharashtra', 'Nagpur registrar'],
    MN: ['Manipur'], ML: ['Meghalaya'], MZ: ['Mizoram'], NL: ['Nagaland'],
    OD: ['Odisha'], OR: ['Odisha', 'older code'], PY: ['Puducherry'], PB: ['Punjab'],
    RJ: ['Rajasthan'], SK: ['Sikkim'], TN: ['Tamil Nadu'], TZ: ['Tamil Nadu', 'Coimbatore registrar'],
    TS: ['Telangana'], TG: ['Telangana', 'older code'], TR: ['Tripura'],
    UP: ['Uttar Pradesh'], UW: ['Uttar Pradesh', 'second registrar'],
    UT: ['Uttarakhand'], UR: ['Uttarakhand', 'older code'],
    WB: ['West Bengal'], WR: ['West Bengal', 'Kolkata-II registrar']
  };

  // Codes people carry over from number plates and GST.
  const STATE_HINTS = {
    UK: 'Uttarakhand is UT or UR in a CIN', CG: 'Chhattisgarh is CT in a CIN',
    LA: 'Ladakh is LH in a CIN', TL: 'Telangana is TS or TG in a CIN',
    KR: 'Kerala is KL and Karnataka is KA in a CIN', GO: 'Goa is GA in a CIN',
    MU: 'Maharashtra is MH in a CIN', BH: 'Bihar is BR in a CIN', PU: 'Pune is PN and Punjab is PB in a CIN'
  };

  // Many guides expand FLC as "Financial Lease Company". It is the public-company
  // counterpart of FTC: a public company that is a subsidiary of a foreign company.
  const TYPES = {
    PTC: { name: 'Private company', isPrivate: true },
    PLC: { name: 'Public company' },
    OPC: { name: 'One Person Company', isPrivate: true },
    GOI: { name: 'Central government company' },
    SGC: { name: 'State government company' },
    NPL: { name: 'Not-for-profit company', detail: 'Section 8' },
    FTC: { name: 'Private company', detail: 'subsidiary of a foreign company', isPrivate: true },
    FLC: { name: 'Public company', detail: 'subsidiary of a foreign company' },
    PLN: { name: 'Nidhi company', detail: 'public' },
    GAP: { name: 'Public company', detail: 'limited by guarantee' },
    GAT: { name: 'Private company', detail: 'limited by guarantee', isPrivate: true },
    ULL: { name: 'Public company', detail: 'unlimited liability' },
    ULT: { name: 'Private company', detail: 'unlimited liability', isPrivate: true }
  };
  const TYPE_HINTS = {
    PVT: 'a private company is PTC', LTD: 'a public company is PLC and a private company is PTC',
    PCL: 'a public company is PLC', PRV: 'a private company is PTC',
    LLP: 'LLPs have an LLPIN such as AAA-1234, not a CIN', SEC: 'a Section 8 company is NPL'
  };

  const FIRST_YEAR = 1850; // India's first law for registering companies

  const PARTS = [
    { key: 'listing', label: 'Listing', need: 1, letters: true },
    { key: 'industry', label: 'Industry', need: 5 },
    { key: 'state', label: 'State', need: 2, letters: true },
    { key: 'year', label: 'Year', need: 4 },
    { key: 'type', label: 'Company type', need: 3, letters: true },
    { key: 'reg', label: 'Registration no.', need: 6 }
  ];
  const LLP_PARTS = [
    { key: 'series', label: 'Series', need: 3, letters: true },
    { key: 'serial', label: 'Number', need: 4 }
  ];

  const CIN_SHAPE = /^[A-Z]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/;
  const LLPIN_SHAPE = /^[A-Z]{3}\d{4}$/;

  // ---------------------------------------------------------------- cleaning

  const INVISIBLE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g;

  // Upper-case it and drop spaces, dashes, dots and slashes people type for readability.
  // NFKC turns full-width letters and digits into ordinary ones.
  function clean(raw) {
    return String(raw).normalize('NFKC').replace(INVISIBLE, '').toUpperCase()
      .replace(/[\s\-\u2010-\u2015\u2212._/'"`]/g, '');
  }

  const LEAD = /^\s*(?:(?:\d{1,5}[.)]\s*|[-*\u2022\u2013\u2014]\s+)(?=\S))?(?:(?:CIN|LLPIN)\b(?:\s*(?:NO|NUMBER)\b\.?)?\s*[:=#\-\u2013]?\s*)?/i;
  const HEADER = /^(?:s\.?\s*no\.?|sr\.?\s*no\.?|cin|llpin|cin\s*(?:\/|or|and|&)\s*llpin|cin\s*(?:no\.?|number))$/i;
  const isShaped = (c) => CIN_SHAPE.test(c) || LLPIN_SHAPE.test(c);
  const isIdLike = (c) => c.length >= 6 && /[A-Z]/.test(c) && /\d/.test(c);

  // One item per number. A line can hold more than one ("A, B") or carry other text
  // ("Reliance Industries, L17110..."). A broken number next to a good one is kept:
  // dropping it silently would hide the mistake the person came to find.
  function extract(text) {
    const items = [];
    String(text).split(/\r\n|\r|\n/).forEach((line, index) => {
      const body = line.replace(LEAD, '').trim();
      if (!body.replace(INVISIBLE, '').trim() || HEADER.test(line.trim())) return;
      const push = (raw, picked) => items.push({ line: index, raw, picked });

      if (isShaped(clean(body))) return push(body, false);

      const found = [];
      body.split(/[,;|\t]+/).map((s) => s.trim()).filter(Boolean).forEach((part) => {
        if (isShaped(clean(part))) return found.push(part);
        const words = part.split(/\s+/).map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''));
        const ids = words.filter((w) => isIdLike(clean(w)));
        if (words.some((w) => isShaped(clean(w))) || ids.length > 1) found.push(...ids);
        else if (words.length === 1 && isIdLike(clean(part))) found.push(part);
        else if (ids.length === 1 && clean(ids[0]).length >= 15) found.push(ids[0]);
      });
      if (!found.length) return push(body, false);
      found.forEach((raw) => push(raw, raw !== body));
    });
    return items;
  }

  // ---------------------------------------------------------------- parsing

  const TO_DIGIT = { O: '0', Q: '0', D: '0', I: '1', L: '1', Z: '2', S: '5', G: '6', B: '8' };
  const TO_LETTER = { 0: 'O', 1: 'I', 2: 'Z', 5: 'S', 6: 'G', 7: 'T', 8: 'B' };

  // Swap look-alikes according to what each position must be: O for 0, 1 for I ...
  function swapLookalikes(code, parts) {
    let i = 0;
    return parts.map((p) => code.slice(i, (i += p.need)).split('').map((ch) => {
      if (p.key === 'listing') return ch === '1' || ch === 'I' ? 'L' : ch === 'V' ? 'U' : ch;
      return (p.letters ? TO_LETTER[ch] : TO_DIGIT[ch]) || ch;
    }).join('')).join('');
  }

  const formatLlpin = (c) => c.slice(0, 3) + '-' + c.slice(3);
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

  // Cut a code into its parts. If letters and digits alternate the way a CIN does, cut
  // there: a missing digit then shows up in the part it belongs to instead of pushing
  // every later part out of place. Otherwise cut by position.
  function cut(code, parts) {
    const pattern = new RegExp('^' + parts.map((p, i) =>
      p.letters ? (i === 0 && p.need === 1 ? '([A-Z]?)' : '([A-Z]*)') : '(\\d*)').join('') + '$');
    const m = code.match(pattern);
    if (m) return { byShape: true, texts: m.slice(1) };
    let i = 0;
    const texts = parts.map((p, n) => code.slice(i, (i = n === parts.length - 1 ? code.length : i + p.need)));
    return { byShape: false, texts };
  }

  function strangeCharacter(code) {
    const i = Array.from(code).findIndex((ch) => !/[A-Z0-9]/.test(ch));
    if (i < 0) return null;
    const ch = Array.from(code)[i];
    return /\p{L}|\p{N}/u.test(ch)
      ? `Character ${i + 1}, “${ch}”, is from another alphabet. Retype it with plain A–Z or 0–9.`
      : `Character ${i + 1}, “${ch}”, can’t be in a CIN or LLPIN. Only A–Z and 0–9 are used.`;
  }

  // Other Indian business IDs that often end up in the same spreadsheet column.
  function otherId(c) {
    if (/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(c)) return 'This is a GSTIN (tax registration), not a CIN or LLPIN.';
    if (/^[A-Z]{5}\d{4}[A-Z]$/.test(c)) return 'This is a PAN (tax number), not a CIN or LLPIN.';
    if (/^[A-Z]{4}\d{5}[A-Z]$/.test(c)) return 'This is a TAN (tax deduction number), not a CIN or LLPIN.';
    if (/^IN[A-Z\d]{9}\d$/.test(c)) return 'This is an ISIN (a share or bond), not a CIN or LLPIN.';
    if (/^F\d{5}$/.test(c)) return 'This looks like an FCRN, the number for a foreign company with an office in India. It isn’t a CIN.';
    if (/^F[A-Z]{3}\d{4}$/.test(c)) return 'This looks like an FLLPIN, the number for a foreign LLP. It isn’t an LLPIN.';
    if (/^\d{8}$/.test(c)) return 'Eight digits is a DIN, a director’s number. A CIN has 21 characters.';
    if (/^\d{1,6}$/.test(c)) return 'This is only a registration number at most. The full CIN has 21 characters.';
    return null;
  }

  function parse(raw, options) {
    const thisYear = (options && options.year) || new Date().getFullYear();
    const code = clean(raw);
    const result = {
      raw: String(raw), code, display: code, kind: 'unknown', status: 'invalid',
      errors: [], warnings: [], parts: [], suggestion: null,
      listing: '', state: '', stateNote: '', year: '', type: '', typeNote: '', flag: '', industry: '', reg: ''
    };

    const other = otherId(code);
    const strange = strangeCharacter(code);
    if (other) { result.errors.push(other); return result; }
    if (!/\d/.test(code) && !strange) {
      result.errors.push('This doesn’t look like a CIN or LLPIN. A CIN has 21 characters, an LLPIN has 7.');
      return result;
    }
    const looksLikeLlpin = code.length <= 10 && !/^[A-Z]?\d{4}/.test(code);
    return looksLikeLlpin ? parseLlpin(result, strange) : parseCin(result, strange, thisYear);
  }

  function buildParts(parts, texts) {
    return parts.map((p, i) => ({ ...p, text: texts[i], meaning: '', bad: false }));
  }

  function parseLlpin(r, strange) {
    r.kind = 'llp';
    const { texts } = cut(r.code, LLP_PARTS);
    r.parts = buildParts(LLP_PARTS, texts);
    const [series, serial] = r.parts;
    if (strange) r.errors.push(strange);
    else if (!LLPIN_SHAPE.test(r.code)) {
      if (r.code.length !== 7) r.errors.push(`${plural(r.code.length, 'character')} long. An LLPIN has 7: three letters, then four digits.`);
      else r.errors.push('An LLPIN is three letters, then four digits, like AAA-1234.');
      series.bad = !/^[A-Z]{3}$/.test(series.text);
      serial.bad = !/^\d{4}$/.test(serial.text);
      const swapped = swapLookalikes(r.code, LLP_PARTS);
      if (r.code.length === 7 && LLPIN_SHAPE.test(swapped)) r.suggestion = formatLlpin(swapped);
      return r;
    }
    if (r.errors.length) return r;
    r.status = 'valid';
    r.display = formatLlpin(r.code);
  r.type = 'Limited Liability Partnership';
    r.listing = 'Unlisted'; // an LLP has no shares to list
    series.meaning = 'Issued in order';
    serial.meaning = 'No state or year inside';
    if (r.code[0] !== 'A') {
      r.status = 'check';
      r.flag = 'LLPINs so far start with A';
      r.warnings.push('The format is right, but the LLPINs we have seen all start with A. Check the first letter.');
    }
    return r;
  }

  function parseCin(r, strange, thisYear) {
    r.kind = 'company';
    const { byShape, texts } = cut(r.code, PARTS);
    r.parts = buildParts(PARTS, texts);
    const part = Object.fromEntries(r.parts.map((p) => [p.key, p]));
    const fail = (key, message) => { part[key].bad = true; r.errors.push(message); };

    if (strange) { r.errors.push(strange); return r; }

    // 1. Length. Say which part is short or long whenever that can be known.
    const off = r.code.length - 21;
    if (off) r.errors.push(`${r.code.length} characters. A CIN has 21, so ${Math.abs(off)} ${Math.abs(off) === 1 ? 'is' : 'are'} ${off < 0 ? 'missing' : 'extra'}.`);
    if (byShape) {
      r.parts.forEach((p) => {
        if (p.text.length === p.need) return;
        if (p.key === 'listing') fail(p.key, 'The first letter is missing. It should be L (listed) or U (unlisted).');
        else fail(p.key, `${p.label === 'Registration no.' ? 'Registration number' : p.label} has ${plural(p.text.length, p.letters ? 'letter' : 'digit')} and needs ${p.need}.`);
      });
    } else if (off) {
      return r; // the parts can't be lined up, so anything more would be a guess
    }

    // 2. Meaning of each part that has the right length.
    const ready = (key) => part[key].text.length === part[key].need;
    const wantDigits = (key, name) => {
      if (/^\d+$/.test(part[key].text)) return true;
      const start = PARTS.slice(0, PARTS.findIndex((p) => p.key === key)).reduce((n, p) => n + p.need, 0);
      const at = part[key].text.search(/\D/);
      fail(key, `${name} must be digits, but character ${start + at + 1} is the letter ${part[key].text[at]}.`);
      return false;
    };

    if (ready('listing')) {
      const t = part.listing.text;
      if (t === 'L') r.listing = 'Listed';
      else if (t === 'U') r.listing = 'Unlisted';
      else fail('listing', `Starts with “${t}”. The first letter must be L (listed) or U (unlisted).`);
      part.listing.meaning = r.listing;
    }
    if (ready('industry') && wantDigits('industry', 'The industry code')) {
      r.industry = part.industry.text;
      part.industry.meaning = 'NIC ' + r.industry;
    }
    if (ready('state')) {
      const t = part.state.text;
      const s = STATES[t];
      if (s) { r.state = s[0]; r.stateNote = s[1] || ''; part.state.meaning = s[0]; }
      else fail('state', `“${t}” isn’t a state code used in CINs${STATE_HINTS[t] ? ': ' + STATE_HINTS[t] : ''}.`);
    }
    if (ready('year') && wantDigits('year', 'The year')) {
      const y = Number(part.year.text);
      if (y > thisYear) fail('year', `The year is ${part.year.text}, which is in the future.`);
      else if (y < FIRST_YEAR) fail('year', `The year is ${part.year.text}. India had no registered companies before ${FIRST_YEAR}.`);
      else { r.year = part.year.text; part.year.meaning = 'Incorporated ' + r.year; }
    }
    if (ready('type')) {
      const t = part.type.text;
      const c = Object.hasOwn(TYPES, t) ? TYPES[t] : null;
      if (c) { r.type = c.name; r.typeNote = c.detail || ''; part.type.meaning = c.name; }
      else fail('type', `“${t}” isn’t a company type code${TYPE_HINTS[t] ? ': ' + TYPE_HINTS[t] : ''}.`);
    }
    if (ready('reg') && wantDigits('reg', 'The registration number')) {
      if (part.reg.text === '000000') fail('reg', 'The registration number can’t be all zeros.');
      else { r.reg = part.reg.text; part.reg.meaning = 'Given by the registrar'; }
    }

    // 3. Offer a fix only when it gives a fully valid CIN. The person still has to accept it.
    if (r.errors.length) {
      // Never for a missing digit: there is no way to know which one was lost.
      const guess = off ? null : swapLookalikes(r.code, PARTS);
      if (guess && guess !== r.code && isValidCin(guess, thisYear)) r.suggestion = guess;
      return r;
    }

    r.status = 'valid';
    if (r.listing === 'Listed' && TYPES[part.type.text].isPrivate) {
      r.status = 'check';
      r.flag = 'Private companies can’t list shares';
      r.warnings.push(`The format is right, but L means listed and ${part.type.text} is a private type. Private companies can’t list their shares, so check both.`);
    }
    return r;
  }

  function isValidCin(code, year) {
    const r = parseCin({ code, errors: [], warnings: [], parts: [] }, null, year);
    return !r.errors.length;
  }

  return { parse, extract, clean, STATES, TYPES, PARTS, LLP_PARTS };
});
