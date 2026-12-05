import { DRAG_TEXT, LIFT_TEXT, type HealthScore } from "./healthScore";
import { severityTag, sortFindings, type BehaviourKey, type Finding, type MistakeRow, type PlanItem } from "./coachAnalysis";
import { changeText, pdfSafe } from "./insightReport";

export interface CoachPdfInput {
  health: HealthScore | null;
  windowLabel: string;
  findings: Finding[];
  notes: Partial<Record<BehaviourKey, string>>;
  mistakes: MistakeRow[];
  plan: PlanItem[];
  generatedAt?: Date;
}

type RGB = [number, number, number];
const GREEN: RGB = [22, 163, 74];
const RED: RGB = [220, 38, 38];
const AMBER: RGB = [217, 119, 6];
const INK: RGB = [31, 41, 55];
const MUTED: RGB = [107, 114, 128];
const PANEL: RGB = [246, 247, 249];

const scoreColor = (score: number): RGB => (score >= 55 ? GREEN : score >= 35 ? AMBER : RED);
const severityColor = (f: Finding): RGB => (f.severity === "high" ? RED : f.severity === "medium" ? AMBER : f.severity === "clear" ? GREEN : MUTED);

export const buildCoachPdf = async (input: CoachPdfInput) => {
  const { default: JsPDF } = await import("jspdf");
  const pdf = new JsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 18;
  const contentW = pageW - margin * 2;
  const generatedAt = input.generatedAt || new Date();
  let y = 0;

  const ensure = (needed: number) => {
    if (y + needed > pageH - 20) {
      pdf.addPage();
      y = margin;
    }
  };

  const text = (value: string, x: number, yy: number, size: number, color: RGB, bold = false, opts?: any) => {
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    pdf.setFontSize(size);
    pdf.setTextColor(color[0], color[1], color[2]);
    pdf.text(pdfSafe(value), x, yy, opts);
  };

  const paragraph = (value: string, x: number, width: number, size: number, color: RGB, bold = false, gap = 5) => {
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    pdf.setFontSize(size);
    const lines = pdf.splitTextToSize(pdfSafe(value), width) as string[];
    ensure(lines.length * gap + 2);
    pdf.setTextColor(color[0], color[1], color[2]);
    pdf.text(lines, x, y);
    y += lines.length * gap;
  };

  pdf.setFillColor(GREEN[0], GREEN[1], GREEN[2]);
  pdf.rect(0, 0, pageW, 32, "F");
  text("GLINT", margin, 12, 9, [220, 252, 231], true);
  text("AI Insights", margin, 23, 20, [255, 255, 255], true);
  text(
    `${input.windowLabel}  |  ${generatedAt.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}`,
    pageW - margin,
    23,
    9,
    [220, 252, 231],
    false,
    { align: "right" },
  );
  y = 42;

  const h = input.health;
  pdf.setFillColor(PANEL[0], PANEL[1], PANEL[2]);
  pdf.roundedRect(margin, y, contentW, 40, 3, 3, "F");
  if (h) {
    const col = scoreColor(h.score);
    text("YOUR TRADING PROFILE", margin + 6, y + 9, 8, MUTED, true);
    text(String(h.score), margin + 6, y + 27, 34, col, true);
    const numW = pdf.getTextWidth(String(h.score));
    text("/100", margin + 8 + numW, y + 27, 10, MUTED);
    text(h.label, margin + 6, y + 35, 10, col, true);
    const rx = margin + contentW / 2 + 4;
    const changeColor = h.change === null || h.change === 0 ? MUTED : h.change > 0 ? GREEN : RED;
    text(changeText(h.change), rx, y + 12, 11, changeColor, true);
    text(`Based on your ${h.tradeCount} most recent trades`, rx, y + 18, 8, MUTED);
    let ly = y + 26;
    if (h.drag) {
      text(`Pulling it down: ${DRAG_TEXT[h.drag]}`, rx, ly, 8.5, RED);
      ly += 6;
    }
    if (h.lift) text(`Lifting it: ${LIFT_TEXT[h.lift]}`, rx, ly, 8.5, GREEN);
  } else {
    text("Not enough closed trades to score yet.", margin + 6, y + 22, 11, MUTED);
  }
  y += 52;

  const heading = (title: string, sub: string) => {
    ensure(22);
    pdf.setFillColor(GREEN[0], GREEN[1], GREEN[2]);
    pdf.rect(margin, y, 1.4, 7, "F");
    text(title, margin + 5, y + 5.5, 13, INK, true);
    text(sub, pageW - margin, y + 5.5, 8, MUTED, false, { align: "right" });
    y += 13;
  };

  heading("Behaviour", "How you trade and why");
  const shown = sortFindings(input.findings).filter((f) => f.severity !== "nodata");
  const ordered = shown;
  if (ordered.length === 0) {
    paragraph("Not enough data yet. Keep journaling and your patterns will appear here.", margin, contentW, 10, MUTED);
    y += 4;
  }
  ordered.forEach((f) => {
    ensure(20);
    text(f.title, margin, y, 10.5, INK, true);
    text(severityTag(f.severity).toUpperCase(), pageW - margin, y, 8, severityColor(f), true, { align: "right" });
    y += 5.5;
    paragraph(input.notes[f.key] || f.text, margin, contentW, 10, MUTED);
    y += 4;
  });
  y += 4;

  heading("Mistakes", "The errors you keep repeating");
  if (input.mistakes.length === 0) {
    paragraph("No repeated mistakes found yet.", margin, contentW, 10, MUTED);
    y += 4;
  }
  input.mistakes.forEach((m, i) => {
    ensure(9);
    text(String(i + 1), margin, y, 10, MUTED, true);
    text(m.label, margin + 8, y, 10.5, INK, true);
    text(`${m.count} occurrence${m.count === 1 ? "" : "s"}`, pageW - margin, y, 9, RED, true, { align: "right" });
    pdf.setDrawColor(226, 229, 233);
    pdf.line(margin, y + 2.5, pageW - margin, y + 2.5);
    y += 8;
  });
  y += 8;

  heading("Improvement plan", "Three things to work on, in order");
  input.plan.forEach((p, i) => {
    ensure(26);
    text(String(i + 1).padStart(2, "0"), margin, y + 1, 16, GREEN, true);
    text(p.title, margin + 14, y, 11, INK, true);
    y += 5.5;
    const x = margin + 14;
    paragraph(p.action, x, contentW - 14, 10, MUTED);
    y += 1;
    paragraph(`Goal: ${p.goal}`, x, contentW - 14, 9.5, GREEN, true);
    y += 6;
  });

  const total = pdf.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    pdf.setPage(i);
    pdf.setDrawColor(226, 229, 233);
    pdf.line(margin, pageH - 14, pageW - margin, pageH - 14);
    text("Glint - AI Insights", margin, pageH - 8, 8, MUTED);
    text(`Page ${i} of ${total}`, pageW - margin, pageH - 8, 8, MUTED, false, { align: "right" });
  }
  return pdf;
};
