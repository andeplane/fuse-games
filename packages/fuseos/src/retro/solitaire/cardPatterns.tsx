import type { ReactNode } from "react";

import { CARD_HEIGHT, CARD_WIDTH } from "./cascade";

export function frame(children: ReactNode, background: string) {
  return (
    <svg
      viewBox={`0 0 ${CARD_WIDTH} ${CARD_HEIGHT}`}
      width={CARD_WIDTH}
      height={CARD_HEIGHT}
      aria-hidden="true"
      style={{ display: "block", shapeRendering: "auto" }}
    >
      <rect
        x="0.5"
        y="0.5"
        width={CARD_WIDTH - 1}
        height={CARD_HEIGHT - 1}
        rx="4"
        fill="#fff"
        stroke="#000"
      />
      <clipPath id="card-back-clip">
        <rect
          x="4"
          y="4"
          width={CARD_WIDTH - 8}
          height={CARD_HEIGHT - 8}
          rx="2"
        />
      </clipPath>
      <g clipPath="url(#card-back-clip)">
        <rect
          x="4"
          y="4"
          width={CARD_WIDTH - 8}
          height={CARD_HEIGHT - 8}
          fill={background}
        />
        {children}
      </g>
    </svg>
  );
}

export function diamonds(id: string, background: string, line: string) {
  return frame(
    <>
      <pattern id={id} width="8" height="8" patternUnits="userSpaceOnUse">
        <path
          d="M4 0 L8 4 L4 8 L0 4 Z"
          fill="none"
          stroke={line}
          strokeWidth="1"
        />
      </pattern>
      <rect
        x="4"
        y="4"
        width={CARD_WIDTH - 8}
        height={CARD_HEIGHT - 8}
        fill={`url(#${id})`}
      />
    </>,
    background,
  );
}

export function weave() {
  return frame(
    <>
      <pattern
        id="card-back-weave"
        width="12"
        height="12"
        patternUnits="userSpaceOnUse"
      >
        <rect x="0" y="0" width="6" height="6" fill="#c8a050" />
        <rect x="6" y="6" width="6" height="6" fill="#c8a050" />
        <rect x="6" y="0" width="6" height="6" fill="#8a5a20" />
        <rect x="0" y="6" width="6" height="6" fill="#8a5a20" />
        <line x1="0" y1="3" x2="6" y2="3" stroke="#a07030" />
        <line x1="6" y1="9" x2="12" y2="9" stroke="#a07030" />
        <line x1="9" y1="0" x2="9" y2="6" stroke="#6a4010" />
        <line x1="3" y1="6" x2="3" y2="12" stroke="#6a4010" />
      </pattern>
      <rect
        x="4"
        y="4"
        width={CARD_WIDTH - 8}
        height={CARD_HEIGHT - 8}
        fill="url(#card-back-weave)"
      />
    </>,
    "#8a5a20",
  );
}

export function argyle() {
  return frame(
    <>
      <pattern
        id="card-back-argyle"
        width="16"
        height="24"
        patternUnits="userSpaceOnUse"
      >
        <path d="M8 0 L16 12 L8 24 L0 12 Z" fill="#006000" />
        <path
          d="M8 4 L14 12 L8 20 L2 12 Z"
          fill="none"
          stroke="#ff0"
          strokeWidth="0.7"
        />
      </pattern>
      <rect
        x="4"
        y="4"
        width={CARD_WIDTH - 8}
        height={CARD_HEIGHT - 8}
        fill="url(#card-back-argyle)"
      />
    </>,
    "#00a000",
  );
}
