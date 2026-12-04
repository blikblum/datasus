import { expect } from 'chai'
import { generateBPA, parseBPA } from '../src/index.js'
import { getValidBPAExport, validProcedure } from './fixtures/bpa-records.js'

const replace = (line, start, value) =>
  line.slice(0, start) + value + line.slice(start + value.length)
const exportLines = () => getValidBPAExport(undefined, { consolidated: false }).split('\r\n')
const editHeader = (edit) => {
  const [header, ...lines] = exportLines()
  return parseBPA([edit(header), ...lines].join('\r\n'))
}
const errorCodes = (result) => result.errors.map(({ code }) => code)

describe('BPA header and file validation', () => {
  const modes = [
    ['mixed', undefined, 2, 2, 1587],
    ['consolidated', { individual: false }, 1, 1, 1349],
    ['individual', { consolidated: false }, 1, 1, 1349],
    ['disabled instruments', { individual: false, consolidated: false }, 0, 0, 1111],
  ]
  for (const [mode, options, lineCount, sheetCount, controlCode] of modes) {
    it('round-trips ' + mode + ' with independent expected statistics and strict CRLF', () => {
      const text = getValidBPAExport([validProcedure], options)
      const expected = { lineCount, sheetCount, controlCode }
      const { header, statistics, errors } = parseBPA(text, { strictLineSeparators: true })
      expect(errors).to.deep.equal([])
      expect(statistics).to.deep.equal(expected)
      expect(header).to.deep.equal({
        competence: '202608',
        ...expected,
        origin: { name: 'Unidade de teste', abbrev: '', document: '00000000000000' },
        destination: { name: 'Secretaria Estadual de Saude', indicator: 'E' },
        appInfo: '',
      })
      const lines = text.split('\r\n')
      expect(lines).to.have.lengthOf(lineCount + 2)
      expect(lines[0]).to.have.lengthOf(130)
      expect(lines.pop()).to.equal('')
      expect(lines.every((line) => line.trim())).to.equal(true)
    })
  }

  it('requires the header by default and supports record fragments by option', () => {
    const [, record] = exportLines()
    expect(errorCodes(parseBPA(record))).to.deep.equal(['HEADER_MISSING'])
    expect(parseBPA(record).header).to.equal(null)
    expect(parseBPA('', { strictLineSeparators: true }).errors[0].code).to.equal('HEADER_MISSING')
    const fragment = parseBPA(record, { validateHeader: false })
    expect(fragment.errors).to.deep.equal([])
    expect(fragment.header).to.equal(null)
    expect(fragment.statistics).to.deep.equal({ lineCount: 1, sheetCount: 1, controlCode: 1349 })
  })

  it('reports duplicate and misplaced headers by physical line number', () => {
    const [header, record] = exportLines()
    const duplicate = parseBPA([header, record, header, ''].join('\r\n'))
    expect(duplicate.errors).to.have.lengthOf(1)
    expect(duplicate.errors[0]).to.include({ code: 'HEADER_DUPLICATE', lineNumber: 3 })
    const misplaced = parseBPA(['', header, record, ''].join('\r\n'))
    expect(misplaced.errors).to.have.lengthOf(1)
    expect(misplaced.errors[0]).to.include({ code: 'HEADER_POSITION', lineNumber: 2 })
  })

  it('rejects short and overlong headers', () => {
    for (const alter of [(header) => header.slice(0, -1), (header) => header + 'X']) {
      const result = editHeader(alter)
      expect(result.header).to.equal(null)
      expect(errorCodes(result)).to.deep.equal(['HEADER_INVALID_LENGTH'])
      expect(result.statistics.lineCount).to.equal(1)
    }
  })

  it('validates the type, marker, numeric fields, processing month, checksum and indicator', () => {
    const invalid = [
      [0, '03', 'type'],
      [2, '#XYZ#', 'marker'],
      [7, '202613', 'competence'],
      [13, ' 00001', 'lineCount'],
      [19, '00000A', 'sheetCount'],
      [25, '13 9', 'controlCode'],
      [25, '0390', 'controlCode'],
      [25, '2222', 'controlCode'],
      [65, 'A', 'origin.document'],
      [119, ' ', 'destination.indicator'],
      [119, 'X', 'destination.indicator'],
    ]
    for (const [start, value, field] of invalid) {
      const result = editHeader((header) => replace(header, start, value))
      expect(result.errors, field).to.have.lengthOf(1)
      expect(result.errors[0]).to.include({ code: 'HEADER_INVALID_FIELD', field, lineNumber: 1 })
    }
  })

  it('keeps application information aligned when the destination indicator is omitted', () => {
    const text = generateBPA({
      competence: { year: 2026, month: 7 },
      origin: { cnpj: '00.001.234/0001-00', abbrev: 'TEST' },
      appInfo: 'APP',
    })
    expect(text.slice(119, 130)).to.equal(' APP       ')
    const { header, errors } = parseBPA(text)
    expect(header.origin).to.deep.equal({ name: '', abbrev: 'TEST', document: '00001234000100' })
    expect(header.appInfo).to.equal('APP')
    expect(errors[0]).to.include({ field: 'destination.indicator', code: 'HEADER_INVALID_FIELD' })
  })

  it('reports each valid-but-incorrect declaration with its original padded value', () => {
    const result = editHeader((header) => replace(header, 13, '0000020000022221'))
    expect(result.errors.map(({ code, value }) => [code, value])).to.deep.equal([
      ['HEADER_LINE_COUNT_MISMATCH', '000002'],
      ['HEADER_SHEET_COUNT_MISMATCH', '000002'],
      ['HEADER_CHECKSUM_MISMATCH', '2221'],
    ])
    expect(result.errors[2]).to.include({ lineNumber: 1, recordType: '01', field: 'controlCode' })
  })

  it('uses the original production values and permits historical competence and sequence gaps', () => {
    const [header, record] = exportLines()
    let modified = replace(record, 9, '202507')
    modified = replace(modified, 47, '99')
    const result = parseBPA([header, modified, ''].join('\r\n'))
    expect(result.errors).to.deep.equal([])
    expect(result.header.competence).to.equal('202608')
    expect(result.records.individual[0]).to.include({ competence: '202507', sequenceNumber: 99 })

    const changedQuantity = replace(modified, 88, '000002')
    const updated = parseBPA([header, changedQuantity, ''].join('\r\n'))
    expect(updated.statistics.controlCode).to.equal(1350)
    expect(errorCodes(updated)).to.deep.equal(['HEADER_CHECKSUM_MISMATCH'])
  })

  it('reports unavailable statistics only for comparisons affected by the malformed record', () => {
    const [header, record] = exportLines()
    const cases = [
      [replace(record, 88, '00000X'), [1, 1, null], ['controlCode']],
      [replace(record, 49, 'X302040030'), [1, 1, null], ['controlCode']],
      [replace(record, 2, '#BPA#12'), [1, null, 1349], ['sheetCount']],
      [replace(record, 44, '000'), [1, null, 1349], ['sheetCount']],
      [replace(record, 47, '00'), [1, 1, 1349], []],
      [record.slice(0, -1), [null, null, null], ['lineCount', 'sheetCount', 'controlCode']],
      ['99unknown', [null, null, null], ['lineCount', 'sheetCount', 'controlCode']],
    ]
    for (const [changed, [lineCount, sheetCount, controlCode], unavailable] of cases) {
      const result = parseBPA([header, changed, ''].join('\r\n'))
      expect(result.statistics).to.deep.equal({ lineCount, sheetCount, controlCode })
      expect(
        result.errors
          .filter(({ recordType }) => recordType === '01')
          .map(({ code, field }) => {
            expect(code).to.equal('HEADER_STATISTICS_UNAVAILABLE')
            return field
          })
      ).to.deep.equal(unavailable)
      expect(result.errors.some(({ lineNumber }) => lineNumber === 2)).to.equal(true)
    }
  })

  it('counts duplicate records as production and reports their repeated composite key', () => {
    const [header, record] = exportLines()
    const updatedHeader = replace(header, 13, '0000020000011587')
    const result = parseBPA([updatedHeader, record, record, ''].join('\r\n'))
    expect(result.statistics).to.deep.equal({ lineCount: 2, sheetCount: 1, controlCode: 1587 })
    expect(result.errors).to.have.lengthOf(1)
    expect(result.errors[0]).to.include({
      code: 'DUPLICATE_RECORD_KEY',
      lineNumber: 3,
      value: '01',
    })
  })

  it('requires CRLF at every physical line only when strict mode is enabled', () => {
    const [header, record] = exportLines()
    const text = '\uFEFF' + header + '\n\r' + record
    expect(parseBPA(text).errors).to.deep.equal([])
    const strict = parseBPA(text, { strictLineSeparators: true })
    expect(strict.errors.map(({ lineNumber, code }) => [lineNumber, code])).to.deep.equal([
      [1, 'INVALID_LINE_SEPARATOR'],
      [2, 'INVALID_LINE_SEPARATOR'],
      [3, 'INVALID_LINE_SEPARATOR'],
    ])
    expect(
      errorCodes(parseBPA(record, { validateHeader: false, strictLineSeparators: true }))
    ).to.deep.equal(['INVALID_LINE_SEPARATOR'])
  })
})
