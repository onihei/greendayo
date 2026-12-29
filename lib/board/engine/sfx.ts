/** 手応えの音。エンジンは「何が起きたか」だけを伝える */
export interface Sfx {
  /** チョークが板に当たる。強さ 0..1 */
  tap(v: number): void;
  /** チョークをこする速さ (画面の px/s) */
  scratch(speed: number, on: boolean): void;
  /** 黒板消しをこする速さ */
  rub(speed: number, on: boolean): void;
  magnet(): void;
  /** 紙の張り 0..1 */
  paper(strain: number): void;
  /** 紙が抜ける */
  flap(): void;
  /** 板の枠が滑る速さ */
  slide(speed: number): void;
  /** 枠が止まる */
  thunk(): void;
}

const no = () => {};
export const SILENT: Sfx = { tap: no, scratch: no, rub: no, magnet: no, paper: no, flap: no, slide: no, thunk: no };
