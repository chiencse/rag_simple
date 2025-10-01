// normalize.ts
import * as utils from "wink-nlp-utils";

const SYN = new Map<string, string>([
  ["thư", "email"],
  ["gmail", "email"],
  ["mail", "email"],
  ["ổ đĩa", "drive"],
  ["google drive", "drive"],
  ["thư mục", "folder"],
  ["tải lên", "upload"],
  ["tải xuống", "download"],
  ["ghi đè", "overwrite"],
]);

export function normalizeText(s: string) {
  let x = s.toLowerCase();
  x = utils.string.removeExtraSpaces(x);
  // map đồng nghĩa đơn giản
  for (const [a, b] of SYN) x = x.replaceAll(a, b);
  return x;
}
