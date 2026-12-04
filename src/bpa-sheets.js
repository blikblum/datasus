import { GENERATED_SHEET_CAPACITY, MAX_SHEET_NUMBER } from './bpa-layout.js'

export const formatBPACbo = ({ cbo }) => `${cbo || ''}`.padStart(6, ' ').slice(0, 6)
export const formatBPAProfessionalCns = ({ cns }) => `${cns || ''}`.padStart(15, ' ').slice(0, 15)

export const getBPASheetScope = ({ type, cnes, competence }) => [type, cnes, competence]

export const getBPAIndividualGroup = (scope, { cns, cbo }) => [...scope, cns.trim(), cbo.trim()]

export const assignBPASheets = (procedures, context) => {
  const scope = getBPASheetScope(context)
  const groups = new Map()
  procedures.forEach((procedure) => {
    const group =
      context.type === '03'
        ? getBPAIndividualGroup(scope, {
            cns: formatBPAProfessionalCns(procedure),
            cbo: formatBPACbo(procedure),
          })
        : scope
    const key = JSON.stringify(group)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(procedure)
  })

  const assignments = []
  let sheetNumber = 0
  for (const group of groups.values()) {
    group.forEach((procedure, index) => {
      const sequenceNumber = (index % GENERATED_SHEET_CAPACITY) + 1
      if (sequenceNumber === 1) sheetNumber += 1
      if (sheetNumber > MAX_SHEET_NUMBER) {
        throw new RangeError('BPA sheet number exceeds the maximum of ' + MAX_SHEET_NUMBER)
      }
      assignments.push({ procedure, sheetNumber, sequenceNumber })
    })
  }
  return assignments
}
