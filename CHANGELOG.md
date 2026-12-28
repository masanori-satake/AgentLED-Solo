# Changelog

All notable changes to AgentLED-Solo are documented here.
変更内容はここに記録します。

## [1.0.3] - 2026-12-28

### English

- Added unit tests for `src/hooks.ts` (hook config ownership, install action, removability, and marker stamping)

### 日本語

- `src/hooks.ts` の単体テストを追加（フック設定の所有判定、インストール時の動作、削除可否、マーカー付与）

## [1.0.2] - 2026-12-19

- Fixed invalid JSON escapes in the Copilot hook sample (`hooks/copilot/agent-led.hooks.sample.json`) so it can be copied as-is; also added the Marketplace Trusted Publishing (OIDC) trial workflow

- Copilot フックのサンプル（`hooks/copilot/agent-led.hooks.sample.json`）の不正な JSON エスケープを修正し、そのままコピーして使えるようにしました。あわせて Marketplace Trusted Publishing（OIDC）試行ワークフローを追加

## [1.0.1] - 2026-12-19

- Documentation only: store badges (Marketplace / Open VSX / GitHub Release) added to the README after the initial publication

- ドキュメントのみの更新：初回公開後に README へストアバッヂ（Marketplace / Open VSX / GitHub Release）を追加

## [1.0.0] - 2026-12-19

- Initial release. A small lamp in the VS Code status bar shows each AI agent session (GitHub Copilot / Kiro): a pulsing blue lamp while working, a blinking orange lamp while waiting for your approval (inferred for Copilot, reported directly by Kiro), a green lamp when completed, a warning triangle on error, and a white lamp when idle. Hooks record only state, time, session ID, tool name, and workspace folder name; nothing is sent anywhere, and nothing is ever approved on your behalf. Each editor shows only its own agent by default (`agentled.showAgents`), so lamps do not move for work in the other editor. The completed lamp can stay until clicked (`agentled.completedUntilClick`), and a wait longer than three minutes blinks faster (`agentled.escalateLongWaiting`)

- 初回リリース。VS Code のステータスバーの小さなランプで、AIエージェント（GitHub Copilot / Kiro）の各セッションの状態を表示します。作業中は青色のランプが脈動し、承認待ちではオレンジ色のランプが点滅します（Copilot では推定、Kiro では直接通知）。完了は緑色のランプ、エラーは警告の三角、待機は白色のランプです。フックが記録するのは状態・時刻・セッションID・ツール名・ワークスペースのフォルダ名のみで、どこにも送信せず、承認を代わりに押すこともありません。既定では各エディタが自分のエージェントだけを表示するため（`agentled.showAgents`）、他のエディタでの作業でランプが動くことはありません。完了のランプはクリックするまで残すことができ（`agentled.completedUntilClick`）、承認待ちが3分を超えると点滅が速くなります（`agentled.escalateLongWaiting`）
