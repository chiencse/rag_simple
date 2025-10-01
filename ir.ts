// ir.ts
import { z } from "zod";
import { TplDoc } from "./activities";

export type IRNode =
  | { id: string; type: "TRIGGER"; name: string; lane?: string; args?: any }
  | {
      id: string;
      type: "TASK";
      name: string;
      lane?: string;
      args?: any;
      desc?: string;
    }
  | {
      id: string;
      type: "EXCLUSIVE";
      lane?: string;
      condVar?: string;
      default?: string;
    }
  | { id: string; type: "PARALLEL"; lane?: string }
  | { id: string; type: "END"; lane?: string };
export type IREdge = [string, string, { cond?: string; isDefault?: boolean }?];
export type IR = {
  metadata?: { title?: string };
  lanes?: string[];
  flow: IRNode[];
  edges: IREdge[];
};

export function validateArgs(tpl: TplDoc, args: Record<string, any>) {
  const errors: string[] = [];
  for (const req of tpl.requiredArgs) {
    const v = args[req.name];
    if (v === undefined || v === null || v === "") {
      errors.push(`Missing required argument: ${req.name} (${req.type})`);
    } else {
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

export function buildTaskNode(
  id: string,
  tplId: string,
  lane: string,
  args: Record<string, any>
): IRNode {
  return { id, type: "TASK", name: tplId, lane, args };
}
