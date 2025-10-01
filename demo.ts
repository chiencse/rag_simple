// demo.ts
import { buildTplDocs, ActivityPackages } from "./activities";
import { normalizeText } from "./normalize";
import { retrieve } from "./retrieval";
import { fillArgs } from "./slot";
import { validateArgs, buildTaskNode, IR } from "./ir";
import { irToBpmnXml } from "./renderer";
import * as fs from "node:fs";
import { stringify } from "node:querystring";
const toBool = (v: any, def: boolean) => {
  if (typeof v === "boolean") return v;
  const s = String(v ?? "").toLowerCase();
  if (/(true|yes|on|1|enable|bật|ghi đè|overwrite)/.test(s)) return true;
  if (/(false|no|off|0|disable|tắt|không)/.test(s)) return false;
  return def;
};

async function main() {
  const userRaw =
    "Tôi muốn lấy danh sách các email trong Gmail của tôi, và sau đó lưu chúng vào excel, sau đó upload file này lên Google Drive của tôi";
  const query = normalizeText(userRaw);
  console.log("User query:", userRaw);
  const docs = buildTplDocs();
  console.log(`Built ${docs.length} template docs.`, docs[0]);
  // Should use threshold and dynamic k?
  const topk = await retrieve(docs, query, 3);

  // // Lấy 2 template phù hợp: create_folder, upload_file (demo)
  // const pick = (id: string) => docs.find((d) => d.templateId === id)!;
  // const tCreate =
  //   topk
  //     .map((x) => x.doc)
  //     .find((d: any) => d.templateId.includes("create_folder")) ||
  //   pick("drive.create_folder");
  // const tUpload =
  //   topk
  //     .map((x) => x.doc)
  //     .find((d: any) => d.templateId.includes("upload_file")) ||
  //   pick("drive.upload_file");

  // // Slot filling
  // const argsCreate = await fillArgs(tCreate, userRaw);
  // const argsUpload = await fillArgs(tUpload, userRaw);
  // argsUpload["Overwrite"] = toBool(argsUpload["Overwrite"], true); // default: true
  // argsUpload["Make Folder"] = toBool(argsUpload["Make Folder"], false); // default: false
  // // Fix up đơn giản
  // if (!argsCreate["Folder name"]) argsCreate["Folder name"] = "Invoices";
  // if (!argsCreate["Parent Folder Path"])
  //   argsCreate["Parent Folder Path"] = "/Shared";
  // if (argsUpload["Overwrite"] === undefined) argsUpload["Overwrite"] = true;
  // if (!argsUpload["Folder Path"])
  //   argsUpload["Folder Path"] = "/Shared/Invoices";
  // if (!argsUpload["File name"]) argsUpload["File name"] = "aug.csv";

  // // Validate
  // for (const [tpl, args] of [
  //   [tCreate, argsCreate],
  //   [tUpload, argsUpload],
  // ] as any) {
  //   const res = validateArgs(tpl, args);
  //   if (!res.ok) throw new Error(res.errors.join("; "));
  // }

  // // Build IR (seq)
  // const ir: IR = {
  //   metadata: { title: "Drive Flow" },
  //   lanes: ["Drive"],
  //   flow: [
  //     { id: "t1", type: "TRIGGER", name: "Manual", lane: "Drive" },
  //     buildTaskNode("t_create", tCreate.templateId, "Drive", argsCreate),
  //     buildTaskNode("t_upload", tUpload.templateId, "Drive", argsUpload),
  //     { id: "end", type: "END", lane: "Drive" },
  //   ],
  //   edges: [
  //     ["START", "t_create"],
  //     ["t_create", "t_upload"],
  //     ["t_upload", "end"],
  //   ],
  // };

  // // Render BPMN
  // const actIndex = Object.fromEntries(
  //   ActivityPackages.flatMap((p) =>
  //     p.activityTemplates.map((t: any) => [
  //       t.templateId,
  //       { keyword: t.keyword },
  //     ])
  //   )
  // );
  // const xml = await irToBpmnXml(ir, actIndex);
  // fs.writeFileSync("flow.bpmn", xml, "utf-8");
  // console.log("✅ Generated BPMN -> flow.bpmn");
}

main().catch((e) => {
  console.error(e);
});
