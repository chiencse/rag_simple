"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ner = ner;
exports.fillArgs = fillArgs;
// slot.ts
const axios_1 = __importDefault(require("axios"));
const FILE_RE = /\b[\w\-\s]+\.(pdf|csv|xlsx|docx|png|jpg)\b/gi;
const PATH_RE = /(\/[A-Za-z0-9_\- .]+)+/g;
const BOOL_TRUE = /\b(bật|enable|true|đúng|ghi đè|overwrite|có)\b/;
const BOOL_FALSE = /\b(false|tắt|không)\b/;
async function ner(text) {
    const { data } = await axios_1.default.post("http://localhost:8009/ner", { text });
    return data.entities;
}
// slot.ts
function castByType(val, type) {
    if (type === "boolean") {
        const s = String(val).toLowerCase();
        if (/(bật|enable|true|đúng|ghi đè|overwrite|yes|on|1)/.test(s))
            return true;
        if (/(tắt|disable|false|không|no|off|0)/.test(s))
            return false;
        return undefined;
    }
    if (type === "number")
        return Number(val);
    if (type === "string")
        return String(val);
    if (type === "list")
        return [val];
    if (type === "dictionary")
        return { value: val };
    return val;
}
async function fillArgs(tpl, userText) {
    const ents = await ner(userText);
    const out = {};
    // ... (phần heuristic files/paths như bạn có)
    for (const req of tpl.requiredArgs) {
        let v = out[req.name]; // nếu bạn đã gán ở trên
        // ... (logic chọn v từ regex/NER như hiện tại)
        // ✅ Ép kiểu lần cuối theo spec argument
        if (v !== undefined && v !== null) {
            v = castByType(v, req.type);
        }
        out[req.name] = v;
    }
    return out;
}
