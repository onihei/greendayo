#!/usr/bin/env python3
"""プロフィールの聞き手 (校内放送の声) を作る。Built with Fish Audio

音声合成のサーバー (Drama-3-Japanese。speech.cpp の /v1/audio/speech) に台詞を読ませ、
教室のスピーカーから聞こえる音にして public/voice/<名前>.m4a へ書き出す。

使い方: DRAMA3_URL=http://<サーバー>:<ポート> python3 scripts/make-voice.py raw <録音を置くフォルダ> [SEED ...]
        python3 scripts/make-voice.py build <録音を置くフォルダ>
要 ffmpeg と numpy / scipy / soundfile (uv run --with numpy --with scipy --with soundfile でよい)

声のそろえ方: サーバーは長い文を 300 バイトごとに区切り、前の区切りの声を引き継いで読む。
毎回おなじ口上を先に読ませて声を決め、続く台詞だけを切り出す。口上・SEED・台詞が同じなら同じ声が返る。
口上は 283〜300 バイトにしておく (短いと、台詞のはじめの文が口上と同じ区切りに入って切り離せない)。
"""
import io, json, os, re, subprocess, sys, tempfile, urllib.request
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import butter, fftconvolve, sosfilt

OUT = Path(__file__).resolve().parent.parent / "public/voice"
PERSONA = (
    "[高校の放送部員の女性。校内放送のマイクに向かって、落ち着いた明るい声で、やさしく、はっきり話す]"
    "みなさん、こんにちは。お昼の放送の時間です。今日も、いつもの放送室から、みなさんにお届けします。"
)
LINES = {
    "hello": "放送室から、プロフィールのアンケートです。質問は、ぜんぶで十問。答えたくないことは、ひみつ、で大丈夫ですよ。",
    "nickname": "まずは、お名前を教えてください。あだ名でも、いいですよ。",
    "hand": "すてきなお名前ですね。では、どの字で書きましょうか。",
    "age": "おいくつですか。だいたいで、かまいません。",
    "born": "ふるさとは、どちらですか。",
    "job": "ふだんは、どんなお仕事をしていますか。",
    "interesting": "さいきん、夢中になっていることは、ありますか。",
    "book": "好きな本を、教えてください。",
    "movie": "では、好きな映画は、何ですか。",
    "goal": "これから、やってみたいことは、ありますか。",
    "treasure": "いよいよ、最後の質問です。あなたの宝物は、何ですか。",
    "write": "ご協力、ありがとうございました。それでは、紹介文を書いてみますね。",
    "done": "できました。いかがでしょうか。",
    "secret": "ひみつ、ですね。わかりました。",
}
# 使う録音 (SEED)。書き起こしが台本と合い、間のびも早口もしていないもの
TAKE: dict[str, int] = {}
SEED = 5
LOUDNESS = -19.0


def speak(text: str, seed: int) -> tuple[np.ndarray, int]:
    body = json.dumps({"input": text, "voice": "none", "response_format": "wav", "seed": seed}).encode()
    url = os.environ["DRAMA3_URL"].rstrip("/") + "/v1/audio/speech"
    with urllib.request.urlopen(urllib.request.Request(url, body, {"Content-Type": "application/json"}), timeout=120) as r:
        x, sr = sf.read(io.BytesIO(r.read()))
    return (x.mean(1) if x.ndim > 1 else x), sr


def trim(x: np.ndarray, sr: int) -> np.ndarray:
    hop = sr // 200
    level = np.sqrt(np.convolve(x**2, np.ones(hop * 4) / (hop * 4), "same")[::hop]) + 1e-7
    db = 20 * np.log10(level)
    on = np.flatnonzero(db > db.max() - 40)
    y = x[max(0, on[0] * hop - int(0.02 * sr)) : on[-1] * hop + int(0.12 * sr)].copy()
    a, b = int(0.004 * sr), int(0.04 * sr)
    y[:a] *= np.linspace(0, 1, a)
    y[-b:] *= np.linspace(1, 0, b)
    return y


def loudness(x: np.ndarray, sr: int) -> float:
    with tempfile.NamedTemporaryFile(suffix=".wav") as f:
        sf.write(f.name, x, sr, subtype="FLOAT")
        log = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", f.name, "-af", "apad=pad_dur=1,ebur128", "-f", "null", "-"], capture_output=True, text=True, check=True).stderr
    return max(float(m) for m in re.findall(r"M:\s*(-?[\d.]+)", log))


