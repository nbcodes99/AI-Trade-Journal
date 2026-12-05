import {
  DAYS,
  DRAG_TEXT,
  LIFT_TEXT,
  type DayStat,
  type HealthScore,
} from "./healthScore";

export interface ReportSections {
  overview: string;
  strengths: string;
  weaknesses: string;
  behavior: string;
  recommendation: string;
}

const MARKERS: { key: keyof ReportSections; pattern: RegExp }[] = [
  { key: "overview", pattern: /OVERVIEW\s*:/i },
  { key: "strengths", pattern: /WHAT YOU.RE DOING WELL\s*:/i },
  { key: "weaknesses", pattern: /WHAT.S HURTING YOUR PERFORMANCE\s*:/i },
  { key: "behavior", pattern: /YOUR BEHAVIORAL PATTERNS\s*:/i },
  { key: "recommendation", pattern: /MY RECOMMENDATION FOR YOU\s*:/i },
];

const EDGE_DECOR =
  /^[\s*#_\p{Extended_Pictographic}️‍]+|[\s*#_\p{Extended_Pictographic}️‍]+$/gu;

export const parseReport = (raw: string): ReportSections => {
  const found = MARKERS.map((m) => {
    const hit = m.pattern.exec(raw);
    return hit
      ? { key: m.key, start: hit.index, end: hit.index + hit[0].length }
      : null;
  })
    .filter(
      (x): x is { key: keyof ReportSections; start: number; end: number } =>
        x !== null,
    )
    .sort((a, b) => a.start - b.start);

  const out: ReportSections = {
    overview: "",
    strengths: "",
    weaknesses: "",
    behavior: "",
    recommendation: "",
  };
  found.forEach((f, i) => {
    const next = found[i + 1];
    out[f.key] = raw
      .slice(f.end, next ? next.start : raw.length)
      .replace(EDGE_DECOR, "");
  });
  return out;
};

export const hasUsableReport = (
  s: Partial<ReportSections> | null | undefined,
) =>
  !!s &&
  !!(s.strengths?.trim() || s.weaknesses?.trim() || s.recommendation?.trim());

export const toPoints = (text: string | null | undefined): string[] => {
  if (!text) return [];
  const cleaned = text
    .replace(/\r/g, "")
    .replace(/\*\*|__/g, "")
    .trim();
  if (!cleaned) return [];
  const lines = cleaned
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*•●]|\d+[.)])\s*/, "").trim())
    .filter(Boolean);
  if (lines.length > 1) return lines;
  return (lines[0] || "")
    .replace(/([.!?])\s+/g, "$1\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
};

export const pdfSafe = (text: string) =>
  text
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”‟]/g, '"')
    .replace(/[–—−]/g, "-")
    .replace(/…/g, "...")
    .replace(/[•●·]/g, "-")
    .replace(/→/g, "->")
    .replace(/[   ]/g, " ")
    .replace(/[^\x20-\x7E\n]/g, "");

export interface PdfInput {
  health: HealthScore | null;
  days: DayStat[];
  best: DayStat | null;
  worst: DayStat | null;
  sections: Pick<
    ReportSections,
    "strengths" | "weaknesses" | "behavior" | "recommendation"
  >;
  generatedAt?: Date;
}

type RGB = [number, number, number];
const GREEN: RGB = [22, 163, 74];
const RED: RGB = [220, 38, 38];
const AMBER: RGB = [217, 119, 6];
const BLUE: RGB = [37, 99, 235];
const INK: RGB = [31, 41, 55];
const MUTED: RGB = [107, 114, 128];
const PANEL: RGB = [246, 247, 249];

const scoreColor = (score: number): RGB =>
  score >= 55 ? GREEN : score >= 35 ? AMBER : RED;

const signed = (n: number, digits = 1) =>
  `${n >= 0 ? "+" : ""}${n.toFixed(digits)}%`;

export const changeText = (change: number | null) =>
  change === null
    ? "Not enough history yet"
    : change === 0
      ? "No change this week"
      : `${change > 0 ? "+" : ""}${change} ${Math.abs(change) === 1 ? "pt" : "pts"} this week`;

