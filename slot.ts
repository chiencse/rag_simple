// slot.ts
import axios from "axios";
import { TplDoc, ArgSpec } from "./activities";

const FILE_RE = /\b[\w\-\s]+\.(pdf|csv|xlsx|docx|png|jpg)\b/gi;
const PATH_RE = /(\/[A-Za-z0-9_\- .]+)+/g;
const BOOL_TRUE = /\b(bật|enable|true|đúng|ghi đè|overwrite|có)\b/;
const BOOL_FALSE = /\b(false|tắt|không)\b/;

type Entity = {
  entity_group: string;
  word: string;
  start: number;
  end: number;
  score: number;
};

export async function ner(text: string): Promise<Entity[]> {
  const { data } = await axios.post("http://localhost:8009/ner", { text });
  return data.entities as Entity[];
}

// slot.ts
function castByType(val: any, type: string) {
  if (type === "boolean") {
    const s = String(val).toLowerCase();
    if (/(bật|enable|true|đúng|ghi đè|overwrite|yes|on|1)/.test(s)) return true;
    if (/(tắt|disable|false|không|no|off|0)/.test(s)) return false;
    return undefined;
  }
  if (type === "number") return Number(val);
  if (type === "string") return String(val);
  if (type === "list") return [val];
  if (type === "dictionary") return { value: val };
  return val;
}

export async function fillArgs(tpl: TplDoc, userText: string) {
  const ents = await ner(userText);
  const out: Record<string, any> = {};

  // ... (phần heuristic files/paths như bạn có)

  for (const req of tpl.requiredArgs) {
    let v: any = out[req.name]; // nếu bạn đã gán ở trên
    // ... (logic chọn v từ regex/NER như hiện tại)

    // ✅ Ép kiểu lần cuối theo spec argument
    if (v !== undefined && v !== null) {
      v = castByType(v, req.type);
    }
    out[req.name] = v;
  }
  return out;
}
