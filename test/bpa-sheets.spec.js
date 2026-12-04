import { expect } from 'chai'
import { parseBPA } from '../src/index.js'
import { assignBPASheets } from '../src/bpa-sheets.js'
import { getValidBPAExport, validProcedure } from './fixtures/bpa-records.js'

const individualOnly = { consolidated: false }
const secondProfessional = { ...validProcedure, cns: '000000000000002' }
const secondOccupation = { ...validProcedure, cbo: '223505' }
const sheetPositions = (records) =>
  records.map(({ sheetNumber, sequenceNumber }) => [sheetNumber, sequenceNumber])

describe('BPA sheet assignment', () => {
  for (const size of [1, 20, 21]) {
    it('paginates ' + size + ' records independently for each instrument', () => {
      const procedures = Array(size).fill(validProcedure)
      const { records, statistics, errors } = parseBPA(getValidBPAExport(procedures))
      expect(errors).to.deep.equal([])
      const expected = Array.from({ length: size }, (_, index) => [
        index === 20 ? 2 : 1,
        index === 20 ? 1 : index + 1,
      ])
      expect(sheetPositions(records.consolidated)).to.deep.equal(expected)
      expect(sheetPositions(records.individual)).to.deep.equal(expected)
      expect(statistics.sheetCount).to.equal(size === 21 ? 4 : 2)
    })
  }

  it('keeps interleaved professionals and occupations in first-seen groups only for BPA-I', () => {
    const procedures = Object.freeze(
      [
        validProcedure,
        secondProfessional,
        secondOccupation,
        secondProfessional,
        validProcedure,
      ].map((procedure, index) => Object.freeze({ ...procedure, quantity: index + 1 }))
    )
    const text = getValidBPAExport(procedures)
    const { records, statistics, errors } = parseBPA(text)
    expect(errors).to.deep.equal([])
    expect(sheetPositions(records.consolidated)).to.deep.equal([
      [1, 1],
      [1, 2],
      [1, 3],
      [1, 4],
      [1, 5],
    ])
    expect(sheetPositions(records.individual)).to.deep.equal([
      [1, 1],
      [1, 2],
      [2, 1],
      [2, 2],
      [3, 1],
    ])
    expect(records.consolidated.map(({ quantity }) => quantity)).to.deep.equal([1, 2, 3, 4, 5])
    expect(records.individual.map(({ quantity }) => quantity)).to.deep.equal([1, 5, 2, 4, 3])
    expect(statistics.sheetCount).to.equal(4)
    expect(getValidBPAExport(procedures)).to.equal(text)
  })

  it('groups by the serialized CNS and CBO for numeric and string inputs', () => {
    const identifiers = { cns: '123456789012345', cbo: '223605' }
    const procedures = [
      { ...validProcedure, ...identifiers },
      { ...validProcedure, cns: Number(identifiers.cns), cbo: Number(identifiers.cbo) },
      { ...validProcedure, cns: identifiers.cns + '0', cbo: identifiers.cbo + '0' },
    ]
    const result = parseBPA(getValidBPAExport(procedures, individualOnly))
    expect(result.errors).to.deep.equal([])
    expect(sheetPositions(result.records.individual)).to.deep.equal([
      [1, 1],
      [1, 2],
      [1, 3],
    ])
  })

  it('permits sheet 999 and rejects overflow from pagination or distinct professional groups', () => {
    const context = { type: '02', cnes: '0001234', competence: '202608' }
    const full = Array(19980).fill(validProcedure)
    expect(assignBPASheets(full, context).pop()).to.include({
      sheetNumber: 999,
      sequenceNumber: 20,
    })
    expect(() => assignBPASheets([...full, validProcedure], context)).to.throw(RangeError, '999')
    const groups = Array.from({ length: 1000 }, (_, index) => ({
      ...validProcedure,
      cns: String(index + 1).padStart(15, '0'),
    }))
    expect(() => getValidBPAExport(groups, individualOnly)).to.throw(RangeError, '999')
  })

  it('checks conflicts within CNES and competence while keeping professional-specific record keys', () => {
    const [header, first, second] = getValidBPAExport(
      [validProcedure, secondOccupation],
      individualOnly
    ).split('\r\n')
    const onFirstSheet = second.slice(0, 44) + '001' + second.slice(47)
    const sameScope = parseBPA([header, first, onFirstSheet, ''].join('\r\n'))
    expect(sameScope.statistics.sheetCount).to.equal(2)
    expect(sameScope.errors).to.have.lengthOf(1)
    expect(sameScope.errors[0]).to.include({ code: 'SHEET_GROUP_CONFLICT', lineNumber: 3 })

    const otherCnes = onFirstSheet.slice(0, 2) + '0005678' + onFirstSheet.slice(9)
    const otherCompetence = onFirstSheet.slice(0, 9) + '202607' + onFirstSheet.slice(15)
    for (const otherScope of [otherCnes, otherCompetence]) {
      const result = parseBPA([header, first, otherScope, ''].join('\r\n'))
      expect(result.statistics.sheetCount).to.equal(2)
      expect(result.errors).to.deep.equal([])
    }
  })

  it('reproduces and corrects the Fisiolog totals using synthetic data', function () {
    this.timeout(30000)
    const professionalA = { ...validProcedure, code: '0302040056' }
    const professionalB = { ...secondProfessional, code: professionalA.code }
    // Put 13 B records on the first legacy sheet and nine on each of the next 16.
    const belongsToB = (index) => index < 340 && index % 20 >= (index < 20 ? 7 : 11)
    const procedures = Array.from({ length: 8157 }, (_, index) =>
      belongsToB(index) ? professionalB : professionalA
    )
    // The extra 60 units give this synthetic file the legacy checksum remainder of 390.
    procedures[0] = { ...professionalA, quantity: 61 }
    const [header, first, second] = getValidBPAExport(
      [professionalA, professionalB],
      individualOnly
    ).split('\r\n')
    const legacyHeader = header.slice(0, 13) + '0081570004080390' + header.slice(29)
    const legacyEntries = procedures.map(({ quantity }, index) => {
      const line = belongsToB(index) ? second : first
      const sheet = String(Math.floor(index / 20) + 1).padStart(3, '0')
      const sequence = String((index % 20) + 1).padStart(2, '0')
      return (
        line.slice(0, 44) +
        sheet +
        sequence +
        line.slice(49, 88) +
        String(quantity).padStart(6, '0') +
        line.slice(94)
      )
    })
    const legacy = parseBPA([legacyHeader, ...legacyEntries, ''].join('\r\n'))
    expect(new Set(legacy.records.individual.map(({ sheetNumber }) => sheetNumber)).size).to.equal(
      408
    )
    expect(legacy.statistics).to.deep.equal({ lineCount: 8157, sheetCount: 425, controlCode: 1501 })
    expect(legacy.errors.filter(({ code }) => code === 'SHEET_GROUP_CONFLICT')).to.have.lengthOf(17)
    expect(
      legacy.errors
        .filter(({ recordType }) => recordType === '01')
        .map(({ code, value }) => [code, value])
    ).to.deep.equal([
      ['HEADER_INVALID_FIELD', '0390'],
      ['HEADER_SHEET_COUNT_MISMATCH', '000408'],
    ])
    expect(legacy.errors).to.have.lengthOf(19)

    const regenerated = parseBPA(getValidBPAExport(procedures, individualOnly), {
      strictLineSeparators: true,
    })
    expect(regenerated.statistics).to.deep.equal({
      lineCount: 8157,
      sheetCount: 408,
      controlCode: 1501,
    })
    expect(regenerated.errors).to.deep.equal([])
  })
})
