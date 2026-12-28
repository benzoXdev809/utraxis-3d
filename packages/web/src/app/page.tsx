/**
 * =============================================================================
 * Editor Page
 * =============================================================================
 *
 * Main application page. Composes the 3D canvas, input panel, controls
 * panel, and export bar into the full editor experience.
 */

"use client";

import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import dynamic from "next/dynamic";
import { motion } from "framer-motion";
import { Settings2, CodeXml, MessageCircle, Download, Undo2, Redo2, Brush, Grid3x3 } from "lucide-react";
import type { CaptureFn, Export3DTools, Export3DFormat, ShapeSource } from "@/components/editor-canvas";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";
import { InputPanel } from "@/components/input-panel";
import { ControlsPanel } from "@/components/controls-panel";
import { ExportModal } from "@/components/export-bar";
import { EmbedDialog } from "@/components/embed-dialog";
import { DownloadDialog } from "@/components/download-dialog";
import { FeedbackDialog } from "@/components/feedback-dialog";
import { PartBar, type PartsProps } from "@/components/parts-panel";
import { BuildBar, HandleButtons, VIEWS, type ViewName } from "@/components/handle-bar";
import type { ArtSource } from "@/components/build-panel";
import { changeSolid, copySolid, removeSolid } from "@/lib/solids";
import { BRUSH_SIZE, PAINT_TOOLS, PaintBar } from "@/components/paint-bar";
import { droppedFiles, importFiles } from "@/lib/import-file";
import { backdropKind } from "@/lib/backdrop";
import { sketchToSvg } from "@/lib/sketch";
import { NEXT_LINES, useViewSettings } from "@/lib/view-settings";
import { ShortcutsDialog } from "@/components/shortcuts-dialog";
import { EarlierNotice } from "@/components/earlier-notice";
import { NewsDialog, UpdateButton, UpdateNotice, useUpdates } from "@/components/update-notice";
import { isDesktop } from "@/lib/save-file";
import { watchOpenedFiles } from "@/lib/opened-files";
import { animationOf, useProject, defaultProject, downloadProject, readProjectFile, restyle, visibleText, PART_MOVE, type Project } from "@/lib/project";
import type { GizmoMode, PaintOp, PaintTool, PartInfo, PartStyle, PartStyles, SolidShape } from "utraxis3d/types";
import { useLanguage, useT } from "@/lib/i18n";
import { WelcomeDialog } from "@/components/welcome-dialog";
import { fromTemplate, TEMPLATES, type TemplateId } from "@/lib/templates";
import { STORAGE_KEYS } from "@/lib/storage";

const EditorCanvas = dynamic(
  () =>
    import("@/components/editor-canvas").then((mod) => mod.EditorCanvas),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full bg-muted rounded-lg animate-pulse" />
    ),
  }
);

const NO_PARTS: PartInfo[] = [];
/** The feedback form needs a mail service: it is shown once one is set up */
const feedback = !isDesktop && process.env.NEXT_PUBLIC_FEEDBACK === "1";
const DEFAULT_PAINT_TOOL: PaintTool = { tool: "brush", color: "#ffd60a", size: 0.03, tolerance: 0.12, face: true };

/** Arrow keys move the selected part by this share of the shape */
const NUDGE: Record<string, [number, number]> = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, 1], arrowdown: [0, -1] };

/** The change a key makes to the place of a part, or null for other keys. */
function placePart(key: string, big: boolean, style: PartStyle): PartStyle | null {
  const round = (value: number, min: number, max: number) => Math.round(Math.min(max, Math.max(min, value)) * 1000) / 1000;
  const nudge = NUDGE[key];
  if (nudge) {
    const step = big ? 0.05 : 0.01;
    return {
      x: round((style.x ?? 0) + nudge[0] * step, -PART_MOVE, PART_MOVE),
      y: round((style.y ?? 0) + nudge[1] * step, -PART_MOVE, PART_MOVE),
    };
  }
  if (key !== "[" && key !== "]" && key !== "{" && key !== "}") return null;
  const way = key === "[" || key === "{" ? 1 : -1;
  return { turn: round((style.turn ?? 0) + way * (big ? 15 : 5), -180, 180) };
}

