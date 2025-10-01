"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.irToBpmnXml = irToBpmnXml;
// renderer.ts
const bpmn_moddle_1 = __importDefault(require("bpmn-moddle"));
const RPA_EXT = {
    name: "RPA",
    uri: "http://example.com/schema/rpa",
    prefix: "rpa",
    types: [
        {
            name: "ActivityTemplateRef",
            superClass: ["Element"],
            properties: [
                { name: "templateId", isAttr: true, type: "String" },
                { name: "keyword", isAttr: true, type: "String" },
                { name: "argsJson", isAttr: true, type: "String" },
            ],
        },
    ],
};
async function irToBpmnXml(ir, actIndex) {
    const moddle = new bpmn_moddle_1.default({ rpa: RPA_EXT });
    const defs = moddle.create("bpmn:Definitions", {
        id: "Defs_1",
        targetNamespace: "http://bpmn.io/schema/bpmn",
    });
    const proc = moddle.create("bpmn:Process", {
        id: "Process_1",
        isExecutable: true,
        name: ir.metadata?.title || "Generated",
    });
    const laneSet = moddle.create("bpmn:LaneSet", {
        id: "LaneSet_1",
        lanes: [],
    });
    const laneMap = new Map();
    (ir.lanes || []).forEach((ln, i) => {
        const lane = moddle.create("bpmn:Lane", {
            id: `Lane_${i + 1}`,
            name: ln,
            flowNodeRef: [],
        });
        laneSet.lanes.push(lane);
        laneMap.set(ln, lane);
    });
    const nodeMap = new Map();
    const attachLane = (el, ln) => {
        if (ln !== undefined) {
            const l = laneMap.get(ln);
            if (l)
                l.flowNodeRef.push(el);
        }
    };
    const start = moddle.create("bpmn:StartEvent", {
        id: "StartEvent_1",
        name: "Start",
    });
    proc.flowElements = [start];
    nodeMap.set("START", start);
    const addExt = (task, tplId, args) => {
        const ext = moddle.create("rpa:ActivityTemplateRef", {
            templateId: tplId,
            keyword: actIndex[tplId]?.keyword ?? "",
            argsJson: JSON.stringify(args || {}),
        });
        task.extensionElements = moddle.create("bpmn:ExtensionElements", {
            values: [ext],
        });
    };
    for (const n of ir.flow) {
        if (n.type === "END") {
            const e = moddle.create("bpmn:EndEvent", { id: n.id, name: "End" });
            proc.flowElements.push(e);
            nodeMap.set(n.id, e);
            attachLane(e, n.lane);
        }
        else if (n.type === "TASK") {
            const t = moddle.create("bpmn:ServiceTask", { id: n.id, name: n.name });
            addExt(t, n.name, n.args);
            proc.flowElements.push(t);
            nodeMap.set(n.id, t);
            attachLane(t, n.lane);
        }
        else if (n.type === "EXCLUSIVE") {
            const g = moddle.create("bpmn:ExclusiveGateway", {
                id: n.id,
                name: n.condVar || "XOR",
            });
            proc.flowElements.push(g);
            nodeMap.set(n.id, g);
            attachLane(g, n.lane);
        }
        else if (n.type === "PARALLEL") {
            const g = moddle.create("bpmn:ParallelGateway", {
                id: n.id,
                name: "AND",
            });
            proc.flowElements.push(g);
            nodeMap.set(n.id, g);
            attachLane(g, n.lane);
        }
        else if (n.type === "TRIGGER") {
            start.name = n.name || "Start";
            attachLane(start, n.lane);
        }
    }
    for (const [from, to, meta] of ir.edges) {
        const sf = moddle.create("bpmn:SequenceFlow", {
            id: `Flow_${from}_${to}`,
            sourceRef: nodeMap.get(from === "START" ? "START" : from),
            targetRef: nodeMap.get(to),
        });
        if (meta?.cond) {
            sf.conditionExpression = moddle.create("bpmn:FormalExpression", {
                body: meta.cond,
            });
        }
        proc.flowElements.push(sf);
        if (meta?.isDefault) {
            const src = nodeMap.get(from);
            if (src && src.$type === "bpmn:ExclusiveGateway")
                src.default = sf;
        }
    }
    if (laneSet.lanes.length)
        proc.laneSets = [laneSet];
    defs.rootElements = [proc];
    const { xml } = await moddle.toXML(defs, { format: true });
    return xml;
}
