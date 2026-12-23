# CIN checker

Paste CINs and LLPINs, one per line. See which are valid, exactly what is wrong with the rest, and what each one says: company or LLP, listed or not, state, year and company type.

Built by Nithin as a take-home project for FileSure, with Claude. Not an official FileSure page.

- **Live page:** https://cin-checker-nithin.netlify.app
- **AI chats:** [Building the CIN checker with Claude](https://claude.ai/share/3da5c2a2-25b5-4693-b192-c28443376d4d)

## Run it

Open `index.html` in a browser. There is nothing to install or build. To run the tests (Node 18 or later):

    node --test

## Files

| File | What it does |
|---|---|
| `cin.js` | All the CIN and LLPIN rules. `extract` splits pasted text into numbers, `parse` reads one number. No page code. |
| `app.js` | The page: input, live display, results, CSV, links. |
| `styles.css`, `index.html` | Design and markup. |
| `cin.test.js` | Tests for the rules, including awkward input. |

## Decisions

- **"Valid" means the number is built correctly.** It doesn't prove the company exists, and the page says so. Each valid number links to its FileSure page for directors, financials and filings. A CIN contains none of those, so the page doesn't pretend it does.
- **Listed + private (`L…PTC…`) is "Valid, check it".** The format is right, but private companies can't list shares.
- **Fixes are offered, never applied silently,** and only for look-alikes such as O for 0. A missing digit is never guessed.
- **A broken number beside a good one on the same line is kept,** not dropped.
- **An OPC with a year before 2013 is not flagged.** An older private company can convert to an OPC and keeps its year.
- **The industry code is shown but not translated.** The same code means different things in the 2004 and 2008 lists, and a CIN doesn't say which was used.
- **The list never leaves the browser.** Shared links keep it after the `#`, which browsers don't send to servers.

## Where the rules come from

- State codes, including the February 2026 registrar codes (MR, ME, DC, UW, WR): [FalconEbiz's list](https://www.falconebiz.com/blogs/cin-number-meaning-format-and-state-codes-explained.html). The registrar split itself is confirmed by the [government press release](https://pib.gov.in/PressReleasePage.aspx?PRID=2210213).
- `FLC` is often explained as "Financial Lease Company". FalconEbiz lists it as a public company that is a subsidiary of a foreign company, matching `FTC` for private ones. That reading is used here.
- `PLN` (Nidhi) is missing from most guides but appears in real CINs, for example [U65990UR2020PLN010656](https://www.zaubacorp.com/company/U65990UR2020PLN010656).
- LLPIN format: [MCA's list of LLPs](https://www.mca.gov.in/Ministry/pdf/List%20of%20LLPs-2012.pdf).

Fonts: Geist and Geist Mono, SIL Open Font License (`fonts/OFL-LICENSE.txt`).
