export const pdfSafe = (text: string) =>
  text
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”‟]/g, '"')
    .replace(/[–—−]/g, "-")
    .replace(/…/g, "...")
    .replace(/[•●·]/g, "-")
    .replace(/→/g, "->")
    .replace(/[   ]/g, " ")
    .replace(/[^\x20-\x7E\n]/g, "");

export const changeText = (change: number | null) =>
  change === null ? "Not enough history yet" : change === 0 ? "No change this week" : `${change > 0 ? "+" : ""}${change} ${Math.abs(change) === 1 ? "pt" : "pts"} this week`;
