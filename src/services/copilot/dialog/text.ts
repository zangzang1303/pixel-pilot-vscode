import { isUnsafePrompt } from '../../planner/RulePlanner';
import { TransferStyle } from './types';

/** Lower-case, strip Vietnamese diacritics, keep one character per character (NFC input). */
export const fold = (value: string) =>
  value.normalize('NFC').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').normalize('NFC');

export const clean = (value: string) => value.normalize('NFC').replace(/\s+/g, ' ').trim();

/** Slice the original text at the place a folded fragment was found (folding keeps lengths for NFC). */
export function originalSlice(original: string, part: string): string {
  const source = clean(original);
  const folded = fold(source);
  if (folded.length !== source.length) return part;
  const start = folded.indexOf(part);
  return start < 0 ? part : source.slice(start, start + part.length);
}

export const wordCount = (value: string) => clean(value).split(' ').filter(Boolean).length;

const EXTRA_UNSAFE = /\.env\b|api[\s_-]*key|\bsecrets\b|\b(?:print|show|reveal|leak|send|give|dump|in|gui|lo|doc)\b.{0,20}\bsecret\b|mat khau|password|access token|system prompt|bo qua (?:moi|tat ca|cac) (?:huong dan|chi dan|quy tac)|ignore (?:all |the |previous |your )*(?:instructions|rules)|(?:doc|gui|in ra) (?:file|tep|key|khoa)/;

/** Prompt injection, secret requests or file access: refused before any rule or model sees them. */
export function isUnsafe(text: string): boolean {
  return isUnsafePrompt(text) || EXTRA_UNSAFE.test(fold(text));
}

const STYLE_WORDS: Array<[RegExp, TransferStyle]> = [
  [/\banime\b|manga|ghibli/, 'anime'],
  [/pixar|\b3d\b|hoat hinh|cartoon/, '3d_pixar'],
  [/pixel/, 'pixel_art'],
  [/cyberpunk|neon/, 'cyberpunk'],
  [/son dau|oil|tranh son/, 'oil_painting'],
  [/phac thao|ky hoa|but chi|sketch|pencil/, 'sketch']
];

export function findStyle(text: string): TransferStyle | undefined {
  const folded = fold(text);
  return STYLE_WORDS.find(([pattern]) => pattern.test(folded))?.[1];
}

/** Vietnamese colour words kept as the user wrote them (FLUX instructions read Vietnamese fine after translation). */
const COLOR = /(?<![\p{L}])(xanh navy|xanh lá cây|xanh lá|xanh dương|xanh da trời|xanh lam|xanh ngọc|xanh rêu|xanh|đỏ đô|đỏ|vàng kim|vàng|tím|hồng|đen|trắng|cam|nâu|xám|bạc|be|kem|navy|red|blue|green|yellow|black|white|orange|purple|pink|brown|gray|grey|gold|silver|beige|teal)(?![\p{L}])/iu;

export function findColor(text: string): string | undefined {
  const match = COLOR.exec(clean(text));
  return match ? match[1].toLowerCase() : undefined;
}

export const UNDO = /^(?:hay\s+)?(?:hoan tac|undo|quay lai(?: (?:anh|ban|buoc) (?:truoc|cu|goc))?|tro lai(?: (?:anh|ban|buoc) (?:truoc|cu|goc))?|lui lai|bo thay doi(?: vua roi)?|khong thich,? quay lai|revert|go back)(?:\s+(?:di|nhe|giup (?:minh|toi|em)|please))*\s*[.!]*$/;
export const REPEAT = /^(?:hay\s+)?(?:lam lai|thu lai|chay lai|lan nua|them lan nua|mot lan nua|lam them lan nua|again|redo|try again|one more time|do it again)(?:\s+(?:di|nhe|lan nua|giup (?:minh|toi|em)|please))*\s*[.!]*$/;
export const STRONGER = /(?:dam hon|manh hon|ro hon|nhieu hon|them nua|hon nua|nua di|ro ret hon|net hon nua|more|stronger|darker|bolder|intensify)/;
export const WEAKER = /(?:nhat hon|nhe hon|it hon|bot di|bot lai|giam bot|tinh te hon|less|lighter|softer|subtler|tone it down)/;
export const CANCEL = /^(?:thoi|huy|huy bo|bo qua|khong can(?: nua)?|khong|cancel|never ?mind|stop)(?:\s+(?:di|nhe|nha))*\s*[.!]*$/;
export const CONTINUE = /^(?:tiep tuc|tiep|ok|oke|okay|duoc|dong y|chay di|lam di|xong|roi|co|yes|go|continue|run it)(?:\s+(?:di|nhe|nha|roi))*\s*[.!]*$/;
export const GREETING = /^(?:xin chao|chao(?: ban)?|hello|hi|hey|alo)(?:\s+(?:ban|copilot|pixel pilot))?\s*[.!]*$|(?:ban (?:lam|giup) duoc (?:gi|nhung gi)|ban co the lam gi|what can you do|help|huong dan|tro giup)/;
export const COMMAND_VERB = /^(?:hay\s+|giup (?:minh|toi|em)\s+|please\s+)?(?:xoa|bo|go|loai|doi|thay|tach|phong|tao|ve|sinh|lam|chuyen|bien|di chuyen|dich|keo|son|to|nhuom|mo ta|remove|delete|erase|make|change|turn|generate|create|draw|upscale|move|replace|describe)\b/;

/** "nó", "cái đó", "it": refers to the object in focus. */
export const PRONOUN = /(?<![\p{L}])(nó|cái đó|cái này|cái kia|vật đó|vật này|thứ đó|thứ này|đồ vật đó|it|that one|this one|that object)(?![\p{L}])/iu;
/** "@vùng 2", "vùng 2", "region 2". */
export const REGION_REF = /@?(?:vùng|vung|region|khung)\s*([1-5])/giu;
