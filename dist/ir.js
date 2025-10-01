"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateArgs = validateArgs;
exports.buildTaskNode = buildTaskNode;
function validateArgs(tpl, args) {
    const errors = [];
    for (const req of tpl.requiredArgs) {
        const v = args[req.name];
        if (v === undefined || v === null || v === "") {
            errors.push(`Missing required argument: ${req.name} (${req.type})`);
        }
        else {
            if (req.type === "boolean" && typeof v !== "boolean")
                errors.push(`Type mismatch at ${req.name}: expect boolean`);
            if (req.type === "number" && typeof v !== "number")
                errors.push(`Type mismatch at ${req.name}: expect number`);
            if (req.type === "string" && typeof v !== "string")
                errors.push(`Type mismatch at ${req.name}: expect string`);
        }
    }
    return { ok: errors.length === 0, errors };
}
function buildTaskNode(id, tplId, lane, args) {
    return { id, type: "TASK", name: tplId, lane, args };
}
