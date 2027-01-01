export type Game = {
  /** 「あそんだ」の印にも使う。別のゲームに作り直したら変える */
  id: string;
  /** public/games/ の絵の名前。書かなければ id。絵は 7 日キャッシュされるので、差し替えるときは名前を変える */
  image?: string;
  title: string;
  subtitle: string;
  description: string;
  url: string;
  /** 絵が届くまで敷いておく、絵の平均の色 */
  tone: string;
};

export const GAMES: Game[] = [
  {
    id: "nasbi",
    title: "ナスビ",
    subtitle: "オンライン4人麻雀",
    description:
      "3Dの牌をジャラっと動かして、4人でガチ対戦！空いてる卓に飛び込んで打とう。",
    url: "https://susipero.com/nasbi/",
    tone: "#3c3031",
  },
  {
    id: "kaeru",
    title: "ケロ雀",
    subtitle: "対戦麻雀ソリティア",
    description:
      "ペアを取り合うスピードバトル！CPUより先にタッチして、8人のライバルをケロッとぶっちぎれ。",
    url: "https://susipero.com/kaeru/",
    tone: "#514835",
  },
  {
    id: "sumomo",
    title: "すもも",
    subtitle: "新聞クロスワード",
    description:
      "自動生成パズルをサクッと一問。マスを埋めて、答え合わせまでひと息で。",
    url: "https://susipero.com/sumomo/",
    tone: "#a09387",
  },
  {
    id: "kirin2",
    title: "キリン将棋",
    subtitle: "からくりキリンと本将棋",
    description:
      "木彫りのからくりキリンが、駒をくわえて指してくる！首が長いほど強くて、ぜんぶで10段。囲いや手筋を決めれば図鑑に残り、勝てばとどめの駒がキリンの首に嵌まる。",
    url: "https://susipero.com/kirin/",
    tone: "#8a613f",
  },
  {
    id: "tuberun2",
    title: "TUBE RUN",
    subtitle: "万華鏡3Dランナー",
    description:
      "ガラスのビー玉になって、万華鏡の中をころがろう！筒をまわして玉を集め、水晶はギリギリでかわす。割れたら、走りの跡が一輪の花になる。",
    url: "https://susipero.com/tuberun/",
    tone: "#363b51",
  },
  {
    id: "defence",
    title: "百鬼ノ砦",
    subtitle: "陰陽師と妖怪のタワーディフェンス",
    description:
      "陰陽師になって、都へ向かう百鬼夜行を十の夜にわたって食い止めろ！侍が道で斬り結び、後ろから弓と大筒。鬼が膝をついたら、縮む輪に合わせて「討取」。",
    url: "https://susipero.com/defence/",
    tone: "#3b342e",
  },
  {
    id: "nigi",
    title: "にぎにぎパニック",
    subtitle: "寿司マッチ3パズル",
    description:
      "隣り合う寿司ネタをドラッグで入れ替えて、縦横3つそろえて消す！大連鎖でスコアを稼ぎ、時間切れ前にノルマをそろえろ。",
    url: "https://susipero.com/nigi/",
    tone: "#b97c61",
  },
  {
    id: "tsumi2",
    title: "ツミビト",
    subtitle: "人を積む物理ゲーム",
    description:
      "巨大な石の手で、人も動物も家具もつまんで積み上げろ！崩れる前に「固める」と、その姿のまま全員が像になる。高く積めば金の像。遊んでいると、対戦相手が乱入してくることも。",
    url: "https://susipero.com/tsumi/",
    tone: "#9aa7b4",
  },
  {
    id: "battlechat2",
    title: "バトルチャット2",
    subtitle: "5文字のことば当て",
    description:
      "夜の駅のパタパタ発車標で、かくれた5文字のことばを当てよう！1日1問の「きょうの駅」、3分勝負の「しゅうでん」、2人で盤を取りあう「たいせん」。",
    url: "https://susipero.com/battlechat2/",
    tone: "#534f46",
  },
  {
    id: "perorian",
    image: "perorian2",
    title: "ぺろり庵",
    subtitle: "昭和のそば屋の出前",
    description:
      "昭和33年の大晦日、そば屋の出前持ちになって「いま出ました！」せいろを肩に積み上げ、片手運転で五軒へ。塔が傾いたら、傾いたほうへ寄せてこらえろ。",
    url: "https://susipero.com/perorian/",
    tone: "#998a72",
  },
  {
    id: "ebic",
    title: "百円で海老を釣る",
    subtitle: "伊勢海老クレーンゲーム",
    description:
      "生きた伊勢海老が景品のクレーンゲーム専門店へ。千円札3枚を握りしめ、閉店までの1時間で吊り上げろ！食べるか、海に返すかはあなた次第。",
    url: "https://susipero.com/ebic/",
    tone: "#483d3c",
  },
  {
    id: "hachinyanden",
    title: "にゃんそう里見八猫伝",
    subtitle: "和風ドット絵アクション",
    description:
      "指一本で駆け抜ける戦国妖怪アクション！攻撃はおまかせ、よけて拾って強くなる。八つの珠を宿す八匹の猫を仲間に、猫又の城へ攻めのぼれ。",
    url: "https://susipero.com/hachinyanden/",
    tone: "#543766",
  },
];
