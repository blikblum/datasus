# datasus

[![NPM version](http://img.shields.io/npm/v/datasus.svg?style=flat-square)](https://www.npmjs.com/package/datasus)
[![NPM downloads](http://img.shields.io/npm/dm/datasus.svg?style=flat-square)](https://www.npmjs.com/package/datasus)

`datasus` is a JavaScript library for working with DATASUS BPA (outpatient
production bulletin) fixed-width exports. It generates consolidated (BPAC) and
individual (BPAI) records, parses exports, and reads BPAI occurrences from
consistency reports.

## Installation

```sh
npm install datasus
```

The package uses ES modules. Import its public functions from `datasus`:

```js
import { generateBPA, parseBPA, parseBPARaw, parseBPAErrorReport } from 'datasus'
```

## Generate a BPA export

```js
const exportText = generateBPA(
  {
    competence: { year: 2026, month: 7 }, // August; month is zero-based
    origin: {
      cnes: '0001234',
      name: 'Health Unit',
      abbrev: 'UNIT',
      cnpj: '12.345.678/0001-90',
    },
    destination: { name: 'Health Department', indicator: 'E' },
    appInfo: 'MYAPP',
    procedures: [
      {
        code: '03.02.04.005-6',
        cbo: '223605',
        cns: '552083124090009', // professional CNS
        date: new Date(2026, 7, 12),
        quantity: 1,
        patient: {
          cns: '123456789012345',
          name: 'Ana Lima',
          birthDate: new Date(1990, 4, 10),
          gender: 'F',
        },
      },
    ],
  },
  { consolidated: false } // emit only BPAI records
)
```

`generateBPA(data, options)` returns a 130-character header and fixed-width
production records, each terminated with CRLF. By default, **each procedure
produces both** a consolidated (`02`) and an individual (`03`) record. Set
`consolidated: false` or `individual: false` to generate only one kind.

Each generated sheet holds up to 20 entries. BPA-C groups by CNES and
competence, and BPA-I also groups by professional CNS and CBO. Groups follow
their first appearance in the input and records retain their order within each
group. Sheet numbers run from 001 to 999 for each instrument, CNES, and
competence. Assigning sheet 1000 throws a `RangeError`.

The header reports the serialized record count, the number of distinct sheets,
and a checksum of the serialized procedure codes and quantities from both
instruments. Supply `destination.indicator` as `M` for a municipality or `E`
for a state. An omitted indicator is written as a blank and is reported during
header validation. DATASUS procedure eligibility is a separate business rule.

`competence` can also be a `Date`. In the object form, `month` follows
JavaScript's zero-based month numbering. Use `Date` objects for procedure and
patient dates.

For individual records, supply either `patient.cpf` or `patient.cns`. If both are
provided, the generator emits the CPF and leaves the patient CNS field blank.

Regrouping can change BPA-I sheet and sequence numbers. Check for overlapping
record keys before importing a regenerated export over previously imported
production in BPA/SIA.

## Parse a BPA export

```js
const { header, records, statistics, errors } = parseBPA(exportText, {
  strictLineSeparators: true,
})
console.log(records.individual[0].patient.name) // 'Ana Lima'
console.log(records.individual[0].sheetNumber) // 1
console.log(header.competence) // '202608'
console.log(statistics.controlCode) // 1375
```

`parseBPA(text, options)` returns `{ header, records, statistics, errors }`. `records` contains
`{ consolidated, individual }` arrays in file order, including records with
validation errors. Both `header` and `statistics` expose `lineCount`, `sheetCount`,
and `controlCode`. The header contains the declared values plus `competence`,
`origin: { name, abbrev, document }`, `destination: { name, indicator }`, and
`appInfo`. Identifiers such as `origin.document` are strings. Counts and the
checksum are numbers when available. The parser returns `header: null` when
the header is missing, cannot be decoded, or header validation is disabled.
An individual computed statistic is `null` when malformed production makes
it unavailable.

| Option | Default | Behavior |
| --- | --- | --- |
| `validateHeader` | `true` | Require a single header on the first physical line and validate its fields and totals. Pass `false` to parse production fragments. |
| `strictLineSeparators` | `false` | Accept CRLF, LF, and CR by default. Pass `true` to require CRLF on every physical line, including the last. |

The parser skips blank lines when counting production. It checks record widths
and field formats, duplicate record keys, and BPA-I sheets shared by different
professional groups. Imported BPA-I sequences may run through 99 and may have
gaps. The header competence describes processing and can differ from the
production competence. [BPA export layout](resources/Layout_Exportacao_BPA.pdf)

Patient CPF and CNS are both optional. Supplying both reports a `patient.cpf`
error and preserves both identifiers in the parsed record. If supplied, INE
(`nationalId`) must contain ten digits, padded with zeros on the left. The
layout widths of 48 and 351 characters apply to every production competence.

Parsed dates are `Date` objects, numeric fields such as quantity and sheet number
are numbers, and most identifiers remain strings to preserve leading zeros.
Unparseable native fields become `null`; blank optional dates and flags also
become `null` without errors. Values that convert successfully remain available
even if a range or cross-field rule rejects them. Original identifier strings
remain available even when invalid.

Validation continues through every field and line. Each error contains
`lineNumber` (one-based physical line), `recordType`, `field`, `value`, and
`message`. Field paths use names such as `patient.homeless`. `field` is `null`
for a record-width error. `value` is the trimmed field string, or the full line
for a width error. Errors follow physical-line and field-layout order. Unknown
record types are reported and skipped; short and overlong recognized records
remain in the result. Non-string input still throws a `TypeError`.

```js
// Example field error:
// { lineNumber: 26, recordType: '03', field: 'patient.homeless',
//   value: '0', message: 'Expected one of: S, N' }
```

`code` identifies header and file-level validation errors when present.

| Code | Meaning |
| --- | --- |
| `HEADER_MISSING` | No header was found. |
| `HEADER_DUPLICATE` | An additional header was found. |
| `HEADER_POSITION` | The first header appears after line 1. |
| `HEADER_INVALID_LENGTH` | The header is a different width from the required 130 characters. |
| `HEADER_INVALID_FIELD` | A header field has an invalid format or value. |
| `HEADER_LINE_COUNT_MISMATCH` | The declared production record count differs from the computed count. |
| `HEADER_SHEET_COUNT_MISMATCH` | The declared sheet count differs from the computed count. |
| `HEADER_CHECKSUM_MISMATCH` | The declared checksum differs from the computed checksum. |
| `HEADER_STATISTICS_UNAVAILABLE` | Malformed production prevented a header comparison. |
| `SHEET_GROUP_CONFLICT` | A BPA-I sheet number is shared by different professional groups in the same CNES and competence. |
| `DUPLICATE_RECORD_KEY` | A record repeats a sheet identity and sequence number. |
| `INVALID_LINE_SEPARATOR` | Strict mode found a line without a CRLF terminator. |

To inspect fields without converting or validating their values, use
`parseBPARaw(text)`:

```js
const raw = parseBPARaw(exportText)
console.log(raw.individual[0].sheetNumber) // '001'
console.log(raw.individual[0].date) // '20260812'
console.log(raw.individual[0].patient.homeless) // 'N'
```

It returns `{ consolidated, individual }`, with every field represented as a
trimmed string. Leading zeros are preserved and blank or missing fields become
`''`. No line-length checks are performed: extraction uses fixed positions in
short and overlong records, ignoring characters beyond the layout. It does not
realign shifted fields or move trailing flags into their intended positions.
Unknown record types and non-string input still throw errors.

Both parsers operate on already decoded text; neither converts file encoding,
normalizes Unicode, nor repairs fields shifted by incorrect decoding.

## Parse a BPA consistency report

```js
const report = `CNES : 0001234 Health Unit
BPAI 08/2026 001/01 0302040056 223605 552083124090009 INVALID PATIENT POSTAL CODE`

const occurrences = parseBPAErrorReport(report)
console.log(occurrences[0].occurrence) // 'INVALID PATIENT POSTAL CODE'
```

`parseBPAErrorReport(text)` returns one object per BPAI occurrence, with `cnes`,
`type`, `competence` (`YYYYMM`), `sheetNumber`, `sequenceNumber`, `procedureCode`,
`cbo`, `professionalCns`, and `occurrence`. These values are strings, including
sheet and sequence numbers. The report must contain a `CNES` section before its
BPAI rows. It accepts CRLF, LF, or CR line endings, including printer reports with
page breaks and repeated headings. BPAC report rows are currently unsupported.

## Demo

The [browser demo](https://blikblum.github.io/datasus/) has two tabs. **Check errors** links
BPAI occurrences in a consistency report to patients and physical lines in a BPA export.
**View export** shows individual and consolidated records in separate, paginated tables,
with native data, raw field strings, and the original line available for each row.
Matched patients also expose these representations. Both tabs decode export files
exclusively as Windows-1252 to reproduce the positions read by the BPA program,
even when the uploaded bytes were written as UTF-8. Error reports use UTF-8 with
a Windows-1252 fallback. Both tabs display an error count and the complete
validation error list while preserving partial native records, raw field strings,
and complete decoded original lines. Record details and matched-patient cards
include their own validation errors. Unknown types do not prevent later records
from loading; short and overlong recognized records remain inspectable. Records
with malformed matching keys cannot produce accidental report matches. Files
are processed entirely in the browser and are not sent to a server.

To run the demo locally:

```sh
yarn install
yarn dev
```

Open the URL shown by Vite. To test the production build, run `yarn build:demo`
and `yarn preview:demo`. The build output is in `dist/`.

GitHub Pages deployment runs automatically on every push to `gh-pages`. You can also
start it manually from **Actions → Deploy BPA demo to GitHub Pages**. Before the
first deployment, select **Settings → Pages → Build and deployment → Source:
GitHub Actions** in the repository. The page uses the `/datasus/` path and is
available at `https://blikblum.github.io/datasus/`.

### License

Copyright © 2018-2026 Luiz Américo Pereira Câmara. This source code is licensed under the MIT license found in
the [LICENSE.txt](https://github.com/blikblum/datasus/blob/master/LICENSE.txt) file.
The documentation to the project is licensed under the [CC BY-SA 4.0](http://creativecommons.org/licenses/by-sa/4.0/)
license.

---

Made with ♥ by Luiz Américo Pereira Câmara and [contributors](https://github.com/blikblum/datasus/graphs/contributors)
