# 字・絵・音・声の出どころ

画面に出す権利表記は `public/credits.html`（各ページのいちばん下の「つかっているもの」）。ここを変えたら、あちらも直す。

## 字

| もの | もと | 条件 |
| --- | --- | --- |
| 書き順のデータ `public/strokes/` | [KanjiVG](http://kanjivg.tagaini.net)（Copyright (C) Ulrich Apel、2026-07-14 の版）を `scripts/build-strokes.py` で詰め直した | **CC BY-SA 3.0**。詰め直したデータも同じ条件（`public/strokes/LICENSE.txt`）。出典の表記が要る |
| 漢字を読みこむ順番 | [KANJIDIC2](https://www.edrdg.org/wiki/index.php/KANJIDIC_Project) の頻度。中身は入れていない | EDRDG のライセンス。出典の表記が要る |
| 記号・英数字の一部 `lib/board/symbols.ts` | KanjiVG に無いものを自作 | |
| 見出しの字 | Klee One 600（Google Fonts） | SIL OFL 1.1 |
| プロフ帳などに「刷ってある」字 | Zen Maru Gothic 700 / 900（Google Fonts） | SIL OFL 1.1 |

書き順データに無い字（めずらしい漢字など）は、見ている人の端末の字を、チョークの質感で写して描く。
絵文字は、よく使う 87 個を自作の線画（`lib/board/doodles.ts`）で描き、無いものだけ端末の絵文字を写す。

## 絵

| ファイル | 作り方 |
| --- | --- |
| 黒板・枠・粉受け・チョーク・黒板消し・マグネット・写真の紙・天井・時計・スピーカー・光 | 絵のファイルは無い。`lib/board/engine/shaders*.ts` で計算して描いている |
| 黒板の上の習字「みんなの黒板」 | 絵のファイルは無い。`lib/board/engine/wall.ts` が、習字の時間と同じ筆（`lib/ink/brush.ts`）で書く |
| `public/tex/cork.webp` `desk.webp` `desk-wide.webp` `rail-h.webp` `rail-v.webp` | OpenAI の画像生成（言葉は下）を、`scripts/make-tex.py` でつなぎ目の出ないタイルにした。木枠は `rail-h`（横）と `rail-v`（縦）。`desk-wide` は PC の机で、同じ傷が並ばないように、180 度まわした自分とつないである |
| `public/tex/snaps.webp` | 粉受けに立てかけた写真 2 枚（富士と茶畑、桜の川）。OpenAI の画像生成を、`scripts/make-tex.py` で 1 枚に並べた |
| `public/tex/hanshi.webp` | 自作（`scripts/make-hanshi.py`）。しわと折り目のちがう 5 枚を、横に並べてある |
| 画びょう・とじ具の輪・プロフ帳の絵・下タブの絵 | 自作の SVG（`components/`） |
| `public/chalk/sushi.txt` | 自作の線画。黒板の手描きと同じ形のデータ（`lib/board/strokes.ts`） |
| `app/icon.svg` `favicon.ico` `apple-icon.png` `public/icons/` | 自作のお寿司の印 |
| `app/opengraph-image.jpg` | このサイトの黒板に描いて撮ったもの |
| `public/games/*.webp` | それぞれのゲームの画面（`scripts/game-posters.mjs` で撮った）。`shuji.webp` は習字のページ |
| `public/icon-512.png` | 旧サイトの印。外から参照されているかもしれないので残してある |

### 画像生成に頼んだ言葉

ことわりがなければ `gpt-image-2.6-sunburst`、2048 x 2048、high。同じ言葉でも、同じ絵は返らない。

- **コルク**（`c2_a.png`）: Straight-on photograph of the plain surface of a school corridor cork notice board, showing a section about one metre across, photographed from two metres away. Fine, even cork granules of about 2 to 4 millimetres, warm tan to light honey brown, low contrast, matte, with sparse small dark bark flecks. Perfectly flat, completely even soft light, no vignette, no shadows, no pins, no holes, no frame, no objects, no text. The cork fills the whole picture edge to edge.
- **木枠**（`d2_a.png`。無傷の机の天板から、幅の分だけ切り出す）: Straight-down photograph of a clean Japanese school desk top, showing a section about 60 centimetres across. Pale honey-coloured birch wood with fine, straight, horizontal grain and a satin clear varnish. The wood is unmarked: no scratches, no pencil marks, no stains, no knots. Completely even soft light, no reflections, no vignette, no edges of the desk, no objects, no text. The wood fills the whole picture edge to edge.
- **机**（`d2_b.png`。使いこんだ天板）: Straight-down photograph of a used Japanese school desk top, about 60 centimetres across. Pale honey-coloured birch wood with fine, straight, horizontal grain and a worn satin varnish. Lightly used: a few fine cutter scratches, small compass-point holes, faint grey pencil smudges, spread irregularly with large empty areas between. Completely even soft light, no reflections, no vignette, no edges of the desk, no objects, no letters, no text. The wood fills the whole picture edge to edge.

- **粉受けの写真・富士**（`snap_fuji2.png`。1024 x 1536）: A slightly faded 1990s colour photo print, portrait format, of snow-capped Mount Fuji rising behind a tea field on a bright clear day. The mountain is large and central under a plain blue sky, the bright green tea rows fill the lower third. Simple shapes, strong contrast between sky, snow and green, natural light, no people, no text, no date stamp, no border.
- **粉受けの写真・桜**（`s_sakura.png`。`gpt-image-2.6-flare`、1024 x 1024、medium）: Casual smartphone snapshot of cherry blossoms over a narrow canal in a Japanese town, overcast light, ordinary amateur photo, no text, no people.

作り直すとき: `uv run --with numpy --with pillow --with scipy scripts/make-tex.py <5 枚を置いたフォルダ> public/tex`

## 音と声

| もの | 作り方 | 条件 |
| --- | --- | --- |
| チョーク・黒板消し・紙・マグネットなどの音 | 録音なし。`lib/board/engine/synth.ts` で計算 | |
| 聞き手の声 `public/voice/*.m4a` | 音声合成 Drama 3（日本語）に `scripts/make-voice.py` の台詞を読ませ、教室のスピーカーの音に加工 | Fish Audio Community License 1.0。**「Built with Fish Audio」の表記が要る** |
| チャイム `chime.m4a` `chime-end.m4a` | `scripts/make-voice.py` で合成 | |

台詞を変えるときは `scripts/make-voice.py` の `LINES` を直す。口上・SEED・台詞が同じなら、同じ声が返る。

## 文章

自己紹介文は、`POST /api/profile-text` が Anthropic の Claude に書かせている（`app/api/profile-text/route.ts`）。
