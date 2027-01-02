// Separate Vite chunk. Only the selected edition needs the offline plate and
// the fixed ink headings. Never build a font request from a traveller's text.
import mist from '../../../src/assets/field-journal/mist.webp?inline';
import ink from '../../../src/assets/field-journal/field-ink.woff2?inline';
import type {FieldPaper} from '../../../src/data/fieldJournal';

export const fieldPaper:FieldPaper={mist,ink};
