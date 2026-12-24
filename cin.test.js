// Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse: p, extract, explain, STATES, TYPES } = require('./cin.js');
const parse = (s) => p(s, { year: 2026 });
const errs = (s) => parse(s).errors.join(' | ');

test('reads a real listed company', () => {
  const r = parse('L17110MH1973PLC019786');
  assert.deepEqual([r.status, r.kind, r.listing, r.state, r.year, r.type, r.reg],
    ['valid', 'company', 'Listed', 'Maharashtra', '1973', 'Public company', '019786']);
});
test('real CINs of other types', () => {
  for (const [cin, type, state] of [
    ['U72900KA2010PTC086596', 'Private company', 'Karnataka'],
    ['L74899DL1993GOI054155', 'Central government company', 'Delhi'],
    ['U65990UR2020PLN010656', 'Nidhi company', 'Uttarakhand']]) {
    const r = parse(cin); assert.equal(r.status, 'valid', cin); assert.equal(r.type, type); assert.equal(r.state, state);
  }
});
test('every state and type code is accepted', () => {
  for (const s in STATES) assert.equal(parse(`U72900${s}2026PLC000001`).status, 'valid', s);
  for (const t in TYPES) assert.equal(parse(`U72900MH2010${t}000001`).status, 'valid', t);
});
test('object property names are not codes', () => {
  assert.equal(parse('U72900MH2010XXX000001').status, 'invalid');
});
test('LLPINs, with or without the dash', () => {
  for (const s of ['AAA-7625', 'aaa7625', ' AAA – 7625 ', 'ACB-7596']) {
    const r = parse(s); assert.equal(r.status, 'valid', s); assert.equal(r.kind, 'llp'); assert.match(r.display, /^[A-Z]{3}-\d{4}$/);
  }
  assert.equal(parse('ZZZ-1234').status, 'check');
  assert.equal(parse('AAA-I234').suggestion, 'AAA-1234');
  assert.match(errs('AAA-12345'), /8 characters/);
  assert.match(errs('AAA-123'), /6 characters/);
  assert.match(errs('AA-1234'), /6 characters/);
  assert.equal(parse('AA-1234').kind, 'llp');
});
test('tidies case, spaces, dashes, hidden and full-width characters', () => {
  for (const s of ['l17110mh1973plc019786', 'L17110 MH 1973 PLC 019786', 'L17110-MH-1973-PLC-019786',
    '\u200BL17110MH1973PLC019786\uFEFF', 'Ｌ17110MH1973PLC019786'])
    assert.equal(parse(s).status, 'valid', s);
});
test('names the part that is short or long', () => {
  assert.match(errs('L17110MH1973PLC01978'), /20 characters.*1 is missing.*Registration number has 5 digits/);
  assert.match(errs('L1711MH1973PLC019786'), /Industry has 4 digits/);
  assert.match(errs('17110MH1973PLC019786'), /first letter is missing/);
  assert.match(errs('L17110MH1973PLC0197866'), /22 characters.*1 is extra.*7 digits/);
  assert.match(errs('L1711MH1973PLC0197866'), /Industry has 4 digits.*Registration number has 7/); // 21 long, still wrong
  assert.match(errs('L17110MH197PLC019786'), /Year has 3 digits/);
});
test('names the part that is wrong', () => {
  assert.match(errs('X17110MH1973PLC019786'), /Starts with “X”/);
  assert.match(errs('L17110XX1973PLC019786'), /“XX” isn’t a state code/);
  assert.match(errs('L17110UK1973PLC019786'), /Uttarakhand is UT or UR/);
  assert.match(errs('L17110MH2027PLC019786'), /future/);
  assert.match(errs('L17110MH1773PLC019786'), /before 1850/);
  assert.match(errs('U72900KA2010PVT086596'), /private company is PTC/);
  assert.match(errs('L17110MH1973PLC000000'), /all zeros/);
  assert.equal(parse('X17110ZZ2099ABC000000').errors.length, 5);
});
test('O typed for 0 is explained and a fix is offered', () => {
  const r = parse('U72900KA2O10PTC086596');
  assert.match(r.errors[0], /character 10 is the letter O/); // position in the whole CIN
  assert.equal(r.suggestion, 'U72900KA2010PTC086596');
  assert.equal(parse('117110MH1973PLC019786').suggestion, 'L17110MH1973PLC019786');
});
test('a missing digit is never guessed', () => {
  assert.equal(parse('L17110MH1973PLC01978').suggestion, null);
});
test('no fix is offered when it would still be invalid', () => {
  assert.equal(parse('U72900XX2O10PTC086596').suggestion, null);
});
test('letters from another alphabet are caught', () => {
  assert.match(errs('L17110МH1973PLC019786'), /another alphabet/); // Cyrillic М
});
test('listed + private is valid but flagged', () => {
  const r = parse('L01631KA2010PTC096843'); assert.equal(r.status, 'check'); assert.equal(r.warnings.length, 1);
});
test('an OPC with an old year is fine: private companies can convert and keep their year', () => {
  assert.equal(parse('U72900MH2005OPC123456').status, 'valid');
});
test('recognises other business IDs', () => {
  assert.match(errs('27AAACR5055K1Z7'), /GSTIN/); assert.match(errs('AAACR5055K'), /PAN/);
  assert.match(errs('00001695'), /DIN/); assert.match(errs('F01234'), /FCRN/);
  assert.match(errs('INE002A01018'), /ISIN/); assert.match(errs('hello'), /doesn’t look like/);
});
test('extract: numbering, labels, headers, blanks', () => {
  const items = extract('CIN\n\n1. L17110MH1973PLC019786\n2) AAA-7625\r\n• CIN: U72900KA2010PTC086596\n   \nCIN No. L74899DL1993GOI054155');
  assert.deepEqual(items.map((i) => i.raw), ['L17110MH1973PLC019786', 'AAA-7625', 'U72900KA2010PTC086596', 'L74899DL1993GOI054155']);
  assert.deepEqual(items.map((i) => i.line), [2, 3, 4, 6]);
});
test('extract: company names and spreadsheet rows', () => {
  for (const s of ['Reliance Industries, L17110MH1973PLC019786, 400021', 'Reliance (L17110MH1973PLC019786)', 'Reliance\tL17110MH1973PLC019786'])
    assert.deepEqual(extract(s).map((i) => i.raw), ['L17110MH1973PLC019786'], s);
  assert.equal(extract('L17110 MH 1973 PLC 019786').length, 1);
});
test('extract: a broken number beside a good one is not dropped', () => {
  for (const sep of [', ', ' ', ';', '\t'])
    assert.equal(extract('L17110MH1973PLC019786' + sep + 'U7290KA2010PTC086596').length, 2, sep);
  assert.equal(extract('Acme Ltd, U7290KA2010PTC086596')[0].raw, 'U7290KA2010PTC086596');
});
test('a CIN inside a longer run of characters is not pulled out', () => {
  assert.equal(parse(extract('XL17110MH1973PLC019786')[0].raw).status, 'invalid');
});
test('does not crash on junk', () => {
  for (const s of ['', ' ', '🎉🎉', '<img src=x onerror=alert(1)>', 'A'.repeat(1e5), '1'.repeat(21), 'constructor', '\u0000'])
    { extract(s).forEach((i) => parse(i.raw)); parse(s); }
});
test('10,000 lines in under a second', () => {
  const text = Array(10000).fill('L17110MH1973PLC019786').join('\n');
  const t = Date.now(); extract(text).forEach((i) => parse(i.raw)); assert.ok(Date.now() - t < 1000);
});
test('L or U and a digit is a CIN from the second character', () => {
  for (const s of ['U7', 'U72', 'U722', 'L171']) assert.equal(parse(s).kind, 'company', s);
});
test('extract: a CIN typed with spaces stays one number, even when it is wrong or unfinished', () => {
  for (const s of ['L17110 MH1973 PLC01978', 'L17110 MH2O73 PLC019786', 'L17110 MH1973', 'L17110 MH 1973 PLC 01978'])
    assert.deepEqual(extract(s).map((i) => i.raw), [s]);
});
test('extract: other columns of a spreadsheet row are not reported as mistakes', () => {
  assert.deepEqual(extract('Reliance\tL17110MH1973PLC019786\t27AAACR5055K1Z7\tAAACR5055K\t08-May-1973\tinfo1@ril.com').map((i) => i.raw), ['L17110MH1973PLC019786']);
  assert.equal(extract('27AAACR5055K1Z7').length, 1); // alone on a line it is still explained
});
test('a letter from another alphabet marks the part it is in', () => {
  assert.deepEqual(parse('L17110МH1973PLC019786').parts.filter((x) => x.bad).map((x) => x.key), ['state']);
});
test('neither Telangana code is called older: sources disagree', () => {
  assert.equal(parse('U72200TG2015PTC123456').stateNote, ''); assert.equal(parse('U72200TS2024PTC123456').stateNote, '');
});
test('explain: plain sentence and facts, only from what the number holds', () => {
  const e = (s) => explain(p(s, { year: 2026 }), { year: 2026 });
  assert.equal(e('L17110MH1973PLC019786').sentence, 'A public company from Maharashtra, registered in 1973. Listed on a stock exchange.');
  assert.match(e('U72900MH2010FTC000001').sentence, /^A private company \(subsidiary of a foreign company\) from/);
  assert.match(e('U72900MH2010OPC000001').sentence, /^A One Person Company from/);
  const age = (s) => e(s).facts.find((f) => f.label === 'Age').value;
  assert.equal(age('L17110MH1973PLC019786'), 'About 53 years');
  assert.equal(age('U72900KA2025PTC086596'), 'About 1 year');
  assert.equal(age('U72900KA2026PTC086596'), 'Registered this year');
  assert.match(e('ACC-0023').sentence, /limited liability partnership/);
  assert.ok(!e('ACC-0023').facts.some((f) => ['Age', 'State'].includes(f.label)));
  assert.equal(e('L17110MH1973PLC01978'), null);
  for (const t in TYPES) assert.ok(e(`U72900MH2010${t}000001`).facts.find((f) => f.label === 'Company type').note, t);
});

