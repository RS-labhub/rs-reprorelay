import s from "./home.module.css";

const marks = [".", "+", ":", "*", "[]", "{ }", "/", "\\", "< >", "o", "..", "-"];

export function AsciiBackground({ variant = 0 }: { variant?: number }) {
  const symbols = Array.from({ length: 76 }, (_, index) => {
    const value = (index * 7919 + variant * 3571) % 104729;
    return { x: (value * 13) % 1200, y: 12 + (value * 7) % 390, text: marks[(value + index) % marks.length] };
  });
  return <div className={s.ascii} aria-hidden="true">
    <svg viewBox="0 0 1200 420" preserveAspectRatio="xMidYMid slice">
      <g className={s.drift}>{symbols.filter((_, index) => index % 2 === 0).map((mark, index) => <text key={index} x={mark.x} y={mark.y}>{mark.text}</text>)}</g>
      <g className={s.counterDrift}>{symbols.filter((_, index) => index % 2 !== 0).map((mark, index) => <text key={index} x={mark.x} y={mark.y}>{mark.text}</text>)}</g>
    </svg>
  </div>;
}
