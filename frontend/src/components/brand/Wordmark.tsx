import { Fragment } from "react";

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span data-testid="brand-wordmark" className={`font-display font-black tracking-tight leading-none ${className}`}>
      Tom<span data-testid="brand-mark" className="text-mark">’</span>s Gym
    </span>
  );
}

/** Display text with each U+2019 in Mark red. Only for display-face text of 20 px or more. */
export function Marked({ text }: { text: string }) {
  const parts = text.split("’");
  return (
    <>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {i > 0 && <span className="text-mark">’</span>}
          {part}
        </Fragment>
      ))}
    </>
  );
}
