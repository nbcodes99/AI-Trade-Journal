import { Fragment } from "react";

const TOKEN = /(-?\$?-?\d[\d,]*(?:\.\d+)?%?)/g;

export function Highlight({ text }: { text: string }) {
  const parts = text.split(TOKEN);
  return (
    <>
      {parts.map((part, i) => {
        if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
        const before = parts[i - 1];
        const negative = part.includes("-") && ((before === "" && i === 1) || /\s$/.test(before) || before.endsWith("("));
        return (
          <span key={i} className={negative ? "font-semibold text-destructive" : "font-semibold text-foreground"}>
            {part}
          </span>
        );
      })}
    </>
  );
}
