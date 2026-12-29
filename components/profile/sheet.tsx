"use client";

import clsx from "clsx";
import { useRef, type ReactNode } from "react";
import { Ink } from "@/components/ink/ink";
import { handSeed } from "@/lib/board/hand";
import { hash, rng } from "@/lib/board/random";
import { QUESTIONS, type AnswerKey } from "@/lib/profile/questions";
import { SECRET, type Profile } from "@/types/profile";
import { BagPrint, BookPrint, CakePrint, CameraPrint, FilmPrint, FirePrint, FlagPrint, GemPrint, HousePrint, MicPrint } from "./prints";

export const handOfProfile = (p: Profile) => p.hand ?? handSeed(p.userId);
const label = (k: AnswerKey) => QUESTIONS.find((q) => q.key === k)!.label;

type Props = {
  p: Profile;
  /** いま聞かれている欄 */
  asking?: AnswerKey | null;
  /** いま書き込まれた欄。1 画ずつ書いて見せる */
  fresh?: AnswerKey | null;
  onPick?: (k: AnswerKey) => void;
  onPhoto?: (f: File) => void;
  photoBusy?: boolean;
  /** 紹介文。write は、書いて見せるか、まだ届いている途中か */
  intro: { text: string; write?: boolean | "more" };
  onWritten?: () => void;
  /** 書いている紙を触られた (待たずに、ぜんぶ見たい) */
  onHurry?: () => void;
  /** ほかの人のページなら、その人の名前 */
  whose?: string;
  /** 紹介文の下に置くもの */
  children?: ReactNode;
  introRef?: React.Ref<HTMLElement>;
};

/** プロフ帳の見開き。左のページにアンケート、右のページに紹介文 */
export function ProfileSheet({ p, asking, fresh, onPick, onPhoto, photoBusy, intro, onWritten, onHurry, whose, children, introRef }: Props) {
  const field = (k: AnswerKey, art: ReactNode, cls: string) => (
    <Field key={k} k={k} v={p[k] ?? ""} art={art} cls={cls} hand={handOfProfile(p)} asking={asking === k} fresh={fresh === k} onPick={onPick} />
  );
  return (
    <div className="binder">
      <article className="refill" aria-label="アンケート">
        <Holes />
        <header className="refill-title">
          <h1>{whose ? `${whose}さんの` : "わたしの"}<wbr />プロフィール</h1>
          <p>放送室のアンケート</p>
        </header>
        <div className="refill-top">
          <Photo url={p.photoUrl} name={p.nickname} onPhoto={onPhoto} busy={photoBusy} />
          {field("nickname", null, "f-name")}
          {field("age", <CakePrint />, "f-age")}
          {field("born", <HousePrint />, "f-born")}
        </div>
        {field("job", <BagPrint />, "f-job")}
        {field("interesting", <FirePrint />, "f-hot")}
        <div className="refill-pair">
          {field("book", <BookPrint />, "f-book")}
          {field("movie", <FilmPrint />, "f-movie")}
        </div>
        {field("goal", <FlagPrint />, "f-goal")}
        {field("treasure", <GemPrint />, "f-gem")}
      </article>
      <article className="refill refill-intro" aria-label="紹介文" ref={introRef}>
        <Holes />
        <header className="refill-title">
          <MicPrint />
          <h2>こんな人です</h2>
        </header>
        <div className="ruled" onClick={onHurry}>
          {intro.text ? (
            <Ink text={intro.text} hand={handOfProfile(p)} size={20} line={34} salt="intro" write={intro.write} onWritten={onWritten} />
          ) : (
            <p className="ruled-empty">{intro.write === "more" ? "" : "まだ書いてありません"}</p>
          )}
        </div>
        {intro.text && <p className="refill-note">アンケートの答えをもとに、AI が書いた文章です</p>}
        {children}
      </article>
    </div>
  );
}

