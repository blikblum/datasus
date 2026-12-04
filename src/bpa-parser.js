import { isBPAHeaderLine, parseBPAHeader, validateBPAHeader } from './bpa-header.js'
import { BPA_LAYOUTS, BPA_LINE_SEPARATOR, readBPAField, validCompetence } from './bpa-layout.js'
import { createBPAStatistics } from './bpa-statistics.js'

const setField = (entry, field, value) => {
  const [parent, child] = field.split('.')
  if (child) {
    if (!entry[parent]) entry[parent] = {}
    entry[parent][child] = value
  } else {
    entry[parent] = value
  }
}

const extractFields = (line, layout) => {
  const entry = {}
  const slices = layout.fields.map((rule) => {
    const slice = readBPAField(line, rule)
    setField(entry, rule.field, slice.trim())
    return slice
  })
  return { entry, slices }
}

const parseDate = (value) => {
  if (!/^\d{8}$/.test(value)) return null
  const year = Number(value.slice(0, 4))
  const month = Number(value.slice(4, 6))
  const day = Number(value.slice(6, 8))
  const result = new Date(0)
  result.setFullYear(year, month - 1, day)
  result.setHours(0, 0, 0, 0)
  return year > 0 &&
    result.getFullYear() === year &&
    result.getMonth() === month - 1 &&
    result.getDate() === day
    ? result
    : null
}

const validateEntry = (rawEntry, slices, layout, report) => {
  const entry = {}
  layout.fields.forEach((rule, index) => {
    const slice = slices[index]
    const value = slice.trim()
    let nativeValue = value
    const error = (message) => report(rule.field, value, message)
    const digits = /^\d+$/.test(value)

    if (rule.native === 'number') nativeValue = digits ? Number(value) : null
    if (rule.native === 'date') nativeValue = parseDate(value)
    if (rule.native === 'flag') nativeValue = value === 'S' ? true : value === 'N' ? false : null
    setField(entry, rule.field, nativeValue)

    if (!value) {
      if (rule.required) {
        error('Required field')
      }
      return
    }
    if (rule.native === 'date') {
      if (!nativeValue) error('Invalid date; expected YYYYMMDD')
    } else if (rule.numeric && !digits) {
      error('Must contain only digits')
    } else if (rule.zeroPadded && (value.length !== rule.width || slice !== value)) {
      error('Must contain ' + rule.width + ' digits, padded with zeros on the left')
    } else if (rule.fullWidth && value.length !== rule.width) {
      error('Must contain ' + rule.width + ' digits')
    }
    if (rule.competence && !validCompetence(value)) {
      error('Invalid competence; expected YYYYMM')
    }
    if (rule.padding === 'right' && slice !== value.padEnd(rule.width, ' ')) {
      error('Must be padded with spaces on the right')
    }
    if (rule.alphanumeric && !/^[\p{L}\p{M}0-9 ]+$/u.test(value)) {
      error('Must contain only letters, digits, and spaces')
    }
    if (rule.values && !rule.values.includes(value)) {
      error('Expected one of: ' + rule.values.join(', '))
    }
    if (rule.range && digits && (Number(value) < rule.range[0] || Number(value) > rule.range[1])) {
      error('Must be between ' + rule.range[0] + ' and ' + rule.range[1])
    }
    if (rule.field === 'patient.ethnicity' && rawEntry.patient.race !== '05') {
      error('Must be blank unless patient.race is 05')
    }
    if (rule.field === 'patient.cpf' && rawEntry.patient.cns) {
      error('Must be blank when patient.cns is supplied')
    }
  })
  return entry
}

const visitRecords = (text, onRecord, onUnknown) => {
  if (typeof text !== 'string') throw new TypeError('BPA export must be a string')
  text.split(/\r\n|\n|\r/).forEach((rawLine, index) => {
    const line = rawLine.replace(/^\uFEFF/, '')
    if (!line.trim() || line.startsWith('01#BPA#')) return
    const recordType = line.slice(0, 2)
    const layout = BPA_LAYOUTS[recordType]
    if (layout) onRecord(line, index + 1, recordType, layout)
    else onUnknown(line, index + 1, recordType)
  })
}

