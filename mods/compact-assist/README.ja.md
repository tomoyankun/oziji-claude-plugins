# compact-assist

[English](./README.md) | 日本語

コンテキスト使用率が60%に達したら(変更できる)、compact の合図を、モード行の下に表示します。コンテキストが増えると、AI の精度が下がることがあります。この mod は、要約(`/compact`)をするタイミングを知らせます。

## インストール

```
/plugin install compact-assist --marketplace tomoyankun/oziji-claude-plugins
```

スコープの選択、チームでの共有、更新の手順は、[ルートの README](../../README.ja.md) を参照してください。

## 動作

- 使用率が60%以上(初期値。`/compact-assist N` で変更): 赤の「context N%:」と、ボタン「Save a memo and run /compact」を表示します。
- ボタン: モデルに `~/.claude/compact-memo.md` を書かせます。メモを書いたターンの直後に、mod が `/compact` を自動で実行します。mod は、要約の直後にメモの本文を追加します。モデルは、次のターンでメモを読みます。

## コマンド

| コマンド | 動作 |
| --- | --- |
| `/compact-memo` | モデルにメモを書かせる。compact は実行しない。メモを書いた後に `/compact` を実行すると、mod は要約の直後にメモの本文を追加する。自動の compact と、ほかのプラグインが始めた compact では追加しない |
| `/compact-assist` | 現在のしきい値を表示する |
| `/compact-assist 50` | しきい値を50%に設定する(1〜100の整数)。`~/.claude/compact-assist.json` に保存する。現在のセッションにはすぐ反映する。開いている他のセッションには、次のセッション開始(新規、`/clear`、再開)で反映する |

メモには、決定事項、未完了のタスク、次の作業、失敗した方法を書きます。既存のファイルは上書きされます。
