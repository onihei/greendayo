export type LabItem = {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  url: string;
  /** 絵が届くまで敷いておく、絵の平均の色 */
  tone: string;
};

export const LAB_ITEMS: LabItem[] = [
  {
    id: "shuji",
    title: "習字の時間",
    subtitle: "12人が半紙に書く、あなたのことば",
    description:
      "好きなことばを入れると、12とおりの字で書いてくれる。気に入った字は、黒板で自分の字として使える。",
    url: "/lab/shuji",
    tone: "#cbbfae",
  },
  {
    id: "yomipoyo",
    title: "よみぽよ",
    subtitle: "縦書き電子書籍リーダー",
    description:
      "パブリックドメインの名作を独自翻訳で。縦書きのページをめくって、ブラウザでそのまま読める。",
    url: "https://susipero.com/yomipoyo/",
    tone: "#b9b5b2",
  },
];
