# AgentLED-Solo

[![Version](https://img.shields.io/badge/version-v1.0.1-blue.svg)](package.json)
[![Visual Studio Marketplace](https://vsmarketplacebadges.dev/version/masanori-satake.agentled-solo.svg?label=Marketplace&color=blue)](https://marketplace.visualstudio.com/items?itemName=masanori-satake.agentled-solo)
[![Open VSX](https://img.shields.io/open-vsx/v/masanori-satake/agentled-solo?label=Open%20VSX)](https://open-vsx.org/extension/masanori-satake/agentled-solo)
[![GitHub release (latest by date)](https://img.shields.io/github/v/release/masanori-satake/AgentLED-Solo)](https://github.com/masanori-satake/AgentLED-Solo/releases)
![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)
[![Privacy: 100% Local](https://img.shields.io/badge/Privacy-100%25%20Local-brightgreen.svg)](#en-privacy)

<p align="center">
  <strong>Language / 言語:</strong> <a href="#english">English</a> | <a href="#japanese">日本語</a>
</p>

---

<a id="english"></a>
## English

**AgentLED-Solo is a small lamp in the VS Code status bar that tells you the state of your agents.** It shows, at a glance, whether each of your AI agent sessions (GitHub Copilot / Kiro) is working, waiting for your approval, or done — so you can look away and wait in peace, instead of staring at the chat.

It is **not a physical LED device**, and it is **not an AI agent itself**. It never approves anything on your behalf, and it makes no sound. It only shows state.

![AgentLED lamps in the VS Code status bar: waiting, working, completed, idle](images/screenshot-vscode.png)

![AgentLED lamps in the Kiro status bar: waiting, working, completed](images/screenshot-kiro.png)

<a id="en-how-it-works"></a>
### How it works

1. The official hooks of Copilot and Kiro run a small script on each event. The script records the session state in `~/.agent-led/<agent>-<session>.json`.
2. This extension reads that folder and shows each state as a lamp on the right side of the status bar. Text appears only in the tooltip and the session list.

<a id="en-lamp-states"></a>
### Lamp states

| Lamp | Meaning |
|---|---|
| Pulsing lamp (blue) | Working |
| Blinking orange lamp | Waiting for your approval. For Copilot this is *inferred* — see Limitations. After 3 minutes the blink becomes faster (`agentled.escalateLongWaiting`) |
| Green lamp | Completed (stays for a while, then disappears; with `agentled.completedUntilClick` it stays until you click it) |
| Warning triangle | Error (display only; hooks do not currently report errors). Triangle, so it differs from completed by shape, not only colour |
| White lamp | Idle (disappears shortly after). One white lamp is always shown, even with no sessions, so you can tell the extension is there |

When several sessions run at once, lamps are ordered by attention priority (waiting > error > working > completed > idle), up to `agentled.maxLamps`; the rest are shown as `+N`. The tooltip lists every session with its state, tool name, and elapsed time. Clicking the lamp opens the session list; choosing one opens the chat view (there is no official way to jump to a specific session yet).

<a id="en-setup"></a>
### Setup

1. Install the extension.
2. Run **AgentLED: Install Hooks (Copilot / Kiro)** from the Command Palette. This copies the writer scripts to `~/.agent-led/hooks/` and writes `~/.copilot/hooks/agent-led.json` and `~/.kiro/hooks/agent-led.json`. If those files already exist and were written by AgentLED, they are updated; files that AgentLED did not write are never touched.
3. Open a **new** Copilot / Kiro session and send a request. Hooks take effect from new sessions.

To stop using it, run **AgentLED: Remove Hooks (Copilot / Kiro)**. It deletes the hook configuration files and scripts that AgentLED installed, and leaves files it did not write alone. State files under `~/.agent-led/` can be cleared with **AgentLED: Clear State Files**.

<a id="en-limitations"></a>
### Limitations

- **Question-waiting cannot be detected.** Neither Copilot nor Kiro provides an event meaning "the agent asked you a question and is waiting for your answer", so the lamp keeps showing such a session as working until it times out and falls back to idle.
- **Copilot waiting is inferred.** Copilot has no approval-wait event, so if a tool call (`preToolUse`) is not followed by `postToolUse` for `agentled.copilotWaitingInferenceSeconds` (default 20 s), the lamp turns orange and the tooltip marks it as inferred. A tool that simply takes a long time can therefore look like an approval wait. Kiro reports approval-wait directly (`PermissionRequest`), so no inference is used there.
- A completion event occasionally never arrives. In that case, a session with no events for `agentled.idleAfterMinutes` (default 15 min) falls back to idle and then disappears.

<a id="en-privacy"></a>
### Privacy

100% local. Nothing is sent anywhere. The script records **only** the state, the time, the session ID, the tool name, and the workspace folder name. Prompt bodies and tool arguments are never recorded. Hook scripts always answer `{}` and never approve or block anything.

<a id="en-settings"></a>
### Settings

| Setting | Default | Meaning |
|---|---|---|
| `agentled.maxLamps` | 4 | Maximum lamps in the status bar; extra sessions show as `+N` |
| `agentled.completedLingerSeconds` | 30 | Seconds the completed lamp stays visible |
| `agentled.idleAfterMinutes` | 15 | Minutes without events before falling back to idle |
| `agentled.copilotWaitingInferenceSeconds` | 20 | Copilot waiting inference threshold (0 disables) |
| `agentled.idleLingerSeconds` | 60 | Seconds the idle lamp stays visible |
| `agentled.showAgents` | `auto` | Which agents this editor shows: `auto` = only this editor's agent (Copilot in VS Code, Kiro in Kiro), `all` = cross-editor view, or `copilot` / `kiro` |
| `agentled.completedUntilClick` | `false` | Keep the completed lamp until clicked |
| `agentled.escalateLongWaiting` | `true` | Faster blink after 3 minutes of waiting |

<a id="en-license"></a>
### License

MIT

---

<a id="japanese"></a>
## 日本語

**AgentLED-Solo は、VS Code のステータスバーにある、エージェントの状態を知らせる小さなランプです。** AIエージェント（GitHub Copilot / Kiro）の各セッションが作業中か、あなたの承認待ちか、完了したかを一目で分かるように表示します。チャットを眺め続けなくても、安心して離席して待てるようにするための道具です。

**物理的なLEDデバイスではありません。エージェント自体でもありません。** 承認を自動で押すことは決してなく、音も出しません。状態を表示するだけです。

<a id="ja-how-it-works"></a>
### 仕組み

1. Copilot と Kiro の公式フックが、イベントごとに小さなスクリプトを実行します。スクリプトはセッションの状態を `~/.agent-led/<agent>-<session>.json` へ記録します。
2. この拡張がそのフォルダを読み、各セッションの状態をステータスバー右側のランプで表示します。文字はツールチップとセッション一覧にだけ表示されます。

<a id="ja-lamp-states"></a>
### ランプの意味

| ランプ | 意味 |
|---|---|
| 青色のランプが脈動する | 作業中 |
| オレンジ色のランプが点滅する | 承認待ち。Copilot では推定です（「制限」を参照）。3分を超えると点滅が速くなります（`agentled.escalateLongWaiting`） |
| 緑色のランプ | 完了（少し残して消えます。`agentled.completedUntilClick` を有効にすると、クリックするまで残ります） |
| 警告の三角 | エラー（表示のみで、現在のフックからはエラーが通知されません）。完了とは色だけでなく形でも区別します |
| 白色のランプ | 待機（まもなく消えます）。セッションが無いときもこのランプが1つ常に表示されるので、拡張が動作していることが分かります |

セッションが複数あるときは、注意が必要な順（承認待ち＞エラー＞作業中＞完了＞待機）に最大 `agentled.maxLamps` 個までランプが並び、超えた分は `+N` と表示されます。ツールチップには、すべてのセッションについて状態・ツール名・経過時間が表示されます。ランプをクリックするとセッション一覧が表示され、セッションを選ぶとチャットビューが開きます（特定のセッションへ直接移動する公式の方法はまだありません）。

<a id="ja-setup"></a>
### セットアップ

1. 拡張をインストールします。
2. コマンドパレットで「**AgentLED: フックを設置（Copilot / Kiro）**」を実行します。スクリプトが `~/.agent-led/hooks/` へコピーされ、`~/.copilot/hooks/agent-led.json` と `~/.kiro/hooks/agent-led.json` が作成されます。既にあるファイルが AgentLED の作成したものなら更新し、そうでないファイルには触りません。
3. Copilot / Kiro で**新しいセッション**を開いて依頼を送ります。フックは新しいセッションから有効です。

使用をやめるときは「**AgentLED: フックを取り外す（Copilot / Kiro）**」を実行してください。AgentLED が設置したフック設定ファイルとスクリプトを削除し、AgentLED が作成していないファイルは残します。`~/.agent-led/` の状態ファイルは「**AgentLED: 状態ファイルを削除**」で消せます。

<a id="ja-limitations"></a>
### 制限

- **質問への回答待ちは検知できません。** Copilot にも Kiro にも「エージェントが質問して、あなたの回答を待っている」ことを知らせるイベントが無いため、そのセッションは時間切れで待機に戻るまで作業中と表示されます。
- **Copilot の承認待ちは推定です。** Copilot には承認待ちを知らせるイベントが無いため、ツール呼び出しの開始（`preToolUse`）から `agentled.copilotWaitingInferenceSeconds`（既定20秒）以内に終了（`postToolUse`）が来なければ、ランプをオレンジ色にして、ツールチップに「推定」と表示します。実行に時間のかかるツールは、承認待ちのように見えることがあります。Kiro は承認待ちを直接知らせる（`PermissionRequest`）ため、推定はしません。
- 完了を知らせるイベントが来ないことがあります。その場合、`agentled.idleAfterMinutes`（既定15分）の間イベントが無いセッションは待機へ戻り、やがて消えます。

<a id="ja-privacy"></a>
### プライバシー

100%ローカルで、どこにも送信しません。スクリプトが記録するのは、状態・時刻・セッションID・ツール名・ワークスペースのフォルダ名**のみ**です。プロンプトの本文やツールの引数は記録しません。スクリプトは常に `{}` を返し、承認したり、処理を止めたりすることはありません。

<a id="ja-settings"></a>
### 設定

| 設定 | 既定 | 意味 |
|---|---|---|
| `agentled.maxLamps` | 4 | ステータスバーに並べるランプの上限。超えた分は `+N` |
| `agentled.completedLingerSeconds` | 30 | 完了のランプを残す秒数 |
| `agentled.idleAfterMinutes` | 15 | イベントが無いときに待機へ戻す分数 |
| `agentled.copilotWaitingInferenceSeconds` | 20 | Copilot で承認待ちと推定するまでの秒数（0で無効） |
| `agentled.idleLingerSeconds` | 60 | 待機のランプを残す秒数 |
| `agentled.showAgents` | `auto` | このエディタに表示するエージェント。`auto` はこのエディタのエージェントだけ（VS Code では Copilot、Kiro では Kiro）、`all` はエディタをまたいで全部、`copilot` / `kiro` は片方だけ |
| `agentled.completedUntilClick` | `false` | 完了のランプをクリックするまで残す |
| `agentled.escalateLongWaiting` | `true` | 承認待ちが3分を超えたら点滅を速くする |

<a id="ja-license"></a>
### ライセンス

MIT