const raws = (s) => extract(s).map((i) => i.raw);
test('a date is never read as an LLPIN', () => {
  for (const s of ['AUG 2023', 'Aug-2023', 'aug2023', 'APR 2024', 'August 2023', '15 Aug 2023', '15/08/2023', '2023-08-15', '15-Aug-23', 'Aug 15 2023', 'FY 2023-24', 'FY2023-24']) {
    assert.equal(parse(s).status, 'invalid', s); assert.match(errs(s), /date/, s);
  }
  assert.equal(parse('AUG-1234').status, 'valid'); // not a year, so it can be a real series
});
test('dates in a spreadsheet row are left out, and listed as skipped', () => {
  for (const d of ['AUG 2023', 'Aug-2023', 'August 2023', '15 Aug 2023', '15/08/2023', '08-May-1973']) {
    const items = extract(`Reliance\tL17110MH1973PLC019786\t${d}`);
    assert.deepEqual(items.map((i) => i.raw), ['L17110MH1973PLC019786'], d); assert.deepEqual(items[0].skipped, [d]);
    assert.deepEqual(raws(`${d}\tAAA-7625`), ['AAA-7625'], d);
  }
});
test('ordinary words before a year or number are not an LLPIN', () => {
  for (const s of ['Act 2013', 'Companies Act 2013', 'Air 2000', 'ABC\t1234']) assert.equal(parse(s).status, 'invalid', s);
  assert.deepEqual(raws('Foo Ltd\tL17110MH1973PLC019786\tAct 2013\tINR 5000'), ['L17110MH1973PLC019786']);
  for (const s of ['AAA 7625', 'aaa 7625', 'AAA – 7625']) assert.equal(parse(s).status, 'valid', s);
});
test('a broken number after a name is never dropped', () => {
  assert.deepEqual(raws('AAA-7625, Foo LLP AAA-123'), ['AAA-7625', 'AAA-123']);
  assert.deepEqual(raws('AAA-7625, Foo LLP AAA-12'), ['AAA-7625', 'AAA-12']);
  assert.deepEqual(raws('AAA-7625, Foo, AAC-4'), ['AAA-7625', 'AAC-4']);
  assert.deepEqual(raws('AAA-7625, Foo LLP AAA-I234'), ['AAA-7625', 'AAA-I234']);
  assert.deepEqual(raws('L17110MH1973PLC019786, Foo Ltd U7290KA201'), ['L17110MH1973PLC019786', 'U7290KA201']);
  assert.deepEqual(raws('AAA-7625, Foo LLP AAA 123'), ['AAA-7625', 'AAA 123']);
});
test('a CIN typed with spaces is found beside a name, right or wrong', () => {
  const good = 'L17110 MH 1973 PLC 019786';
  for (const s of [`Reliance ${good}`, `${good} Reliance`, `Reliance Industries Ltd ${good} 400021`, `3i Infotech\t${good}\tAug 2023`, `Reliance (${good})`])
    assert.deepEqual(raws(s), [good], s);
  assert.deepEqual(raws(`${good} ${good}`), [good, good]);
  assert.deepEqual(raws('Reliance L17110 MH 1973 PLC 01978'), ['L17110 MH 1973 PLC 01978']);
  assert.deepEqual(raws('Reliance L17110 MH 1973 PLC 01978 Mumbai'), ['L17110 MH 1973 PLC 01978']);
  assert.deepEqual(raws('Reliance L17110 MH 2O73 PLC 019786, Aug 2023'), ['L17110 MH 2O73 PLC 019786']);
  assert.deepEqual(raws('Foo LLP AAA 7625'), ['AAA 7625']); assert.deepEqual(raws('Foo LLP AAA - 7625'), ['AAA - 7625']);
});
test('slashes and links', () => {
  assert.deepEqual(raws('AAA-7625/ACC-0023'), ['AAA-7625', 'ACC-0023']);
  assert.deepEqual(raws('https://www.filesure.in/company/reliance-industries-limited/L17110MH1973PLC019786'), ['L17110MH1973PLC019786']);
});
test('table headings are skipped; a line with no number says so', () => {
  assert.deepEqual(raws('Name\tCIN\tDate\nReliance\tL17110MH1973PLC019786\tAug 2023'), ['L17110MH1973PLC019786']);
  assert.match(errs(raws('Foo Ltd\tAug 2023')[0]), /No CIN or LLPIN in this line/);
  assert.match(errs(raws('Foo Ltd, 27AAACR5055K1Z7')[0]), /GSTIN/);
});
test('each item knows where it sits, so a fix changes the right one', () => {
  const line = '2. Foo AAA-1234, L17110MH1973PLC019786 , AAA-I234';
  for (const i of extract(line)) assert.equal(line.slice(i.at, i.at + i.raw.length), i.raw);
});
