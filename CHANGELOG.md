# Changelog (변경 이력)

This document records all significant changes to the **Chzzk Live Chat Collector**.

## [Unreleased]

### ✨ Added
- **Chat translation**: Optionally translates chat into English with a local OpenAI-compatible LLM server (e.g. llama.cpp). Messages are batched with recent chat as context, simple slang (`ㅋㅋ`, `ㅠㅠ`, emoticons) is handled without the LLM, and translations are written to a separate `_en.txt` log. Layered glossaries (base, per-game by stream category, per-streamer) with a starter base and Teamfight Tactics list. New `--translate`, `--no-translate`, `--endpoint`, `--model` and `--api-key` flags.
- **Readable emotes**: Emotes are no longer all `[Emoticon]`. The 279 built-in Chzzk emotes map to a Unicode emoji or an English label, channel/subscriber emotes show their own name (`:moneeClap:`), and the LCK and MLB packs show team and play names. Unknown emotes still fall back to `[Emoticon]`. This applies to the terminal and both log files; during translation emotes are kept out of the model's hands and put back in place afterwards.

### 🛠 Changed & Fixed
- **Fixed data location**: Logs, glossaries and settings are now saved in `~/chzzk-chat-collector` instead of whichever folder the program was started from. Put an empty `portable.txt` next to the executable to keep everything in the executable's folder. Existing files are not moved automatically.
- **English localization**: All console prompts, status messages, and log file contents are now in English. Log timestamps now use the `00h 00m 00s` format, emoticons are recorded as `[Emoticon]`, and donations as `[💰Donation N KRW]`. Documentation, code comments, and the release workflow were translated as well.
- Note: log files produced by this version are not textually identical to those from earlier versions; update any scripts that parse the old Korean log format.

## [v1.2.3] - 2026-09-01

### 🛠 Changed & Fixed
- **Fixed the 0-won donation bug**: Fixed an issue where events with no donation amount (cmd 93102) — such as subscriptions and other system notifications — were mislabelled as "0 won donations." Improved so that only events with an actual amount are treated as donations, and the rest are classified as system chat.

## [v1.2.2] - 2026-08-15

### 🛠 Changed & Fixed
- **Filtering of temporary-ban and restriction-lifted system notices**: Resolved a problem where the system notification messages received when a streamer/manager temporarily bans or unbans a viewer (`채팅 참여가 제한되었습니다` = "Chat participation has been restricted", `임시 제한이 해제되었습니다` = "The temporary restriction has been lifted", etc.) were mistaken for donation messages and collected. Added filtering logic to exclude them from collection.

## [v1.0.0] - 2026-05-26

### ✨ Added
- **Introduced live chat collection**: Connects to the official WebSocket based on the streamer's channel ID and collects chat and donation data in real time.
- **Streamer search**: Implemented logic that calls the Naver Chzzk search API internally to automatically extract the channel ID from nothing more than a nickname.
- **Stream start/end detection**: Polls periodically (every 30 seconds) while the broadcast is offline, and immediately establishes the WebSocket connection as soon as the broadcast goes live.
- **Log saving**: In addition to console output, automatically and permanently saves to the `logs` directory as text files.
- **Multi-platform executables (pkg)**: Built an automated build system using `esbuild` and `@yao-pkg/pkg` so the program runs with a double-click even in environments without Node.js installed (Windows, macOS, Linux).

### 🛠 Changed & Fixed
- **Fixed dropped-chat bug**: Improved so that it responds accurately and periodically with Pong (`cmd: 10000`) to the Chzzk WebSocket server's Ping (`cmd: 0`) signal, completely resolving the intermittent forced disconnections and dropped chat messages.
- **Changed timestamp logic**: Upgraded so that the time recorded on each chat message is not the current local time but the **actual elapsed broadcast time** of that stream, in `HH시간 MM분 SS초` (HH hours MM minutes SS seconds) format.
- **Emoticon and special character normalization**:
  - Cleanly converts cryptic emoticon text codes such as `{:d_126:}` into `[이모티콘]` ("[Emoticon]").
  - Resolved an issue where stickers sent on their own with no text (`msgTypeCode === 10`, etc.) were dropped as empty messages, so they are now correctly recorded as `[이모티콘]` ("[Emoticon]").
- **Changed anonymous supporter label**: When a supporter has no nickname, changed the label from the previous '알 수 없음' ("Unknown") to the more user-friendly '익명의 후원자' ("Anonymous supporter").
- **Optimized executable path handling**: Changed to `process.cwd()`-based relative path logic to prevent `import.meta.url` errors that occur when running inside the virtual file system (`/snapshot`).
