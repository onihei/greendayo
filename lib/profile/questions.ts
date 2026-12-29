import { SECRET, type Profile } from "@/types/profile";

export type AnswerKey = "nickname" | "age" | "born" | "job" | "interesting" | "book" | "movie" | "goal" | "treasure";
/** 声の名前でもある (public/voice/<名前>.m4a) */
export type Step = AnswerKey | "hand";

export type Question = {
  key: Step;
  /** 放送室からの問いかけ。声の台詞 (scripts/make-voice.py) と同じことば。読点だけは減らしてある。| は折り返してよい所 */
  ask: string;
  /** 紙に刷ってある見出し */
  label: string;
  hint?: string;
  chips?: string[];
  /** 候補をいくつも選べる */
  many?: boolean;
};

export const ANSWER_MAX = 40;
export { NAME_MAX } from "@/types/profile";

export const QUESTIONS: Question[] = [
  { key: "nickname", ask: "まずは、|お名前を|教えてください。|あだ名でも|いいですよ。", label: "なまえ", hint: "みんなに見える名前" },
  { key: "hand", ask: "すてきな|お名前ですね。|では、|どの字で|書きましょうか。", label: "字" },
  { key: "age", ask: "おいくつですか。|だいたいで|かまいません。", label: "とし", hint: "30代", chips: ["10代", "20代", "30代", "40代", "50代", "60代から", "永遠の17さい"] },
  { key: "born", ask: "ふるさとは|どちらですか。", label: "ふるさと", hint: "町の名前でも、だいたいでも", chips: ["北海道", "東北", "関東", "中部", "関西", "中国", "四国", "九州", "沖縄", "海のむこう"] },
  { key: "job", ask: "ふだんは|どんなお仕事を|していますか。", label: "しごと", hint: "パン屋、受験生、主夫…", chips: ["会社員", "学生", "エンジニア", "お店の人", "ものづくり", "家のこと", "さがし中"] },
  { key: "interesting", ask: "さいきん、|夢中に|なっていることは|ありますか。", label: "夢中なこと", hint: "ぬか漬け、猫、株…", chips: ["ゲーム", "音楽", "料理", "散歩", "推し活", "写真", "筋トレ", "昼寝"], many: true },
  { key: "book", ask: "好きな本を|教えてください。", label: "好きな本", hint: "題名でも、作者でも", chips: ["マンガなら何でも", "ミステリー", "絵本", "図鑑", "積んである本"] },
  { key: "movie", ask: "では、|好きな映画は|何ですか。", label: "好きな映画", hint: "何回も見たもの", chips: ["アニメ", "アクション", "こわいやつ", "泣けるやつ", "だいたい寝ちゃう"] },
  { key: "goal", ask: "これから|やってみたいことは|ありますか。", label: "やってみたいこと", hint: "大きくても、小さくても", chips: ["早起き", "ひとり旅", "お金持ち", "楽器", "畑をもつ", "のんびり暮らす"], many: true },
  { key: "treasure", ask: "いよいよ|最後の質問です。|あなたの宝物は|何ですか。", label: "宝物", hint: "ものでも、人でも", chips: ["家族", "友だち", "ペット", "思い出", "まだ見つからない"], many: true },
];

export const ANSWERS: AnswerKey[] = QUESTIONS.map((q) => q.key).filter((k): k is AnswerKey => k !== "hand");

const BODY: AnswerKey[] = ANSWERS.filter((k) => k !== "nickname");
/** 名前のほかに、ひとつでも答えてあるか。「ひみつ」は答えに数えない */
export const answered = (p: Profile | null): boolean => !!p && BODY.some((k) => !!p[k] && p[k] !== SECRET);
/** まだ聞いていない質問の数 */
export const unasked = (p: Profile): number => BODY.filter((k) => !p[k]).length;
/** 続きは何番めの質問からか。まだ何も答えていないか、ぜんぶ済んでいれば、はじめから */
export const resumeAt = (p: Profile): number => (unasked(p) === BODY.length ? 0 : Math.max(0, QUESTIONS.findIndex((q) => BODY.includes(q.key as AnswerKey) && !p[q.key as AnswerKey])));
