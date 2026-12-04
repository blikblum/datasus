import { expect } from 'chai'
import { generateBPA } from '../src/index.js'
import { calculateBPAStatistics } from '../src/bpa-statistics.js'
import { getValidBPAExport, validProcedure } from './fixtures/bpa-records.js'

const perInstrument = [{ individual: false }, { consolidated: false }]
const checksum = (procedures, options) => getValidBPAExport(procedures, options).slice(25, 29)

describe('BPA statistics', () => {
  it('counts production only and applies the offset to empty production', () => {
    const [header, end] = getValidBPAExport([]).split('\r\n')
    expect(getValidBPAExport([])).to.equal(header + '\r\n')
    expect(end).to.equal('')
    expect(header.slice(13, 29)).to.equal('0000000000001111')
    expect(calculateBPAStatistics(['', '   '])).to.deep.equal({
      lineCount: 0,
      sheetCount: 0,
      controlCode: 1111,
    })
  })

  for (const options of perInstrument) {
    const instrument = options.individual === false ? 'BPA-C' : 'BPA-I'
    it('uses serialized procedure codes and quantities for ' + instrument, () => {
      const procedure = { ...validProcedure, code: '03.02.04.005-6' }
      expect(checksum([procedure], options)).to.equal('1375')
      expect(checksum([{ ...procedure, quantity: 2 }], options)).to.equal('1376')
      expect(checksum([{ ...procedure, quantity: '2' }], options)).to.equal('1376')
      expect(checksum([{ ...procedure, quantity: undefined }], options)).to.equal('1374')
      expect(checksum([{ ...procedure, quantity: 2000000 }], options)).to.equal('1394')
      expect(checksum([{ ...procedure, code: '03020400560' }], options)).to.equal('1375')
    })
  }

  it('includes both types and ignores blank lines between serialized records', () => {
    const procedure = { ...validProcedure, code: '0302040056' }
    const [header, consolidated, individual] = getValidBPAExport([procedure]).split('\r\n')
    expect(header.slice(25, 29)).to.equal('1639')
    expect(calculateBPAStatistics([consolidated, '', individual])).to.deep.equal({
      lineCount: 2,
      sheetCount: 2,
      controlCode: 1639,
    })
  })

  it('handles both ends of the checksum range', () => {
    expect(checksum([{ ...validProcedure, code: '1110' }], { individual: false })).to.equal('1111')
    expect(checksum([{ ...validProcedure, code: '1109' }], { individual: false })).to.equal('2221')
  })

  it('rejects invalid serialized procedure values and record widths', () => {
    expect(() => getValidBPAExport([{ ...validProcedure, code: -1 }])).to.throw(
      'Invalid procedure code'
    )
    expect(() => getValidBPAExport([{ ...validProcedure, quantity: 'x' }])).to.throw(
      'Invalid procedure quantity'
    )
    expect(() => calculateBPAStatistics(['02short'])).to.throw('Invalid BPA record')
    expect(() => calculateBPAStatistics(['99unknown'])).to.throw('Invalid BPA record')
  })

  it('rejects embedded line breaks in otherwise fixed-width generated lines', () => {
    expect(() => getValidBPAExport([{ ...validProcedure, cbo: '22\n605' }])).to.throw(
      'Invalid BPA record'
    )
    expect(() =>
      generateBPA({ competence: { year: 2026, month: 7 }, appInfo: 'APP\nINFO' })
    ).to.throw('Invalid BPA header line break')
  })
})
