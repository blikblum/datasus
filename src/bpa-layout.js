// Field order and rules follow resources/Layout_Exportacao_BPA.pdf (July 2026).
const origins = ['BPA', 'PNI', 'SIE', 'SIB', 'MIN', 'PAC', 'SCL', 'EXT']
const numeric = (field, width, rules = {}) => ({ field, width, numeric: true, ...rules })
const text = (field, width, rules = {}) => ({ field, width, ...rules })
const number = (field, width, rules = {}) =>
  numeric(field, width, { native: 'number', required: true, zeroPadded: true, ...rules })
const date = (field) => numeric(field, 8, { native: 'date' })
const flag = (field) => text(field, 1, { native: 'flag', values: ['S', 'N'] })

export const MAX_SHEET_NUMBER = 999
export const GENERATED_SHEET_CAPACITY = 20
export const BPA_LINE_SEPARATOR = '\r\n'

export const BPA_LAYOUTS = {
  '02': {
    group: 'consolidated',
    width: 48,
    sheetFields: ['cnes', 'competence', 'sheetNumber'],
    fields: [
      text('type', 2),
      numeric('cnes', 7, { required: true, zeroPadded: true }),
      numeric('competence', 6, { required: true, competence: true }),
      text('cbo', 6),
      number('sheetNumber', 3, { range: [1, MAX_SHEET_NUMBER] }),
      number('sequenceNumber', 2, { range: [1, GENERATED_SHEET_CAPACITY] }),
      numeric('code', 10, { required: true, zeroPadded: true }),
      number('age', 3, { range: [0, 130] }),
      number('quantity', 6),
      text('origin', 3, { values: origins }),
    ],
  },
  '03': {
    group: 'individual',
    width: 351,
    sheetFields: ['cnes', 'competence', 'cns', 'cbo', 'sheetNumber'],
    fields: [
      text('type', 2),
      numeric('cnes', 7, { required: true, zeroPadded: true }),
      numeric('competence', 6, { required: true, competence: true }),
      numeric('cns', 15, { required: true, fullWidth: true }),
      text('cbo', 6, { required: true }),
      date('date'),
      number('sheetNumber', 3, { range: [1, MAX_SHEET_NUMBER] }),
      number('sequenceNumber', 2, { range: [1, 99] }),
      numeric('code', 10, { required: true, zeroPadded: true }),
      numeric('patient.cns', 15, { fullWidth: true }),
      text('patient.gender', 1, { values: ['M', 'F'] }),
      numeric('patient.ibge', 6, { fullWidth: true }),
      text('cid', 4),
      number('age', 3, { range: [0, 130] }),
      number('quantity', 6),
      numeric('character', 2, { zeroPadded: true }),
      numeric('authorization', 13),
      text('origin', 3, { values: origins }),
      text('patient.name', 30, { padding: 'right', alphanumeric: true }),
      date('patient.birthDate'),
      numeric('patient.race', 2, { required: true, values: ['01', '02', '03', '04', '05', '99'] }),
      numeric('patient.ethnicity', 4, { fullWidth: true }),
      numeric('patient.nationality', 3, { fullWidth: true }),
      numeric('serviceCode', 3, { fullWidth: true }),
      numeric('classification', 3, { fullWidth: true }),
      numeric('sequenceCode', 8, { fullWidth: true }),
      numeric('areaCode', 4, { fullWidth: true }),
      numeric('maintainerCnpj', 14, { fullWidth: true }),
      numeric('patient.cep', 8, { fullWidth: true }),
      numeric('patient.placeCode', 3, { fullWidth: true }),
      text('patient.address', 30, { padding: 'right' }),
      text('patient.addressComplement', 10, { padding: 'right' }),
      text('patient.addressNumber', 5, { padding: 'right' }),
      text('patient.addressDistrict', 30, { padding: 'right' }),
      numeric('patient.phone', 11, { padding: 'right' }),
      text('patient.email', 40, { padding: 'right' }),
      numeric('nationalId', 10, { zeroPadded: true }),
      numeric('patient.cpf', 11, { fullWidth: true }),
      flag('patient.homeless'),
      flag('patient.noCpf'),
    ],
  },
}

for (const layout of Object.values(BPA_LAYOUTS)) {
  let start = 0
  for (const field of layout.fields) {
    field.start = start
    field.end = start + field.width
    start = field.end
  }
  layout.fieldsByName = Object.fromEntries(layout.fields.map((field) => [field.field, field]))
}

export const readBPAField = (line, { start, end }) => line.slice(start, end)

export const validCompetence = (value) =>
  /^\d{6}$/.test(value) &&
  Number(value.slice(0, 4)) > 0 &&
  Number(value.slice(4)) >= 1 &&
  Number(value.slice(4)) <= 12
