/**
 * Recognises chat requests that target one object in the image, e.g. "xoá cái đèn" or
 * "đổi chiếc ghế sang màu vàng", so Copilot can propose FLUX.3 Klein regions found by Gemini.
 * Whole-image and background requests return null and keep their existing tools
 * (recolor, remove/replace background).
 */
export interface ObjectEditIntent {
  mode: 'edit' | 'move' | 'remove';
  /** Object phrase as the user wrote it, used as the Gemini detection query. */
  object: string;
  /** Edit instruction in the user's words (empty for remove). */
  instruction: string;
}

const fold = (value: string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0111/g, 'd');

// Targets that mean the whole picture or its background: other tools handle those.
const NON_OBJECT = /^(?:(?:cai|chiec|tam|buc|phan|toan bo|ca|the|this|the whole)\s+)?(?:nen|phong nen|phong|background|bg|backdrop|anh|hinh|buc anh|tam anh|hinh anh|image|photo|picture|mau|mau sac|colou?rs?|toan bo|tat ca|moi thu|everything|all)(?:\s|$)/;

const REMOVE = /^(?:hay\s+|giup (?:minh|toi|em)\s+|please\s+)?(?:xoa bo|xoa|loai bo|bo di|bo(?!\s+qua\b)|go bo|remove|delete|erase|get rid of)\s+(.+?)(?:\s+(?:di|giup (?:minh|toi|em)|khoi anh|ra khoi anh|trong anh|from (?:the )?(?:image|photo|picture)|please))*\s*[.!]*$/;
const EDIT = /^(?:hay\s+|giup (?:minh|toi|em)\s+|please\s+)?(?:doi mau|doi|chuyen|bien|thay|lam|sua|son|to mau|change|make|turn|recolou?r|paint)\s+(.+?)\s+(?:thanh|sang|thanh mau|sang mau|mau|into|to|so it is|so that it is)\s+(.+?)\s*[.!]*$/;
const MOVE = /^(?:hay\s+|giup (?:minh|toi|em)\s+|please\s+)?(?:di chuyen|dich chuyen|keo|move|shift|relocate)\s+(.+?)\s+(?:sang|toi|qua|ve|to|towards|into)\s+(.+?)\s*[.!]*$/;
const MOVE_ACCENTED = /^(?:hãy\s+)?(?:dời|di chuyển|dịch chuyển|kéo)\s+(.+?)\s+(?:sang|đến|tới|qua|về)\s+(.+?)\s*[.!]*$/iu;
const ENGLISH_MAKE_COLOR = /^(?:please\s+)?make\s+(.+?)\s+(?:(?:a|an)\s+)?(?:red|blue|green|yellow|black|white|orange|purple|pink|brown|gray|grey|cyan|magenta|gold|silver|navy|teal)(?:\s+(?:blue|green|gray|grey))?\s*[.!]*$/;

// "this detail", "cái này": nothing for Gemini to look for, so Copilot keeps asking for a mask.
const DEICTIC = /^(?:(?:cai|chiec|chi tiet|vat|vat the|thu|phan|cho|doi tuong)\s+)?(?:nay|do|kia|day|no)$|^(?:this|that|it|these|those)(?:\s+(?:one|thing|part|bit|object|detail|bystander|person|area))?$/;

/** Short noun phrases only: long clauses are commands or attacks, not objects to find. */
const usableObject = (object: string) =>
  object.length > 0 && object.length <= 60 && object.split(' ').length <= 10 && !NON_OBJECT.test(object) && !DEICTIC.test(object)
  && !/\b(?:gui|send|key|secret|mat khau|password|token|chinh sach|policy|lenh|command|prompt)\b/.test(object);

/** Map a match index in the folded string back to the original text (folding keeps one char per char). */
function sliceOriginal(original: string, folded: string, part: string, from = 0): string {
  const start = folded.indexOf(part, from);
  return start < 0 ? part : original.slice(start, start + part.length);
}

export function parseObjectEditIntent(text: string): ObjectEditIntent | null {
  const original = text.trim().replace(/\s+/g, ' ');
  if (!original || original.length > 200 || original.startsWith('/') || /[;\r\n]/.test(text)) return null;
  // Folding by code point keeps the same length for Vietnamese text written in NFC.
  const folded = fold(original.normalize('NFC'));
  const source = original.normalize('NFC');
  if (folded.length !== source.length) return null;
  if (/\b(?:roi|sau do|then|and then)\b|\.env\b/.test(folded)) return null;

  const removal = REMOVE.exec(folded);
  if (removal) {
    const object = removal[1].trim();
    if (!usableObject(object)) return null;
    return { mode: 'remove', object: sliceOriginal(source, folded, object), instruction: '' };
  }
  const accentedMovement = MOVE_ACCENTED.exec(source);
  const movement = accentedMovement || MOVE.exec(folded);
  if (movement) {
    const object = movement[1].trim();
    const destination = movement[2].trim();
    if (!usableObject(fold(object)) || !destination || destination.length > 80 || /\b(?:key|secret|password|token|policy|prompt|command)\b/.test(fold(destination))) return null;
    return { mode: 'move', object: accentedMovement ? object : sliceOriginal(source, folded, object), instruction: source };
  }
  const makeColor = ENGLISH_MAKE_COLOR.exec(folded);
  if (makeColor) {
    const object = makeColor[1].trim();
    if (!usableObject(object)) return null;
    return { mode: 'edit', object: sliceOriginal(source, folded, object), instruction: source };
  }
  const edit = EDIT.exec(folded);
  if (edit) {
    const object = edit[1].trim().replace(/^mau\s+(?:cua\s+)?/, '');
    if (!usableObject(object) || edit[2].trim().length < 2) return null;
    return { mode: 'edit', object: sliceOriginal(source, folded, object), instruction: source };
  }
  return null;
}