export const parseBPARaw = (text) => {
  const records = { consolidated: [], individual: [] }
  visitRecords(
    text,
    (line, lineNumber, recordType, layout) => {
      records[layout.group].push(extractFields(line, layout).entry)
    },
    (line, lineNumber) => {
      throw new Error('Unknown BPA record type at line ' + lineNumber)
    }
  )
  return records
}

export const parseBPA = (text, { validateHeader = true, strictLineSeparators = false } = {}) => {
  if (typeof text !== 'string') throw new TypeError('BPA export must be a string')

  const records = { consolidated: [], individual: [] }
  const errors = []
  const statisticsCollector = createBPAStatistics(() => {
    // Record validation below reports the fields that made the statistics unavailable.
  })
  const reportAt = (lineNumber, recordType) => (field, value, message, code) => {
    const error = { lineNumber, recordType, field, value, message }
    if (code) error.code = code
    errors.push(error)
  }
  const recordKeys = new Set()
  const individualSheets = new Map()
  const conflictingSheets = new Set()
  let header = null
  let headerLineNumber = null

  const lines = text.split(/(\r\n|\n|\r)/)
  for (let index = 0; index < lines.length; index += 2) {
    const separator = lines[index + 1]
    if (lines[index] === '' && separator === undefined) break
    const line = lines[index].replace(/^\uFEFF/, '')
    const lineNumber = index / 2 + 1
    const recordType = line.slice(0, 2)
    const report = reportAt(lineNumber, recordType)

    if (strictLineSeparators && separator !== BPA_LINE_SEPARATOR) {
      report(
        'lineSeparator',
        separator || '',
        'Expected CRLF line terminator',
        'INVALID_LINE_SEPARATOR'
      )
    }
    if (!line.trim()) continue

    if (isBPAHeaderLine(line)) {
      if (!validateHeader) continue
      const reportHeader = reportAt(lineNumber, '01')
      if (headerLineNumber !== null) {
        reportHeader('header', line, 'Duplicate BPA header', 'HEADER_DUPLICATE')
      } else {
        headerLineNumber = lineNumber
        if (lineNumber !== 1) {
          reportHeader('header', line, 'BPA header must be on the first line', 'HEADER_POSITION')
        }
        header = parseBPAHeader(line, reportHeader)
      }
      continue
    }

    const layout = BPA_LAYOUTS[recordType]
    if (!layout) {
      report('type', recordType, 'Unknown BPA record type')
      statisticsCollector.add(line)
      continue
    }
    if (line.length !== layout.width) {
      report(
        null,
        line,
        'Invalid ' +
          layout.group +
          ' entry width; expected ' +
          layout.width +
          ' characters, received ' +
          line.length
      )
    }
    const { entry, slices } = extractFields(line, layout)
    let validSheet = true
    let validSequence = true
    const parsed = validateEntry(entry, slices, layout, (field, value, message) => {
      if (layout.sheetFields.includes(field)) validSheet = false
      if (field === 'sequenceNumber') validSequence = false
      report(field, value, message)
    })
    records[layout.group].push(parsed)

    const identity = statisticsCollector.add(line, validSheet)
    if (!identity) continue
    const { sheetKey, numberedSheetKey, recordKey } = identity
    if (recordType === '03' && !conflictingSheets.has(numberedSheetKey)) {
      const previousSheetKey = individualSheets.get(numberedSheetKey)
      if (previousSheetKey && previousSheetKey !== sheetKey) {
        report(
          'sheetNumber',
          entry.sheetNumber,
          'BPA-I sheet number is shared by different professional groups',
          'SHEET_GROUP_CONFLICT'
        )
        conflictingSheets.add(numberedSheetKey)
      }
      individualSheets.set(numberedSheetKey, sheetKey)
    }
    if (validSequence) {
      if (recordKeys.has(recordKey)) {
        report(
          'sequenceNumber',
          entry.sequenceNumber,
          'Duplicate BPA record key',
          'DUPLICATE_RECORD_KEY'
        )
      }
      recordKeys.add(recordKey)
    }
  }

  const statistics = statisticsCollector.getStatistics()
  if (header) {
    validateBPAHeader(header, statistics, reportAt(headerLineNumber, '01'))
  } else if (validateHeader && headerLineNumber === null) {
    reportAt(1, '01')('header', '', 'BPA header is missing', 'HEADER_MISSING')
  }

  errors.sort((left, right) => left.lineNumber - right.lineNumber)
  return { header, records, statistics, errors }
}
