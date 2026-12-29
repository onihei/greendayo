import type { SVGProps } from "react";

// 下タブの絵。線の太さ 1.7、角は丸く。ぜんぶ同じ 26x26 の枠に描く。
const base: SVGProps<SVGSVGElement> = {
  width: 26, height: 26, viewBox: "0 0 26 26", fill: "none", stroke: "currentColor",
  strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true,
};

export const BoardIcon = () => (
  <svg {...base}>
    <path d="M3.2 5.2h19.6v13.2H3.2z" />
    <path d="M7 10.2c1.6-1.7 2.6-1.6 3 0s1.500 1.7 2.800.1 2.300-1.300 2.900.2" />
    <path d="M7 14.600h5.200" />
    <path d="M5.600 21.300h14.800" />
    <path d="M16.200 21.100v-1.600h3v1.600" />
  </svg>
);
/** 折って渡す手紙 */
export const NoteIcon = () => (
  <svg {...base}>
    <path d="M4 7.200h18v12.600H4z" />
    <path d="M4 7.400l9 7 9-7" />
    <path d="M4 19.600l6.500-7.100M22 19.600l-6.500-7.100" />
  </svg>
);
export const GameIcon = () => (
  <svg {...base}>
    <path d="M8.200 7.500h9.600c3 0 5 3.600 5.200 8.200.1 2.800-2.600 3.600-4.200 1.600l-1.600-2H8.800l-1.600 2c-1.600 2-4.300 1.200-4.200-1.600.2-4.600 2.200-8.200 5.200-8.200z" />
    <path d="M8.900 9.900v3.200M7.300 11.500h3.200" />
    <path d="M16.200 12.600h.01M18.400 10.600h.01" strokeWidth={2.400} />
  </svg>
);
export const FlaskIcon = () => (
  <svg {...base}>
    <path d="M10.300 3.800h5.400M11.300 4v6.200L5.600 19.300c-.9 1.500.1 3.100 1.800 3.100h11.200c1.700 0 2.700-1.600 1.800-3.100l-5.700-9.100V4" />
    <path d="M8.300 16.200c1.600-1.100 2.900-1 4.500 0s3 1 4.600-.2" />
    <path d="M12.200 19.300h.01M15 18.700h.01" strokeWidth={2.200} />
  </svg>
);
/** プロフ帳 */
export const BookIcon = () => (
  <svg {...base}>
    <path d="M6.400 3.800h13.200c.9 0 1.600.7 1.600 1.600v15.200c0 .9-.7 1.600-1.600 1.600H6.400z" />
    <path d="M4.300 7.300h3.800M4.300 13h3.800M4.300 18.700h3.800" />
    <circle cx="14" cy="10.400" r="2.400" />
    <path d="M10.200 17.800c.4-2.300 1.900-3.300 3.800-3.300s3.400 1 3.800 3.300" />
  </svg>
);
export const SpeakerIcon = ({ on }: { on: boolean }) => (
  <svg {...base} width={22} height={22}>
    <path d="M4 10.200v5.600h3.700l5 4.200V6l-5 4.200z" />
    {on ? <path d="M16.400 10c1.300 1.700 1.300 4.300 0 6M19.200 7.700c2.500 3 2.500 7.600 0 10.600" /> : <path d="M17 10.300l5 5.400M22 10.300l-5 5.400" />}
  </svg>
);
