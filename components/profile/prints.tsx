import type { ReactNode } from "react";

// プロフ帳に刷ってある絵。線の版 (濃い色) と塗りの版 (うすい色) を少しずらして、2 色刷りのずれに見せる。

const Print = ({ size = 48, children, tint, className }: { size?: number; children: ReactNode; tint: ReactNode; className?: string }) => (
  <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden className={className} style={{ mixBlendMode: "multiply" }}>
    <g transform="translate(2 1.700)" stroke="none">{tint}</g>
    <g fill="none" stroke="var(--print-a)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">{children}</g>
  </svg>
);
const A = "var(--print-a-pale)", B = "var(--print-b)", C = "var(--print-b-pale)";

export const CakePrint = () => (
  <Print tint={<><path d="M9 27h30v12H9z" fill={C} /><path d="M24 9c3 3 3 6 0 8-3-2-3-5 0-8z" fill={B} /></>}>
    <path d="M9 40V27.500c0-1.400 1.100-2.500 2.500-2.500h25c1.400 0 2.500 1.100 2.500 2.500V40M6 40.500h36M24 25v-7M24 8.500c3 3 3 5.500 0 7.500-3-2-3-4.500 0-7.500z" />
    <path d="M9 31c2.500 3 5 3 7.500 0 2.500 3 5 3 7.500 0 2.500 3 5 3 7.500 0 2.500 3 5 3 7.500 0" />
  </Print>
);
export const HousePrint = () => (
  <Print tint={<><path d="M6 24L24 9l18 15z" fill={B} /><path d="M11 24h26v16H11z" fill={A} /></>}>
    <path d="M5 25L24 9l19 16M11 21v19h26V21M20 40V30h8v10M32.500 15.500V10h4v9" />
  </Print>
);
export const BagPrint = () => (
  <Print tint={<path d="M6 17h36v21H6z" fill={C} />}>
    <rect x="6" y="16" width="36" height="23" rx="3" />
    <path d="M17 16v-3.500c0-1.400 1.100-2.500 2.500-2.500h9c1.400 0 2.500 1.100 2.500 2.500V16M6 25c11 5 25 5 36 0M24 26.500v4" />
  </Print>
);
export const FirePrint = () => (
  <Print tint={<><path d="M24 5c2 8 12 12 12 23 0 8-5 13-12 13s-12-5-12-12c0-6 4-8 5-13 3 2 4 4 4 6 3-4 4-9 3-17z" fill={C} /><path d="M24 26c4 4 5 6 5 9 0 4-2 6-5 6s-5-2-5-6c0-3 2-5 5-9z" fill={B} /></>}>
    <path d="M24 5c2 8 12 12 12 23 0 8-5 13-12 13s-12-5-12-12c0-6 4-8 5-13 3 2 4 4 4 6 3-4 4-9 3-17z" />
    <path d="M24 27c4 3.500 4.800 5.500 4.800 8.300 0 3.700-2 5.700-4.800 5.700s-4.800-2-4.800-5.700c0-2.800 1.800-4.800 4.800-8.300z" />
  </Print>
);
export const BookPrint = () => (
  <Print tint={<><path d="M5 12c7-3 14-2 19 2v26c-5-4-12-5-19-2z" fill={A} /><path d="M43 12c-7-3-14-2-19 2v26c5-4 12-5 19-2z" fill={C} /></>}>
    <path d="M24 14c-5-4-12-5-19-2v26c7-3 14-2 19 2 5-4 12-5 19-2V12c-7-3-14-2-19 2zM24 14v26M10 19c3.500-.8 6.500-.5 9.500.8M10 25c3.500-.8 6.500-.5 9.500.8M38 19c-3.500-.8-6.500-.5-9.500.8M38 25c-3.500-.8-6.500-.5-9.500.8" />
  </Print>
);
export const FilmPrint = () => (
  <Print tint={<><path d="M6 20h36v20H6z" fill={A} /><path d="M6 12l34-6 1.500 7L7 20z" fill={B} /></>}>
    <path d="M7 20h34v18.500c0 1.400-1.100 2.500-2.500 2.500h-29C8.100 41 7 39.900 7 38.500zM7 20l-1.200-6.500c-.2-1.400.6-2.600 2-2.900L38 5.200l1.700 8.100L7 20M14.500 9.500l5 8M23 8l5 7.800M31.500 6.500l5 7.400" />
    <path d="M20.500 26v9.500l8.500-4.700z" />
  </Print>
);
export const FlagPrint = () => (
  <Print tint={<><path d="M23 6l16 6-16 7z" fill={B} /><path d="M4 41c5-13 12-18 19-18s14 5 21 18z" fill={C} /></>}>
    <path d="M4 41c5-13 12-18 19-18s14 5 21 18zM23 23V5.500L39 12l-16 6.500" />
    <path d="M14 41c1-4 4-4 6-7s1-5 3-7" strokeDasharray="1.500 4" />
  </Print>
);
export const GemPrint = () => (
  <Print tint={<><path d="M14 10h20l9 11-19 20L5 21z" fill={C} /><path d="M18 21h12l-6 20z" fill={B} /></>}>
    <path d="M14 10h20l9 11-19 20L5 21zM5 21h38M14 10l4 11 6 20 6-20 4-11M18 21l6-11 6 11" />
  </Print>
);
export const MicPrint = ({ size = 44 }: { size?: number }) => (
  <Print size={size} tint={<><rect x="16" y="5" width="16" height="24" rx="8" fill={B} /><path d="M14 42h20v3H14z" fill={A} /></>}>
    <rect x="16" y="5" width="16" height="24" rx="8" />
    <path d="M16 13h6M16 18.500h6M26 13h6M26 18.500h6M10.500 22c0 8 6 13 13.500 13s13.500-5 13.500-13M24 35v7M15 42.500h18" />
  </Print>
);
export const CameraPrint = () => (
  <Print tint={<><path d="M6 16h36v22H6z" fill={A} /><circle cx="24" cy="27" r="7" fill={B} /></>}>
    <path d="M8.500 15h6l3-5h13l3 5h6c1.400 0 2.500 1.100 2.500 2.500v19c0 1.400-1.100 2.500-2.500 2.500h-31C7.100 39 6 37.900 6 36.500v-19C6 16.100 7.100 15 8.500 15z" />
    <circle cx="24" cy="26.500" r="7.500" />
    <path d="M36 20.500h1.500" />
  </Print>
);
/** 教室のスピーカー。話しているあいだ、音の輪が出る */
export const PaSpeaker = ({ talking }: { talking: boolean }) => (
  <svg viewBox="0 0 64 56" width={60} height={52} aria-hidden data-talking={talking || undefined} className="pa">
    <rect x="3" y="4" width="46" height="46" rx="4" fill="#d8b27c" stroke="#8c6434" strokeWidth="2" />
    <rect x="8" y="9" width="36" height="36" rx="2" fill="#6b5134" />
    <g stroke="#a58356" strokeWidth="1.400">
      {[0, 1, 2, 3, 4, 5].map((i) => <path key={i} d={`M8 ${14 + i * 5.2}h36M${13 + i * 5.2} 9v36`} />)}
    </g>
    <g className="waves" fill="none" stroke="var(--red-ink)" strokeWidth="2.600" strokeLinecap="round">
      <path d="M53 20c3 4 3 10 0 14" />
      <path d="M58 15c5.500 7 5.500 17 0 24" />
    </g>
  </svg>
);
