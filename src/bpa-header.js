import { validCompetence } from './bpa-layout.js'
import { BPA_CONTROL_MODULUS } from './bpa-statistics.js'
import { normalizeNumberText, normalizeStringText } from './utils.js'

const HEADER_TYPE = '01'
const HEADER_MARKER = '#BPA#'
const widths = {
  type: 2,
  marker: 5,
  competence: 6,
  lineCount: 6,
  sheetCount: 6,
  controlCode: 4,
  originName: 30,
  originAbbrev: 6,
  originDocument: 14,
  destinationName: 40,
  destinationIndicator: 1,
  appInfo: 10,
}
const fields = Object.entries(widths)
const headerWidth = Object.values(widths).reduce((total, width) => total + width, 0)

const isNumeric = (value) => /^\d+$/.test(value)
const isControlCodeInRange = (value) =>
  value >= BPA_CONTROL_MODULUS && value < 2 * BPA_CONTROL_MODULUS

const statisticFields = {
  lineCount: ['record count', 'HEADER_LINE_COUNT_MISMATCH'],
  sheetCount: ['sheet count', 'HEADER_SHEET_COUNT_MISMATCH'],
  controlCode: ['checksum', 'HEADER_CHECKSUM_MISMATCH'],
}
const formatNumber = (value, field) => String(value).padStart(widths[field], '0')

export const isBPAHeaderLine = (line) =>
  line.startsWith(HEADER_TYPE) ||
  (line.length === headerWidth &&
    line.slice(widths.type, widths.type + widths.marker) === HEADER_MARKER)

export const serializeBPAHeader = ({ competence, origin, destination, appInfo }, statistics) => {
  const values = {
    type: HEADER_TYPE,
    marker: HEADER_MARKER,
    competence,
    lineCount: formatNumber(statistics.lineCount, 'lineCount'),
    sheetCount: formatNumber(statistics.sheetCount, 'sheetCount'),
    controlCode: formatNumber(statistics.controlCode, 'controlCode'),
    originName: normalizeStringText(origin.name),
    originAbbrev: String(origin.abbrev || ''),
    originDocument: formatNumber(normalizeNumberText(origin.cnpj || origin.cpf), 'originDocument'),
    destinationName: String(destination.name || ''),
    destinationIndicator: destination.indicator || '',
    appInfo,
  }
  const header = fields
    .map(([field, width]) => values[field].padEnd(width, ' ').slice(0, width))
    .join('')
  if (/[\r\n]/.test(header)) throw new Error('Invalid BPA header line break')
  return header
}

export const parseBPAHeader = (line, report) => {
  if (line.length !== headerWidth) {
    report(
      'header',
      line,
      'Invalid header width; expected ' + headerWidth + ' characters',
      'HEADER_INVALID_LENGTH'
    )
    return null
  }

  let start = 0
  const values = {}
  for (const [field, width] of fields) {
    values[field] = line.slice(start, start + width)
    start += width
  }
  const invalid = (field, value, message) =>
    report(field, value.trim(), message, 'HEADER_INVALID_FIELD')

  if (values.type !== HEADER_TYPE) invalid('type', values.type, 'Expected header record type 01')
  if (values.marker !== HEADER_MARKER)
    invalid('marker', values.marker, 'Expected header marker #BPA#')
  if (values.type !== HEADER_TYPE || values.marker !== HEADER_MARKER) return null

  if (!validCompetence(values.competence)) {
    invalid('competence', values.competence, 'Invalid competence; expected YYYYMM')
  }
  if (!isNumeric(values.originDocument)) {
    invalid('origin.document', values.originDocument, 'Expected fourteen numeric digits')
  }
  if (values.destinationIndicator !== 'M' && values.destinationIndicator !== 'E') {
    invalid('destination.indicator', values.destinationIndicator, 'Expected M or E')
  }

  const parsedStatistics = {}
  for (const field of Object.keys(statisticFields)) {
    const value = values[field]
    if (!isNumeric(value)) {
      invalid(field, value, 'Expected ' + widths[field] + ' numeric digits')
      parsedStatistics[field] = null
      continue
    }
    parsedStatistics[field] = Number(value)
    if (field === 'controlCode' && !isControlCodeInRange(parsedStatistics[field])) {
      invalid(field, value, 'Checksum must be between 1111 and 2221')
    }
  }

  return {
    competence: values.competence.trim(),
    ...parsedStatistics,
    origin: {
      name: values.originName.trim(),
      abbrev: values.originAbbrev.trim(),
      document: values.originDocument.trim(),
    },
    destination: {
      name: values.destinationName.trim(),
      indicator: values.destinationIndicator.trim(),
    },
    appInfo: values.appInfo.trim(),
  }
}

export const validateBPAHeader = (header, statistics, report) => {
  for (const [field, [label, mismatchCode]] of Object.entries(statisticFields)) {
    const declared = header[field]
    if (declared === null || (field === 'controlCode' && !isControlCodeInRange(declared))) continue

    const value = formatNumber(declared, field)
    if (statistics[field] === null) {
      report(
        field,
        value,
        'Could not validate ' + label + ' because of invalid production records',
        'HEADER_STATISTICS_UNAVAILABLE'
      )
    } else if (statistics[field] !== declared) {
      report(field, value, 'Invalid ' + label + ': expected ' + statistics[field], mismatchCode)
    }
  }
}