export const buildInsightsPdf = async (input: PdfInput) => {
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

  const text = (
    value: string,
    x: number,
    yy: number,
    size: number,
    color: RGB,
    bold = false,
    opts?: any,
  ) => {
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    pdf.setFontSize(size);
    pdf.setTextColor(color[0], color[1], color[2]);
    pdf.text(pdfSafe(value), x, yy, opts);
  };

  pdf.setFillColor(GREEN[0], GREEN[1], GREEN[2]);
  pdf.rect(0, 0, pageW, 32, "F");
  text("GLINT", margin, 12, 9, [220, 252, 231], true);
  text("AI Insights Report", margin, 23, 20, [255, 255, 255], true);
  text(
    generatedAt.toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    }),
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
    text("TRADER HEALTH", margin + 6, y + 9, 8, MUTED, true);
    text(String(h.score), margin + 6, y + 27, 34, col, true);
    const numW = pdf.getTextWidth(String(h.score));
    text("/100", margin + 8 + numW, y + 27, 10, MUTED);
    text(h.label, margin + 6, y + 35, 10, col, true);

    const rx = margin + contentW / 2 + 4;
    const changeColor =
      h.change === null || h.change === 0 ? MUTED : h.change > 0 ? GREEN : RED;
    text(changeText(h.change), rx, y + 12, 11, changeColor, true);
    text(
      `Based on your ${h.tradeCount} most recent trades`,
      rx,
      y + 18,
      8,
      MUTED,
    );
    let ly = y + 26;
    if (h.drag) {
      text(`Pulling it down: ${DRAG_TEXT[h.drag]}`, rx, ly, 8.5, RED);
      ly += 6;
    }
    if (h.lift) text(`Lifting it: ${LIFT_TEXT[h.lift]}`, rx, ly, 8.5, GREEN);
  } else {
    text(
      "Not enough closed trades to score yet.",
      margin + 6,
      y + 22,
      11,
      MUTED,
    );
  }
  y += 48;

  const colW = (contentW - 6) / 2;
  const dayTile = (
    label: string,
    stat: DayStat | null,
    x: number,
    col: RGB,
  ) => {
    pdf.setFillColor(PANEL[0], PANEL[1], PANEL[2]);
    pdf.roundedRect(x, y, colW, 22, 3, 3, "F");
    text(label, x + 5, y + 7, 8, MUTED, true);
    if (stat) {
      text(stat.day, x + 5, y + 16, 15, col, true);
      text(`${stat.count} trades, ${signed(stat.roi)}`, x + 28, y + 16, 9, INK);
    } else {
      text("Not enough data", x + 5, y + 16, 10, MUTED);
    }
  };
  dayTile("BEST DAY", input.best, margin, GREEN);
  dayTile("WORST DAY", input.worst, margin + colW + 6, RED);
  y += 30;

  const maxAbs = Math.max(1, ...input.days.map((d) => Math.abs(d.roi)));
  const barArea = 16;
  const slot = contentW / 7;
  text("NET RESULT BY WEEKDAY", margin, y, 8, MUTED, true);
  y += 4;
  const baseline = y + barArea;
  pdf.setDrawColor(220, 224, 229);
  pdf.line(margin, baseline, margin + contentW, baseline);
  input.days.forEach((d, i) => {
    const bh = Math.max(
      d.count ? 0.8 : 0,
      (Math.abs(d.roi) / maxAbs) * (barArea - 1),
    );
    const col = d.roi >= 0 ? GREEN : RED;
    pdf.setFillColor(col[0], col[1], col[2]);
    const bx = margin + i * slot + slot * 0.25;
    if (d.roi >= 0) pdf.rect(bx, baseline - bh, slot * 0.5, bh, "F");
    else pdf.rect(bx, baseline, slot * 0.5, bh * 0.4, "F");
    text(
      DAYS[i],
      margin + i * slot + slot / 2,
      baseline + 7,
      7.5,
      MUTED,
      false,
      { align: "center" },
    );
  });
  y = baseline + 16;

  const section = (title: string, tag: string, col: RGB, points: string[]) => {
    if (!points.length) return;
    ensure(24);
    pdf.setFillColor(col[0], col[1], col[2]);
    pdf.rect(margin, y, 1.4, 7, "F");
    text(title, margin + 5, y + 5.5, 12, INK, true);
    text(tag, pageW - margin, y + 5.5, 8, col, true, { align: "right" });
    y += 12;
    points.forEach((p) => {
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(10);
      const lines = pdf.splitTextToSize(pdfSafe(p), contentW - 7) as string[];
      ensure(lines.length * 5 + 3);
      pdf.setFillColor(col[0], col[1], col[2]);
      pdf.circle(margin + 2, y - 1.2, 0.8, "F");
      pdf.setTextColor(INK[0], INK[1], INK[2]);
      pdf.text(lines, margin + 6, y);
      y += lines.length * 5 + 2.5;
    });
    y += 5;
  };

  section(
    "What you do well",
    "KEEP DOING",
    GREEN,
    toPoints(input.sections.strengths),
  );
  section("What is going wrong", "FIX THIS", RED, [
    ...toPoints(input.sections.weaknesses),
    ...toPoints(input.sections.behavior),
  ]);
  section(
    "Plan for next week",
    "NEXT WEEK",
    BLUE,
    toPoints(input.sections.recommendation),
  );

  const total = pdf.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    pdf.setPage(i);
    pdf.setDrawColor(226, 229, 233);
    pdf.line(margin, pageH - 14, pageW - margin, pageH - 14);
    text("Glint - AI Insights", margin, pageH - 8, 8, MUTED);
    text(`Page ${i} of ${total}`, pageW - margin, pageH - 8, 8, MUTED, false, {
      align: "right",
    });
  }

  return pdf;
};