export default function Home() {
  const t = useT();
  const language = useLanguage();
  useEffect(() => { document.documentElement.lang = language; }, [language]);
  // --- Editor state ---
  const { project, ready, saveFailed, keepForNextVersion, earlier, forgetEarlier, bringBack, update, undo, redo, canUndo, canRedo } = useProject();
  const { inputTab } = project;
  const [pixelSvg, setPixelSvg] = useState("");
  const [textSvg, setTextSvg] = useState("");
  const [paused, setPaused] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [topPanel, setTopPanel] = useState<"toolbar" | "settings">("toolbar");
  const [lightingOpen, setLightingOpen] = useState(false);
  const [embedOpen, setEmbedOpen] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  // --- Handles, views and building ---
  const [gizmo, setGizmo] = useState<GizmoMode | null>("move");
  const [view3d, setView3d] = useState<ViewName | null>(null);
  const [builtSize, setBuiltSize] = useState<[number, number, number] | null>(null);
  const showView = (name: ViewName) => {
    setView3d(name);
    setResetKey((k) => k + 1);
  };
  const handleSolidsBuilt = useCallback(({ size, failed }: { size: [number, number, number]; failed: number[] }) => {
    setBuiltSize(size);
    if (failed.length > 0) setMessage("One shape could not be made. Check its size or its drawing.");
  }, []);

  const latestProject = useRef(project);
  latestProject.current = project;

  // --- Parts ---
  const [parts, setParts] = useState<PartInfo[]>([]);
  const [selectedPart, setSelectedPart] = useState<number | null>(null);
  const latestPart = useRef(selectedPart);
  latestPart.current = selectedPart;
  const handlePartsChange = useCallback((next: PartInfo[]) => {
    setParts(next);
    setSelectedPart((id) => {
      if (next.some((part) => part.id === id)) return id;
      // A hole is not a part of the result, but it stays selected
      const { inputTab: tab, solids } = latestProject.current;
      return tab === "build" && solids.some((solid) => solid.id === id) ? id : null;
    });
  }, []);

  // --- Painting and mosaic ---
  const [painting, setPainting] = useState(false);
  const [paintTool, setPaintTool] = useState<PaintTool>(DEFAULT_PAINT_TOOL);
  // Sculpting needs a much wider touch than painting: it keeps a size of its own
  const [sculptSize, setSculptSize] = useState(0.12);
  const activeTool = paintTool.tool === "sculpt" ? { ...paintTool, size: sculptSize } : paintTool;
  const changeTool = (next: PaintTool) => {
    const wasSculpt = paintTool.tool === "sculpt";
    const isSculpt = next.tool === "sculpt";
    if (wasSculpt && isSculpt) setSculptSize(next.size);
    setPaintTool({ ...next, size: wasSculpt || isSculpt ? paintTool.size : next.size });
  };
  const [burstKey, setBurstKey] = useState(0);
  const [view, setView] = useViewSettings();
  const counterRef = useRef<HTMLSpanElement>(null);
  const [help, setHelp] = useState(false);
  const cycleLines = useCallback(() => setView((current) => ({ lines: NEXT_LINES[current.lines] })), [setView]);
  /** Ask the settings panel to show one of its sections */
  const [sectionRequest, setSectionRequest] = useState({ section: "", count: 0 });

  // --- Messages ---
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    if (saveFailed) setMessage("Too large to keep in this browser. Save a project file (Ctrl+S) so nothing is lost.");
  }, [saveFailed]);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 5000);
    return () => clearTimeout(timer);
  }, [message]);
  const handleCanvasError = useCallback((error: Error) => setMessage(error.message), []);

  // --- New versions ---
  const updates = useUpdates({ ready, saveNow: keepForNextVersion, onMessage: setMessage });
  const [news, setNews] = useState(false);

  // --- Export ---
  const captureFnRef = useRef<CaptureFn | null>(null);
  const export3DRef = useRef<Export3DTools | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [exportPreviewOpen, setExportPreviewOpen] = useState(false);
  const [recording, setRecording] = useState(false);

  const registerCapture = useCallback((fn: CaptureFn) => { captureFnRef.current = fn; }, []);
  const registerCanvas = useCallback((canvas: HTMLCanvasElement) => { canvasRef.current = canvas; }, []);
  const register3DExport = useCallback((tools: Export3DTools) => { export3DRef.current = tools; }, []);
  const inspectModel = useCallback(async () => (await export3DRef.current?.inspect()) ?? null, []);

  const handle3DExport = (format: Export3DFormat, sizeMm: number) => {
    const name = inputTab === "text" ? project.text : inputTab === "file" ? project.fileName.replace(/\.[^.]+$/, "") : "";
    const slug = name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase();
    export3DRef.current?.save(format, { filename: slug || "utraxis-3d", sizeMm })
      .catch((error) => {
        console.error("3D export failed:", error);
        setMessage("The 3D file could not be saved.");
      });
  };

  // --- Tutorial and ready models ---
  const [welcome, setWelcome] = useState(false);
  const [modelsOnly, setModelsOnly] = useState(false);
  const [requestedDemo, setRequestedDemo] = useState<TemplateId>();
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("demo");
    const demo = TEMPLATES.find(({ id }) => id === requested);
    if (demo) {
      setRequestedDemo(demo.id);
      setWelcome(true);
      return;
    }
    try {
      if (!localStorage.getItem(STORAGE_KEYS.welcomed)) setWelcome(true);
    } catch {
      // Storage blocked: the tutorial would come back every time, so it stays in the settings
    }
  }, []);
  const changeWelcome = (open: boolean) => {
    setWelcome(open);
    if (open) return;
    setModelsOnly(false);
    if (requestedDemo) {
      const url = new URL(window.location.href);
      url.searchParams.delete("demo");
      window.history.replaceState(null, "", url);
      setRequestedDemo(undefined);
    }
    try {
      localStorage.setItem(STORAGE_KEYS.welcomed, "1");
    } catch {
      // Kept for this visit only
    }
  };
  const openTemplate = (id: TemplateId) => {
    update(fromTemplate(id, latestProject.current, t));
    setSelectedPart(null);
    setPainting(false);
    setResetKey((k) => k + 1);
  };

  // --- Project file ---
  const handleOpenProject = useCallback((file: File) => {
    readProjectFile(file).then((opened) => {
      update(opened);
      setMessage(null);
    }, () => setMessage("This file is not a valid Utraxis 3D project."));
  }, [update]);

  const saveProject = useCallback((toSave: Project) => {
    downloadProject(toSave).catch(() => setMessage("The project could not be saved."));
  }, []);

  // Big files take a moment to read: only the last one picked counts
  const importCount = useRef(0);
  const handleFiles = useCallback((files: File[]) => {
    const id = ++importCount.current;
    importFiles(files).then((patch) => {
      if (id !== importCount.current) return;
      const { partStyles, paint } = latestProject.current;
      update({ ...patch, partStyles: { ...partStyles, file: {} }, paint: { ...paint, file: [] } });
      setSelectedPart(null);
      setMessage(null);
    }, (error: Error) => setMessage(error.message || "This file could not be read."));
  }, [update]);

  // --- Solids ---
  const changeSolidById = useCallback((id: number, change: Partial<SolidShape>) => {
    const solids = changeSolid(latestProject.current.solids, id, change);
    // The next step of a drag may come before the screen is redrawn
    latestProject.current = { ...latestProject.current, solids };
    update({ solids });
  }, [update]);
  const removeSolidById = useCallback((id: number) => {
    const { solids, partStyles, paint } = latestProject.current;
    const rest = removeSolid(solids, id, partStyles.build, paint.build);
    update({ solids: rest.solids, partStyles: { ...partStyles, build: rest.styles }, paint: { ...paint, build: rest.paint } });
    setSelectedPart(null);
  }, [update]);
  /** Keys that act on the selected solid. True when the key was one of them */
  const solidKey = useCallback((key: string, big: boolean, copy: boolean) => {
    const { inputTab: tab, solids } = latestProject.current;
    const solid = tab === "build" ? solids.find((entry) => entry.id === latestPart.current) : undefined;
    if (!solid) return false;
    const step = big ? 10 : 1;
    const nudge = NUDGE[key];
    if (copy) {
      const made = key === "d" ? copySolid(solids, solid.id) : null;
      if (!made) return false;
      update({ solids: made.solids });
      setSelectedPart(made.id);
    } else if (nudge) {
      changeSolidById(solid.id, { at: [solid.at[0] + nudge[0] * step, solid.at[1] + nudge[1] * step, solid.at[2]] });
    } else if (key === "pageup" || key === "pagedown") {
      changeSolidById(solid.id, { at: [solid.at[0], solid.at[1], solid.at[2] + (key === "pageup" ? step : -step)] });
    } else if (key === "[" || key === "]" || key === "{" || key === "}") {
      const [x, y, z] = solid.turn ?? [0, 0, 0];
      const angle = z + (key === "[" || key === "{" ? 1 : -1) * (big ? 15 : 5);
      changeSolidById(solid.id, { turn: [x, y, ((angle + 540) % 360) - 180] });
    } else if (key === "delete" || key === "backspace") {
      removeSolidById(solid.id);
    } else {
      return false;
    }
    return true;
  }, [update, changeSolidById, removeSolidById]);

  // --- Keyboard shortcuts ---
  const latestPainting = useRef(painting);
  latestPainting.current = painting;
  const latestTool = useRef(paintTool.tool);
  latestTool.current = paintTool.tool;
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === "s") {
        e.preventDefault();
        saveProject(latestProject.current);
        return;
      }
      // Leave typing, and controls that already use the key, alone
      const target = e.target as HTMLElement;
      if (target.closest("textarea, select, [contenteditable], [role=dialog], input:not([type=color])")) return;
      if (mod && key === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && key === "y") {
        e.preventDefault();
        redo();
      } else if (mod && key === "d" && solidKey(key, false, true)) {
        e.preventDefault();
      } else if (!mod && key === " " && !target.closest("button, [role=slider], [role=switch]")) {
        e.preventDefault();
        setPaused((v) => !v);
      } else if (mod || e.altKey) {
        return;
      } else if (key === "?") {
        setHelp(true);
      } else if (key === "f") {
        setView((current) => ({ counter: !current.counter }));
      } else if (key === "h") {
        cycleLines();
      } else if (key === "x") {
        setView((current) => ({ axes: !(current.axes ?? latestProject.current.inputTab === "build") }));
      } else if (!latestPainting.current && latestPart.current !== null && (key === "g" || key === "r" || key === "s")) {
        setGizmo(key === "g" ? "move" : key === "r" ? "turn" : "scale");
      } else if (key === "p") {
        setPainting((v) => !v);
        setSelectedPart(null);
      } else if (key === "r") {
        update({ zoom: defaultProject.zoom });
        setResetKey((k) => k + 1);
      } else if (latestPainting.current) {
        const picked = PAINT_TOOLS.find((entry) => entry.key.toLowerCase() === key);
        if (picked) setPaintTool((tool) => ({ ...tool, tool: picked.tool }));
        else if (key === "m") setPaintTool((tool) => ({ ...tool, mirror: !tool.mirror }));
        else if (key === "[" || key === "]") {
          const factor = key === "[" ? 0.8 : 1.25;
          const resize = (size: number) => Math.min(BRUSH_SIZE.max, Math.max(BRUSH_SIZE.min, size * factor));
          if (latestTool.current === "sculpt") setSculptSize(resize);
          else setPaintTool((tool) => ({ ...tool, size: resize(tool.size) }));
        } else if (key === "escape") setPainting(false);
      } else if (!target.closest("[role=slider]") && solidKey(key, e.shiftKey, false)) {
        e.preventDefault();
      } else if (latestPart.current !== null && !target.closest("[role=slider]") && placePart(key, e.shiftKey, {})) {
        e.preventDefault();
        const { partStyles, inputTab: tab } = latestProject.current;
        const id = latestPart.current;
        update({ partStyles: { ...partStyles, [tab]: restyle(partStyles[tab], [id], placePart(key, e.shiftKey, partStyles[tab][id] ?? {})!) } });
      } else if (key === "escape") {
        setSelectedPart(null);
      } else if ((key === "delete" || key === "backspace") && latestPart.current !== null) {
        e.preventDefault();
        const { partStyles, inputTab: tab } = latestProject.current;
        update({ partStyles: { ...partStyles, [tab]: restyle(partStyles[tab], [latestPart.current], { hidden: true }) } });
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [undo, redo, update, saveProject, setView, cycleLines, solidKey]);

  // --- Drag-and-drop and paste ---
  const [isDragging, setIsDragging] = useState(false);
  const [dropCount, setDropCount] = useState(0);
  const dragCounterRef = useRef(0);

  // Files opened from the system ("Open with"), once the last session is back
  useEffect(() => {
    if (!isDesktop || !ready) return;
    return watchOpenedFiles((files) => {
      handleFiles(files);
      setDropCount((n) => n + 1);
      // The file comes first: the tutorial waits for the next start
      setWelcome(false);
    }, setMessage);
  }, [ready, handleFiles]);

  useEffect(() => {
    const handleDragEnter = (e: DragEvent) => {
      e.preventDefault();
      dragCounterRef.current++;
      if (e.dataTransfer?.types.includes("Files")) {
        setIsDragging(true);
      }
    };
    const handleDragLeave = (e: DragEvent) => {
      e.preventDefault();
      dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
      if (dragCounterRef.current === 0) setIsDragging(false);
    };
    const handleDragOver = (e: DragEvent) => {
      e.preventDefault();
    };
    const handleDrop = (e: DragEvent) => {
      e.preventDefault();
      dragCounterRef.current = 0;
      setIsDragging(false);
      if (!e.dataTransfer?.types.includes("Files")) return;
      droppedFiles(e.dataTransfer).then((files) => {
        if (files.length === 1 && files[0].name.toLowerCase().endsWith(".json")) {
          handleOpenProject(files[0]);
        } else {
          handleFiles(files);
          setDropCount((n) => n + 1);
        }
      }, () => setMessage("This folder could not be read."));
    };
    const handlePaste = (e: ClipboardEvent) => {
      const text = e.clipboardData?.getData("text/plain") ?? "";
      const isTyping = (e.target as HTMLElement).closest?.("input, textarea, [contenteditable]");
      if (isTyping && text) return;
      const file = e.clipboardData?.files[0]
        ?? (/^\s*<(\?xml|!--|!doctype|svg)/i.test(text) ? new File([text], "pasted.svg", { type: "image/svg+xml" }) : null);
      if (!file) return;
      e.preventDefault();
      handleFiles([file]);
      setDropCount((n) => n + 1);
    };

    window.addEventListener("dragenter", handleDragEnter);
    window.addEventListener("dragleave", handleDragLeave);
    window.addEventListener("dragover", handleDragOver);
    window.addEventListener("drop", handleDrop);
    window.addEventListener("paste", handlePaste);
    return () => {
      window.removeEventListener("dragenter", handleDragEnter);
      window.removeEventListener("dragleave", handleDragLeave);
      window.removeEventListener("dragover", handleDragOver);
      window.removeEventListener("drop", handleDrop);
      window.removeEventListener("paste", handlePaste);
    };
  }, [handleOpenProject, handleFiles]);

  // Show the artwork of the active tab. When switching to an empty tab,
  // keep showing what was displayed before.
  const sketchSvg = useMemo(() => sketchToSvg(project.sketch), [project.sketch]);
  const freeDrawing = project.sketchMode === "free";
  const svgByTab: Record<typeof inputTab, string> = {
    text: textSvg,
    draw: freeDrawing ? sketchSvg : pixelSvg,
    code: project.customSvg.trim(),
    file: project.fileSvg,
    build: "",
  };
  const isFile = inputTab === "file" && project.fileKind !== "svg";
  // Solids are shown even when there is none left: the floor to build on stays
  // What the free pad shows is told apart: erasing it empties the view
  const freePad = inputTab === "draw" && freeDrawing;
  const tabSource: ShapeSource = inputTab === "build"
    ? { kind: "solids", data: "solids", tab: inputTab }
    : isFile
      ? { kind: project.fileKind, data: project.fileData, tab: inputTab }
      : { kind: "svg", data: svgByTab[inputTab], tab: inputTab, free: freePad };
  const [lastSource, setLastSource] = useState(tabSource);
  // A drawing that was erased is gone from the view too
  const erased = freePad && !tabSource.data && !!lastSource.free;
  const shown = !!tabSource.data || erased;
  if (shown && (tabSource.data !== lastSource.data || tabSource.kind !== lastSource.kind)) {
    setLastSource(tabSource);
  }
  const source = shown ? tabSource : lastSource;

  // Parts of one tool mean nothing in another
  const shownTab = useRef(source.tab);
  useEffect(() => {
    if (shownTab.current === source.tab) return;
    shownTab.current = source.tab;
    setSelectedPart(null);
  }, [source.tab]);

  // Paint goes on the shape that is shown
  const paintOn = source.tab;
  // What one stroke did is one step: undo takes both sides of a mirrored one back
  const onPaint = (...ops: PaintOp[]) => {
    const { paint } = latestProject.current;
    const next = { ...paint, [paintOn]: [...paint[paintOn], ...ops] };
    // A long stroke makes several steps: the next one may come before the screen is redrawn
    latestProject.current = { ...latestProject.current, paint: next };
    update({ paint: next });
  };
  const movePart = useCallback((id: number, x: number, y: number) => {
    const { partStyles } = latestProject.current;
    update({ partStyles: { ...partStyles, [paintOn]: restyle(partStyles[paintOn], [id], { x, y }) } });
  }, [paintOn, update]);
  const changePart = useCallback((id: number, change: PartStyle) => {
    const { partStyles } = latestProject.current;
    const next = { ...partStyles, [paintOn]: restyle(partStyles[paintOn], [id], change) };
    latestProject.current = { ...latestProject.current, partStyles: next };
    update({ partStyles: next });
  }, [paintOn, update]);

  // --- View and building ---
  const building = source.tab === "build";
  const showAxes = view.axes ?? building;
  const sharp = view.sharp;
  const angle = building ? VIEWS[view3d ?? "3d"] : VIEWS.front;
  const handles = { mode: gizmo, onMode: setGizmo, axes: showAxes, onAxes: (axes: boolean) => setView({ axes }) };
  const art: ArtSource[] = [
    { label: "My text", name: visibleText(project.text).split("\n")[0].slice(0, 24) || "Text", svg: textSvg, icon: "text" },
    { label: "My drawing", name: "Drawing", svg: freeDrawing ? sketchSvg : pixelSvg, icon: "drawing" },
  ];
  const clearPaint = () => update({ paint: { ...project.paint, [paintOn]: [] } });
  const startPainting = () => {
    setPainting((v) => !v);
    setSelectedPart(null);
    setControlsOpen(false);
  };
  const showMosaic = () => {
    update({ mosaic: !project.mosaic });
    if (project.mosaic) return;
    setSectionRequest(({ count }) => ({ section: "mosaic", count: count + 1 }));
    setControlsOpen(true);
    setTopPanel("settings");
  };

  // An empty tool still shows the last shape, whose parts are not its own
  const partsProps: PartsProps = {
    project,
    parts: tabSource.data ? parts : NO_PARTS,
    styles: project.partStyles[inputTab],
    selected: selectedPart,
    onSelect: setSelectedPart,
    onStylesChange: (styles: PartStyles) => update({ partStyles: { ...project.partStyles, [inputTab]: styles } }),
  };

  return (
    <main className="relative w-screen overflow-hidden bg-background h-[100svh]">
      {/* Layer 0: 3D Canvas */}
      <div className="absolute inset-0 z-0">
        <EditorCanvas
          source={ready ? source : null}
          project={project}
          paused={paused}
          frozen={exportPreviewOpen}
          recording={recording}
          resetKey={resetKey}
          showLightHelper={controlsOpen && lightingOpen}
          selectedPart={tabSource.data ? selectedPart : null}
          onSelectPart={setSelectedPart}
          onPartsChange={handlePartsChange}
          onError={handleCanvasError}
          registerCapture={registerCapture}
          registerCanvas={registerCanvas}
          register3DExport={register3DExport}
          paintTool={painting ? activeTool : null}
          onPaint={onPaint}
          showDividers={view.lines === "always" ? true : view.lines === "hidden" ? false : undefined}
          onPartMove={movePart}
          gizmo={gizmo}
          onPartChange={changePart}
          onSolidChange={changeSolidById}
          onSolidsBuilt={handleSolidsBuilt}
          showAxes={showAxes}
          angle={angle}
          counterRef={view.counter ? counterRef : undefined}
          sharp={sharp}
          onPickColor={(color) => setPaintTool((tool) => ({ ...tool, color, tool: "brush" }))}
          burstKey={burstKey}
        />
      </div>

      {/* Layer 1: Ambient overlay */}
      {!project.transparentBg && backdropKind(project.backdrop) === "color" && <>
      <div
        className="pointer-events-none absolute inset-0 z-[1]"
        style={{
          background:
            "radial-gradient(ellipse at center, oklch(0.13 0.01 275 / 0.15) 0%, transparent 70%)",
        }}
      />
      <div
        className="pointer-events-none absolute inset-0 z-[1]"
        style={{
          background:
            "radial-gradient(ellipse at center, transparent 50%, oklch(0 0 0 / 0.3) 100%)",
        }}
      />
      </>}

      {/* Layer 2: UI */}
      <div className="pointer-events-none absolute inset-0 z-10 flex flex-col p-5">
        {/* Left toolbar + content panel */}
        <motion.div
          initial={{ opacity: 0, x: -12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.25, delay: 0.2 }}
          className={`pointer-events-none relative ${topPanel === "toolbar" ? "z-20" : "z-[8]"}`}
        >
          <InputPanel
            project={project}
            onChange={update}
            onPixelSvgChange={setPixelSvg}
            onTextSvgChange={setTextSvg}
            onFiles={handleFiles}
            parts={partsProps.parts}
            selectedPart={selectedPart}
            onSelectPart={setSelectedPart}
            onFocus={() => setTopPanel("toolbar")}
            dropCount={dropCount}
            onRemoveSolid={removeSolidById}
            onShowModels={() => { setModelsOnly(true); setWelcome(true); }}
            art={art}
            builtSize={builtSize}
          />
        </motion.div>

      </div>

      {/* Top-right buttons. On a narrow phone they wrap, clear of the toolbar on the left */}
      <div className={`pointer-events-none absolute top-5 right-5 flex gap-2 max-md:gap-1 max-sm:max-w-[calc(100vw-6.5rem)] max-sm:flex-wrap max-sm:justify-end [&>button]:pointer-events-auto ${topPanel === "settings" ? "z-[60]" : "z-[8]"}`}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("Undo")}
              onClick={undo}
              disabled={!canUndo}
              className="rounded-full bg-card/70 backdrop-blur-xl border border-white/[0.06] shadow-[0_8px_32px_oklch(0_0_0/0.4)] h-10 w-10"
            >
              <Undo2 className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{t("Undo")}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("Redo")}
              onClick={redo}
              disabled={!canRedo}
              className="rounded-full bg-card/70 backdrop-blur-xl border border-white/[0.06] shadow-[0_8px_32px_oklch(0_0_0/0.4)] h-10 w-10"
            >
              <Redo2 className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{t("Redo")}</TooltipContent>
        </Tooltip>
        {feedback && <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("Feedback")}
              onClick={() => setFeedbackOpen(true)}
              className="rounded-full bg-card/70 backdrop-blur-xl border border-white/[0.06] shadow-[0_8px_32px_oklch(0_0_0/0.4)] h-10 w-10"
            >
              <MessageCircle className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{t("Feedback")}</TooltipContent>
        </Tooltip>}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("Paint")}
              aria-pressed={painting}
              onClick={startPainting}
              className={`rounded-full bg-card/70 backdrop-blur-xl border border-white/[0.06] shadow-[0_8px_32px_oklch(0_0_0/0.4)] h-10 w-10 ${painting ? "text-primary" : ""}`}
            >
              <Brush className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{t("Paint (P)")}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("Mosaic")}
              aria-pressed={project.mosaic}
              onClick={showMosaic}
              className={`rounded-full bg-card/70 backdrop-blur-xl border border-white/[0.06] shadow-[0_8px_32px_oklch(0_0_0/0.4)] h-10 w-10 ${project.mosaic ? "text-primary" : ""}`}
            >
              <Grid3x3 className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{t("Mosaic")}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("Download 3D")}
              onClick={() => setDownloadOpen(true)}
              className="rounded-full bg-card/70 backdrop-blur-xl border border-white/[0.06] shadow-[0_8px_32px_oklch(0_0_0/0.4)] h-10 w-10"
            >
              <Download className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{t("Download 3D")}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("Embed")}
              onClick={() => setEmbedOpen(true)}
              className="rounded-full bg-card/70 backdrop-blur-xl border border-white/[0.06] shadow-[0_8px_32px_oklch(0_0_0/0.4)] h-10 w-10"
            >
              <CodeXml className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{t("Embed")}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("Settings")}
              onClick={() => { setControlsOpen((v) => !v); setTopPanel("settings"); }}
              className={`rounded-full bg-card/70 backdrop-blur-xl border border-white/[0.06] shadow-[0_8px_32px_oklch(0_0_0/0.4)] h-10 w-10 ${
                controlsOpen ? "text-primary" : ""
              }`}
            >
              <Settings2 className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{t("Settings")}</TooltipContent>
        </Tooltip>
      </div>

      {/* Right-side settings panel */}
      <motion.div
        inert={!controlsOpen}
        initial={{ opacity: 0, x: 20, pointerEvents: "none" as const }}
        animate={controlsOpen
          ? { opacity: 1, x: 0, pointerEvents: "auto" as const }
          : { opacity: 0, x: 20, pointerEvents: "none" as const }
        }
        transition={{ duration: 0.2 }}
        className={`absolute top-5 right-5 bottom-5 max-md:left-5 ${topPanel === "settings" ? "z-[60]" : "z-[8]"}`}
      >
            <ControlsPanel
              {...partsProps}
              onChange={update}
              paused={paused}
              onPausedChange={setPaused}
              onReset={() => setResetKey((k) => k + 1)}
              onClose={() => setControlsOpen(false)}
              onLightingSectionChange={setLightingOpen}
              onSaveProject={() => saveProject(project)}
              onOpenProject={handleOpenProject}
              onNewProject={() => update(defaultProject)}
              onShowShortcuts={() => setHelp(true)}
              onShowTutorial={() => setWelcome(true)}
              onShowNews={() => setNews(true)}
              onLookForUpdate={updates.look}
              sharp={sharp}
              onSharpChange={(value) => setView({ sharp: value })}
              onBurst={() => setBurstKey((k) => k + 1)}
              sectionRequest={sectionRequest}
            />
      </motion.div>

      {!painting && !building && <PartBar {...partsProps} handles={<HandleButtons {...handles} />} />}
      {building && !painting && !exportPreviewOpen && !recording && (
        <BuildBar {...handles} view={view3d ?? "3d"} onView={showView} />
      )}
      {painting && !exportPreviewOpen && !recording && (
        <PaintBar
          tool={activeTool}
          onChange={changeTool}
          onClear={clearPaint}
          onUndo={undo}
          onDone={() => setPainting(false)}
          canClear={project.paint[paintOn].length > 0}
          canUndo={canUndo}
          lines={view.lines}
          onCycleLines={cycleLines}
        />
      )}

      {/* Frame counter: click to hide, F to bring it back */}
      {view.counter && (
        <button
          onClick={() => setView({ counter: false })}
          title={t("Frames per second (F to show or hide)")}
          className="fixed left-1/2 top-1 z-[20] -translate-x-1/2 whitespace-nowrap rounded-full bg-black/45 px-2.5 py-0.5 font-mono text-[10px] text-white/80 backdrop-blur-md"
        >
          <span ref={counterRef}>{t("idle")}</span>
        </button>
      )}

      <ShortcutsDialog open={help} onOpenChange={setHelp} />
      <NewsDialog open={news} onOpenChange={setNews} />
      {!recording && !exportPreviewOpen && !welcome && (
        <UpdateNotice state={updates.state} onInstall={updates.install} onClose={updates.close} onShowNews={() => setNews(true)} />
      )}
      {!recording && !exportPreviewOpen && !welcome && updates.state.step === "idle" && earlier && (
        <EarlierNotice
          onBringBack={() => { bringBack(); setSelectedPart(null); setResetKey((k) => k + 1); }}
          onClose={forgetEarlier}
        />
      )}
      <WelcomeDialog open={welcome} onOpenChange={changeWelcome} onTemplate={openTemplate} requested={requestedDemo} ready={ready} modelsOnly={modelsOnly} />

      {/* Brand */}
      <div className="pointer-events-none absolute bottom-5 left-5 z-[5] flex items-center gap-2 max-md:hidden">
        <img src="/icons/192x192.png" alt="" className="h-9 w-9" />
        <h1 className="text-sm font-semibold tracking-tight text-white [text-shadow:0_1px_4px_oklch(0_0_0/0.5)]">Utraxis 3D</h1>
        <UpdateButton looking={updates.looking} newer={updates.newer} onLook={updates.look} />
      </div>

      {/* Drag-and-drop overlay */}
      {isDragging && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="fixed inset-0 z-[100] flex items-center justify-center"
        >
          <div className="absolute inset-2 rounded-2xl border-2 border-dashed border-white/20 bg-card/40 flex flex-col items-center justify-center gap-4">
            <svg className="h-16 w-16 text-white/50" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
            </svg>
            <span className="text-xl font-medium text-white/60">{t("Drop an SVG, an image, a 3D model with its textures, or a project")}</span>
          </div>
        </motion.div>
      )}

      {/* Transient message */}
      {message && (
        <motion.div
          role="status"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="fixed top-36 left-1/2 -translate-x-1/2 z-[70] max-w-[90vw] rounded-full bg-black/70 backdrop-blur-xl border border-white/[0.1] px-4 py-2 text-xs text-white/80"
        >
          {t(message)}
        </motion.div>
      )}

      {/* Feedback widget */}
      {feedback && <FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />}

      {/* Download dialog */}
      <DownloadDialog
        open={downloadOpen}
        onOpenChange={setDownloadOpen}
        onDownload={handle3DExport}
        inspect={inspectModel}
        separatePieces={project.mosaic && project.mosaicSettings.where === "all" && !(project.mosaicSettings.piece === "cube" && project.mosaicSettings.gap === 0)}
        forPrinting={building || project.plate.style !== "none"}
        designSize={building && builtSize ? Math.round(Math.max(...builtSize) * 100) / 100 || undefined : undefined}
      />

      {/* Embed dialog */}
      <EmbedDialog
        open={embedOpen}
        onOpenChange={setEmbedOpen}
        project={project}
        activeSvg={source.kind === "svg" ? source.data : ""}
      />

      {/* Export modal — out of the way while painting, without losing its settings */}
      <div className={painting ? "hidden" : "contents"}>
      <ExportModal
        canvasRef={canvasRef}
        captureFn={captureFnRef}
        animate={paused ? "none" : animationOf(project)}
        animateSpeed={project.animateSpeed}
        effect={paused ? "none" : project.effect}
        transparent={project.transparentBg}
        onPreviewOpen={setExportPreviewOpen}
        onRecordingChange={setRecording}
        onError={setMessage}
      />
      </div>
    </main>
  );
}
