import { BPA_LAYOUTS, readBPAField } from './bpa-layout.js'
import { getBPAIndividualGroup, getBPASheetScope } from './bpa-sheets.js'

export const BPA_CONTROL_MODULUS = 1111

const throwInvalid = (message) => {
  throw new Error(message)
}

export const createBPAStatistics = (onInvalid = throwInvalid) => {
  let lineCount = 0
  let remainder = 0
  let validRecords = true
  let validChecksum = true
  let validSheets = true
  const sheets = new Set()

  const add = (line, includeSheet = true) => {
    if (!line.trim()) return null
    const type = line.slice(0, 2)
    const layout = BPA_LAYOUTS[type]
    if (!layout || line.length !== layout.width || /[\r\n]/.test(line)) {
      onInvalid('Invalid BPA record')
      validRecords = false
      return null
    }

    lineCount += 1
    const field = (name) => readBPAField(line, layout.fieldsByName[name])
    const code = field('code')
    const quantity = field('quantity')
    if (!/^\d{10}$/.test(code)) {
      onInvalid('Invalid procedure code')
      validChecksum = false
    } else if (!/^\d{6}$/.test(quantity)) {
      onInvalid('Invalid procedure quantity')
      validChecksum = false
    } else {
      remainder = (remainder + Number(code) + Number(quantity)) % BPA_CONTROL_MODULUS
    }

    if (!includeSheet) {
      validSheets = false
      return null
    }

    const scope = getBPASheetScope({ type, cnes: field('cnes'), competence: field('competence') })
    const group =
      type === '03'
        ? getBPAIndividualGroup(scope, { cns: field('cns'), cbo: field('cbo') })
        : scope
    const sheetNumber = field('sheetNumber')
    const sheet = [...group, sheetNumber]
    const sheetKey = JSON.stringify(sheet)
    sheets.add(sheetKey)
    return {
      sheetKey,
      numberedSheetKey: JSON.stringify([...scope, sheetNumber]),
      recordKey: JSON.stringify([...sheet, field('sequenceNumber')]),
    }
  }

  const getStatistics = () => ({
    lineCount: validRecords ? lineCount : null,
    sheetCount: validRecords && validSheets ? sheets.size : null,
    controlCode: validRecords && validChecksum ? BPA_CONTROL_MODULUS + remainder : null,
  })

  return { add, getStatistics }
}

export const calculateBPAStatistics = (entries) => {
  const statistics = createBPAStatistics()
  entries.forEach((entry) => statistics.add(entry))
  return statistics.getStatistics()
}