def in_classroom(x: np.ndarray, sr: int) -> np.ndarray:
    """黒板の上の四角いスピーカーから、机の並んだ教室に鳴っている音。低い音と高い音が落ち、短く響く。"""
    x = sosfilt(butter(2, [260, 5600], "band", fs=sr, output="sos"), x)
    # 小さな箱と 16cm の紙の口。1.4kHz あたりが張り出す
    mid = sosfilt(butter(1, [1000, 2100], "band", fs=sr, output="sos"), x)
    x = np.tanh((x + 0.45 * mid) * 1.6) / 1.6
    n = int(0.7 * sr)
    t = np.arange(n) / sr
    rng = np.random.default_rng(3)
    tail = rng.standard_normal(n) * np.exp(-t * 10.5) * (t > 0.021) * 0.03
    for ms, g in ((7.3, 0.34), (12.9, -0.26), (19.7, 0.24), (27.1, -0.17), (38.3, 0.13), (52.0, -0.09)):
        tail[int(ms * sr / 1000)] += g
    tail = sosfilt(butter(1, [300, 3600], "band", fs=sr, output="sos"), tail)
    x = np.concatenate([x, np.zeros(int(0.42 * sr))])
    y = x + 0.42 * fftconvolve(x, tail)[: len(x)]
    e = int(0.2 * sr)
    y[-e:] *= np.linspace(1, 0, e) ** 2
    return y


def chime(notes: list[float], sr: int = 44100) -> np.ndarray:
    """放送のチャイム。金属の棒を打つ音を 4 つ。棒の倍音 (1 : 2.76 : 5.40) は、高いほど早く消える"""
    gap = 0.46
    x = np.zeros(int((gap * len(notes) + 1.5) * sr))
    for i, f in enumerate(notes):
        t = np.arange(int(2.1 * sr)) / sr
        y = np.sin(2 * np.pi * f * t) * np.exp(-t * 2.3)
        y += 0.42 * np.sin(2 * np.pi * f * 2.0 * t) * np.exp(-t * 3.4)
        y += 0.20 * np.sin(2 * np.pi * f * 2.76 * t) * np.exp(-t * 9)
        y += 0.07 * np.sin(2 * np.pi * f * 5.40 * t) * np.exp(-t * 26)
        # 電気じかけの棒は、わずかにうなる
        y *= 1 + 0.05 * np.sin(2 * np.pi * 5.2 * t)
        y[: int(0.003 * sr)] *= np.linspace(0, 1, int(0.003 * sr))
        a = int(i * gap * sr)
        n = min(len(y), len(x) - a)
        x[a : a + n] += y[:n]
    return x * 0.3


def raw(folder: Path, seeds: list[int]) -> None:
    for seed in seeds:
        head, sr = speak(PERSONA, seed)
        sf.write(folder / f"persona-{seed}.wav", head, sr)
        for name, line in LINES.items():
            path = folder / f"{name}-{seed}.wav"
            if path.exists():
                continue
            text = PERSONA + line
            assert len(text.encode()) > 300, f"口上と切り離せない: {line}"
            x, sr = speak(text, seed)
            if not np.array_equal(x[: len(head)], head):
                print("口上がそろわない", name, seed, len(head), len(x), flush=True)
                continue
            sf.write(path, trim(x[len(head) :], sr), sr)
            print(path.name, f"{(len(x) - len(head)) / sr:.2f}s", flush=True)


def write(name: str, x: np.ndarray, sr: int, loud: float) -> None:
    y = in_classroom(x, sr)
    y *= 10 ** ((loud - loudness(y, sr)) / 20)
    y = np.clip(y, -0.89, 0.89)
    with tempfile.NamedTemporaryFile(suffix=".wav") as f:
        sf.write(f.name, y, sr)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", f.name, "-ar", "32000", "-ac", "1", "-c:a", "aac", "-b:a", "56k", "-map_metadata", "-1", "-movflags", "+faststart", "-f", "mp4", str(OUT / f"{name}.m4a")], check=True)
    print(name, f"{len(y) / sr:.2f}s", (OUT / f"{name}.m4a").stat().st_size // 1024, "KB")


def build(folder: Path) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name in LINES:
        x, sr = sf.read(folder / f"{name}-{TAKE.get(name, SEED)}.wav")
        write(name, x, sr, LOUDNESS)
    # はじまりは ド・ミ・ソ・ド、終わりは逆から
    up = [523.25, 659.26, 783.99, 1046.5]
    write("chime", chime(up), 44100, LOUDNESS - 4)
    write("chime-end", chime(up[::-1]), 44100, LOUDNESS - 4)


if __name__ == "__main__":
    mode, folder = sys.argv[1], Path(sys.argv[2])
    folder.mkdir(parents=True, exist_ok=True)
    if mode == "raw":
        raw(folder, [int(s) for s in sys.argv[3:]] or [SEED])
    else:
        build(folder)
