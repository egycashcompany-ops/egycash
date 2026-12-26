// One line of the module's CSV files, and the one cell a spreadsheet must not re-read (P3 plan §8.4). It
// lives in `shared/utils/csv-cells.ts`, where Marketing's export uses it too.
export {
  csvHeader,
  csvLine,
  csvRow,
  pounds,
  typedCell,
  type CsvColumn,
} from '../../../shared/utils/csv-cells';
