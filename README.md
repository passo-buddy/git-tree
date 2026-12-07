# git-tree

A Claude Code mod that shows a repository's branch tree, Sourcetree-style, in a pane beside the chat.

Claude Code のチャットの横に、リポジトリのブランチツリーを Sourcetree 風に表示する mod です。

## Features / できること

- Commit graph of all branches (or only the current branch and its upstream), refreshed every 5 seconds and after each Bash command.
- Fetches remotes (`git fetch --all --prune`) on open and every 3 minutes, so remote branches stay current. Fetch never prompts for credentials; a remote that needs one shows the error instead. Auto-fetch can be turned off.
- Branches that exist only on a remote are marked with a purple `☁ origin/xxx` label.
- Shows how far the current branch is ahead of / behind its upstream, and when the last fetch ran.
- Shows 300 commits by default; "さらに 200 件" loads more.
- Switch repositories with `/git-tree <path>` or the path box in the pane.

- 全ブランチ（または今のブランチとその上流だけ）のコミットグラフ。5秒ごとと Bash 実行のたびに更新。
- 開いたときと3分ごとに `git fetch --all --prune` を実行し、リモートの状態を最新に保ちます。認証を求めるリモートは入力を待たず失敗として表示します。自動取得は切り替え可能。
- リモートにしかない枝は紫の `☁ origin/xxx` ラベルで表示。
- 上流との差（↑ahead ↓behind）と最終取得時刻を表示。
- 既定 300 件。「さらに 200 件」で遡れます。
- `/git-tree <パス>` かパネルの入力欄でリポを切り替え。

The UI text is in Japanese. / 画面の文言は日本語です。

## Install / インストール

At the prompt of a Claude Code terminal session:

```
/plugin install git-tree --marketplace passo-buddy/git-tree
```

Answer `y` to add the marketplace, then choose a scope.

From a shell:

```bash
claude plugin install git-tree --marketplace passo-buddy/git-tree
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `passo-buddy/git-tree`, then Add plugin.

## Usage / 使い方

The pane opens at session start. Reopen it with `/git-tree`, or switch repository with `/git-tree ~/path/to/repo`.

パネルはセッション開始時に開きます。閉じたら `/git-tree`、リポの切り替えは `/git-tree ~/path/to/repo`。

## License

MIT