const Holes = () => (
  <span className="holes" aria-hidden>
    {[0, 1, 2, 3, 4, 5].map((i) => <i key={i}><Ring /></i>)}
  </span>
);

/** とじ具の輪。手前から見下ろすので、弧に見える。両はしは穴の中の暗がりに入る */
const ARC = "M4 21C8 2 66 2 70 21";
const Ring = () => (
  <svg className="hoop" viewBox="0 0 74 24" fill="none" strokeLinecap="round">
    <path className="hoop-shade" d="M7 19C16 9 58 9 67 19" stroke="#0a2224" strokeOpacity="0.42" strokeWidth="4" />
    <path d={ARC} stroke="#4c5250" strokeWidth="5.200" />
    <path d={ARC} stroke="url(#ring-metal)" strokeWidth="4" />
    <path d="M10 11.600C22 4.600 52 4.600 62 10.400" stroke="#fff" strokeOpacity="0.92" strokeWidth="1.150" />
    <defs>
      <linearGradient id="ring-metal" gradientUnits="userSpaceOnUse" x1="4" y1="0" x2="70" y2="0">
        <stop offset="0" stopColor="#5d6361" /><stop offset="0.14" stopColor="#a9adab" /><stop offset="0.34" stopColor="#dfe1e0" /><stop offset="0.6" stopColor="#b4b8b6" /><stop offset="0.84" stopColor="#8d9290" /><stop offset="1" stopColor="#4f5553" />
      </linearGradient>
    </defs>
  </svg>
);

function Field({ k, v, art, cls, hand, asking, fresh, onPick }: {
  k: AnswerKey; v: string; art: ReactNode; cls: string; hand: number; asking: boolean; fresh: boolean; onPick?: (k: AnswerKey) => void;
}) {
  const n = [...v].length;
  const name = k === "nickname";
  const size = name ? 38 : n <= 9 ? 24 : n <= 18 ? 21 : 18;
  const body = (
    <>
      <span className="f-label">{label(k)}</span>
      {art && <span className="f-art">{art}</span>}
      <span className="f-ink">
        {!v ? null : v === SECRET ? <Himitsu k={k} /> : <Ink text={v} hand={hand} size={size} fit={name ? 21 : undefined} line={name ? 46 : Math.round(size * 1.34)} salt={k} write={fresh} />}
      </span>
    </>
  );
  const c = clsx("field", cls);
  return onPick ? (
    <button type="button" className={c} data-field={k} data-asking={asking || undefined} onClick={() => onPick(k)} aria-label={`${label(k)}: ${v || "まだ書いていません"}。書き直す`}>
      {body}
    </button>
  ) : (
    <div className={c} data-field={k} data-asking={asking || undefined}>{body}</div>
  );
}

/** 判子。手で押すので、欄ごとに向きと位置と濃さが少しちがう */
function Himitsu({ k }: { k: string }) {
  const r = rng(hash(`himitsu${k}`));
  return <span className="himitsu" style={{ rotate: `${(-9 + r() * 12).toFixed(1)}deg`, marginLeft: 4 + r() * 16, opacity: 0.62 + r() * 0.24 }}>ひみつ</span>;
}

function Photo({ url, name, onPhoto, busy }: { url: string | null; name: string; onPhoto?: (f: File) => void; busy?: boolean }) {
  const file = useRef<HTMLInputElement>(null);
  const inner = url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt={`${name}の写真`} referrerPolicy="no-referrer" />
  ) : (
    <span className="photo-empty">
      <CameraPrint />
      {onPhoto && <span>写真をはる</span>}
    </span>
  );
  if (!onPhoto) return <span className="photo">{inner}</span>;
  return (
    <>
      <button type="button" className="photo" data-busy={busy || undefined} onClick={() => file.current?.click()} aria-label={url ? "写真を替える" : "写真をはる"}>
        {inner}
      </button>
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onPhoto(f);
        }}
      />
    </>
  );
}
