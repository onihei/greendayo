/** ひらがなや閉じかっこのあとに、漢字・カタカナ・英数字が来る所と、読点や句点のあと。「伊勢海老クレーンゲーム」のような、漢字とカタカナの境めも */
const TURN = /(?<=[ぁ-ん」』）])(?=[^ぁ-んー〜、。！？…」』）\s])|(?<=[、。！？])(?=[^ー〜、。！？…」』）\s])|(?<=[一-龠]{2})(?=[ァ-ヴー]{3})/g;
/** 「飛び込む」「入れ替える」のような、送りがなをはさむ言葉の途中 */
const INSIDE = /[一-龠々][いきぎしじちひびみりえけげせねべめれ]$/;
/** 短いかぎかっこの中 */
const OPENED = /「[^「」]{1,8}$/, CLOSES = /^[^「」]{0,8}」/;

/** 日本語の文に、折り返してよい所の印 (|) を入れる */
export const phrases = (text: string): string =>
  text.replace(TURN, (_, i: number) => {
    const before = text.slice(0, i), after = text.slice(i);
    if (INSIDE.test(before) && /^[一-龠]/.test(after)) return "";
    return OPENED.test(before) && CLOSES.test(after) ? "" : "|";
  });
