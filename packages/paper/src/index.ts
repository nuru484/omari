/*
 * What the web app and the worker both draw on paper. Kept out of
 * @omari/core, which the phone carries and which stays free of libraries.
 */
export { plainLetters, wrap } from "./letters";
export {
  day,
  figure,
  GOLD,
  INK,
  MARGIN,
  money,
  openPaper,
  PALE,
  RIGHT,
  SOFT,
} from "./pdf-paper";
export { type Sheet, sheetPdf } from "./sheet-pdf";
export { statementPdf } from "./statement-pdf";
