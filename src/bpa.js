import { normalizeNumberText, padStartNumber, normalizeStringText } from './utils.js'
import { differenceInYears, format } from 'date-fns'
import { serializeBPAHeader } from './bpa-header.js'
import { BPA_LINE_SEPARATOR } from './bpa-layout.js'
import { assignBPASheets, formatBPACbo, formatBPAProfessionalCns } from './bpa-sheets.js'
import { calculateBPAStatistics } from './bpa-statistics.js'

const THREE_BLANKS = '   '
const EIGHT_BLANKS = '        '
const TEN_BLANKS = '          '
const ELEVEN_BLANKS = '           '
const EMPTY_DATE = EIGHT_BLANKS

const formatCompetence = (competence) => {
  const date = competence instanceof Date ? competence : new Date(competence.year, competence.month)

  return format(date, 'yyyyMM')
}

const getConsolidatedEntry = (
  procedure,
  { type, cnes, competence },
  { sheetNumber, sequenceNumber }
) => {
  const { patient = {} } = procedure
  const age = patient.birthDate ? differenceInYears(new Date(), patient.birthDate) : 0
  const entry = [
    type,
    cnes,
    competence,
    formatBPACbo(procedure),
    padStartNumber(sheetNumber, 3, '0'),
    padStartNumber(sequenceNumber, 2, '0'),
    normalizeNumberText(procedure.code).padStart(10, '0').slice(0, 10),
    padStartNumber(age, 3, '0').slice(0, 3),
    padStartNumber(procedure.quantity, 6, '0').slice(0, 6),
    (procedure.origin || 'BPA').padStart(3, ' ').slice(0, 3),
  ].join('')

  return entry
}

const getIndividualEntry = (
  procedure,
  { type, cnes, competence },
  { sheetNumber, sequenceNumber }
) => {
  const { patient = {} } = procedure
  const age = patient.birthDate ? differenceInYears(new Date(), patient.birthDate) : 0
  const birthDate = patient.birthDate ? format(patient.birthDate, 'yyyyMMdd') : EMPTY_DATE
  const date = procedure.date ? format(procedure.date, 'yyyyMMdd') : EMPTY_DATE
  const effectivePatientCNS = patient.cpf ? '' : patient.cns
  const entry = [
    type,
    cnes,
    competence,
    formatBPAProfessionalCns(procedure),
    formatBPACbo(procedure),
    date,
    padStartNumber(sheetNumber, 3, '0'),
    padStartNumber(sequenceNumber, 2, '0'),
    normalizeNumberText(procedure.code).padStart(10, '0').slice(0, 10),
    `${effectivePatientCNS || ''}`.padStart(15, ' ').slice(0, 15),
    (patient.gender || ' ').slice(0, 1).slice(0, 1),
    `${patient.ibge || ''}`.padEnd(6, ' ').slice(0, 6),
    `${procedure.cid || ''}`.padEnd(4, ' ').slice(0, 4),
    padStartNumber(age, 3, '0').slice(0, 3),
    padStartNumber(procedure.quantity, 6, '0').slice(0, 6),
    padStartNumber(procedure.character || 1, 2, '0').slice(0, 2),
    `${procedure.authorization || ''}`.padEnd(13, ' ').slice(0, 13),
    (procedure.origin || 'BPA').padStart(3, ' ').slice(0, 3),
    `${normalizeStringText(patient.name)}`.padEnd(30, ' ').slice(0, 30),
    birthDate,
    padStartNumber(patient.race || 99, 2, '0').slice(0, 2),
    `${patient.ethnicity || ''}`.padEnd(4, ' ').slice(0, 4),
    padStartNumber(patient.nationality || 10, 3, '0').slice(0, 3),
    `${procedure.serviceCode || THREE_BLANKS}`.padStart(3, '0').slice(0, 3), // service code
    `${procedure.classification || THREE_BLANKS}`.padStart(3, '0').slice(0, 3), // classification code
    EIGHT_BLANKS, // sequence code
    ' '.repeat(4), // area code
    ' '.repeat(14), // maintainer cnpj
    `${patient.cep || EIGHT_BLANKS}`.padStart(8, '0').slice(0, 8),
    `${patient.placeCode || THREE_BLANKS}`.padStart(3, '0').slice(0, 3),
    `${normalizeStringText(patient.address)}`.padEnd(30, ' ').slice(0, 30),
    `${normalizeStringText(patient.addressComplement)}`.padEnd(10, ' ').slice(0, 10),
    `${patient.addressNumber || ''}`.padEnd(5, ' ').slice(0, 5),
    `${normalizeStringText(patient.addressDistrict)}`.padEnd(30, ' ').slice(0, 30),
    normalizeNumberText(patient.phone).padEnd(11, ' ').slice(0, 11),
    `${patient.email || ''}`.padEnd(40, ' ').slice(0, 40),
    padStartNumber(procedure.nationalId || TEN_BLANKS, 10, '0').slice(0, 10),
    patient.cpf || ELEVEN_BLANKS,
    patient.homeless ? 'S' : 'N', // situação de rua
    patient.cpf ? 'N' : 'S', // sem CPF
  ].join('')

  return entry
}

export const generateBPA = (
  { procedures = [], origin = {}, destination = {}, competence = {}, appInfo = '' } = {},
  { consolidated = true, individual = true } = {}
) => {
  const formattedCompetence = formatCompetence(competence)
  const entries = []
  const addEntries = (type, cnes, serialize) => {
    const context = {
      type,
      cnes: padStartNumber(cnes, 7, '0').slice(0, 7),
      competence: formattedCompetence,
    }
    assignBPASheets(procedures, context).forEach((position) => {
      entries.push(serialize(position.procedure, context, position))
    })
  }
  if (consolidated) {
    addEntries('02', origin.cnes, getConsolidatedEntry)
  }
  if (individual) {
    addEntries('03', normalizeNumberText(origin.cnes), getIndividualEntry)
  }

  const statistics = calculateBPAStatistics(entries)
  const header = serializeBPAHeader(
    { competence: formattedCompetence, origin, destination, appInfo },
    statistics
  )
  return [header, ...entries, ''].join(BPA_LINE_SEPARATOR)
}

export { parseBPA, parseBPARaw } from './bpa-parser.js'
