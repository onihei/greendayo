import type { ReactNode } from "react";
import { GroundLight } from "./daylight";

/** 廊下の掲示板。壁にかかった木枠のコルク板に、表題を留める */
export const CorkBoard = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="corkboard">
    {(["left", "right", "top", "bottom"] as const).map((s) => <i key={s} className="rail" data-side={s} aria-hidden />)}
    <GroundLight />
    <h1 className="cork-title"><Tacks />{title}</h1>
    {children}
  </div>
);

/** 紙の上の両はしを留める、真ちゅうの画びょう */
export const Tacks = () => <><b className="tack" aria-hidden /><b className="tack" aria-hidden /></>;
