# Chzzk Live Chat Collector (치지직 실시간 채팅 수집기)

This program monitors the live broadcast status of a Naver Chzzk streamer and, once a broadcast starts, collects live chat and donation messages and saves them to a local text file. It is a lightweight CLI (command-line interface) tool.

It is built on Node.js, but it is **packaged as a standalone executable (.exe and equivalents) that runs immediately on any operating system (Windows, Linux, macOS) with no additional installation required**, so anyone can use it easily.

## Screenshot (Android Termux environment)

![Chzzk Chat Crawler running](https://azestkingscrown.com/uploads/1785671016469-1000126199.jpg)

## ✨ Key Features

- **Automatic streamer search**: Enter a streamer's nickname or channel ID to look up and confirm the exact target.
- **Stream start/end detection**: While the streamer is offline, it periodically checks broadcast status (monitoring); when the broadcast starts, chat collection begins automatically.
- **Reliable real-time collection**: It fully implements Naver Chzzk's official WebSocket specification (Ping/Pong), so it runs reliably without disconnections or dropped messages even during long collection sessions.
- **User unique ID (UID) collection**: Collects a hash-based unique ID that identifies the same user even if their nickname changes. At startup you can choose whether to record it in the log file.
- **Readable logging**:
  - Handles `Anonymous supporter` labelling and states donation amounts explicitly
  - Writes emotes out readably: Chzzk's built-in emotes become a matching emoji (👏 😭 ❤️) or an English label (`:thanks:`, `:goodplay:`), channel/subscriber emotes appear by name (`:moneeClap:`), and LCK/MLB emotes as team or play names (`:T1:`, `:homeRun:`). Emotes that can't be identified fall back to `[Emoticon]`. Labels are highlighted in the terminal.
  - The timestamp in front of each message is calculated accurately as **elapsed broadcast time** (e.g. `02h 15m 30s`)
- **Single executable**: Windows users can just double-click it like a GUI program; a terminal (CMD) window opens and it runs automatically.

> [!WARNING]
> **Notice about Windows Firewall / SmartScreen warnings**
> This program was made as a solo/open-source project and does not include an expensive "digital signing certificate."
> As a result, Windows may show a **"Windows protected your PC"** or **"unsafe app"** warning when you run it.
> This is just Windows' default security policy, not a virus, so you do not need to worry.
>
> **How to resolve**: When the warning appears, click **[More info]** and then press the **[Run anyway]** button, and the program will start normally. The source code is published transparently in this repository.

## 🚀 How to Use

### 1. Run the program

Download and run the version matching your operating system and CPU architecture (x64 / ARM64).

| OS | Architecture | Filename | How to run |
|---------|---------|--------|---------|
| Windows | x64 (typical PC) | `chzzk-chat-collector-win-x64.exe` | Double-click |
| Windows | ARM64 | `chzzk-chat-collector-win-arm64.exe` | Double-click |
| Linux | x64 | `chzzk-chat-collector-linux-x64` | `./chzzk-chat-collector-linux-x64` |
| Linux | ARM64 | `chzzk-chat-collector-linux-arm64` | `./chzzk-chat-collector-linux-arm64` |
| macOS | Intel | `chzzk-chat-collector-macos-x64` | `./chzzk-chat-collector-macos-x64` |
| macOS | Apple Silicon | `chzzk-chat-collector-macos-arm64` | `./chzzk-chat-collector-macos-arm64` |

> [!NOTE]
> **Linux / macOS permissions**: If you get a permission error on first run, grant execute permission with the command below.
> ```bash
> chmod +x ./chzzk-chat-collector-linux-x64
> ```

### 2. Special setup for Android (Termux)

For ordinary ARM Linux, you can use the `linux-arm64` file provided above as-is.
However, the **Android smartphone (Termux)** environment has a different internal structure (libraries) than Linux, so the distributed executable cannot be used. In that case, run the source code directly as shown below.

```bash
# 1. Install Node.js and Git (Termux)
pkg update && pkg upgrade
pkg install nodejs git

# 2. Download the source code and install dependencies
git clone https://github.com/azestkingscrown/Chzzk-Chat-Crawler.git
cd Chzzk-Chat-Crawler
npm install

# 3. Run the program
node index.js
```

### 3. Select a streamer

When the program starts, enter the streamer's nickname (e.g. `강소연`).
Confirm whether the search result is correct (Y/n) to move on to the next step.

### 4. UID recording setting (optional)

After confirming the streamer, it asks whether to record the user unique ID (UID).

```
┌─ UID Recording Setting ─────────────────────┐
  Choose whether to record each user's unique
  ID (UID) in the log file. The UID is a hash
  that identifies the same user even after a
  nickname change.
└─────────────────────────────────────────────┘
Record UIDs in the log? (y/N):
```

- **`N` (default)**: Records only the nickname.
  ```
  [00h 01m 23s] Nickname: message text
  ```
- **`y`**: Records the UID in front of the nickname.
  ```
  [00h 01m 23s] [a1b2c3d4...] Nickname: message text
  ```

### 5. Chat translation (optional)

Next, it asks whether to translate chat into English with an LLM running on your own machine. Any OpenAI-compatible server works (llama.cpp's `llama-server`, LM Studio, Ollama, ...).

```
Translate chat? (y/N): y
OpenAI-compatible endpoint [http://127.0.0.1:9931/v1]:
```

- Press Enter for the default (llama.cpp's port 9931; if nothing answers there, the old default 8080 is tried). `127.0.0.1:9931` and `http://host:port/v1` forms are both accepted.
- The server is checked right away and its model is shown for confirmation. The endpoint and model are remembered in `translate-settings.json` for next time.
- The terminal shows the English line with the original Korean dimmed underneath. The original log is not changed; translations go to `StreamerName_YYYYMMDD_HHMMSS_en.txt` next to it. Lines the model could not translate are marked `[untranslated]`.

Command-line shortcuts:

| Flag | Effect |
|------|--------|
| `--translate` | Answer "yes" to the translation question |
| `--no-translate` | Skip translation without asking |
| `--endpoint <url>` | Use this server without asking (implies `--translate`) |
| `--model <id>` | Use this model instead of picking one |
| `--api-key <key>` | API key, if the server needs one (or set `TRANSLATE_API_KEY`) |

**Glossaries**: slang, game terms and in-jokes are what small models get wrong most, so a `glossary` folder is created in the [data folder](#7-where-files-are-saved):

- `glossary/base.json`: general Korean internet and Chzzk slang
- `glossary/games/*.json`: loaded automatically when the stream category matches `categories` (e.g. `Teamfight_Tactics`; a trailing `*` matches a prefix, such as `World_of_Warcraft*`)
- `glossary/streamers/<StreamerName>.json`: nicknames, in-jokes and notes for one streamer (created empty on first use)
- `glossary/streamers/<StreamerName>.unknown.txt`: terms the model was unsure about, with the message they appeared in. Review it now and then and add good entries to a glossary.

Only the entries whose Korean term appears in the current messages are sent to the model, so glossaries can grow large. Files are re-read at every broadcast start and category change.

### 6. Check the logs

A `logs` folder is created automatically in the [data folder](#7-where-files-are-saved),
and the chat history is saved in real time in the format `StreamerName_YYYYMMDD_HHMMSS.txt`.
To stop collection, press `Ctrl + C` in the terminal.

### 7. Where files are saved

Logs, glossaries and `translate-settings.json` are kept together in one data folder. It does not depend on which folder you start the program from, and its location is shown at startup.

- **Default**: `chzzk-chat-collector` in your home folder (`C:\Users\<you>\chzzk-chat-collector` on Windows, `~/chzzk-chat-collector` elsewhere)
- **Portable mode**: create an empty file named `portable.txt` next to the executable (or next to `index.js` when running from source), and everything is saved in that folder instead.

Existing files are not moved when you switch. Earlier versions saved to the folder the program was started from; to keep using those files, move `logs`, `glossary` and `translate-settings.json` to the data folder, or use portable mode if they are already next to the executable.

## 💻 System Requirements

This program strips out unnecessary GUI and runs on an optimized CLI (command-line) basis, so it is extremely lightweight. It can run smoothly 24 hours a day even on a low-spec mini PC or a virtual machine (Tiny10, etc.).

- **OS**: Windows 10/11 (64-bit), Linux, macOS, Android (Termux)
- **CPU**: 1 core, 1.0 GHz or higher (even for a large broadcast with very heavy chat volume, CPU usage stays below 1%.)
- **RAM**: 512 MB or more free (buffering is optimized, so it normally uses only around 50-100 MB of memory.)
- **Storage (disk)**:
  - The program file itself is around 50 MB.
  - **1 GB or more** of free space is recommended for log storage (tens of thousands of lines of text only amount to a few MB, but this allows for long-term daily collection)
- **Network**: A **stable wired (LAN) internet connection** is strongly recommended in order to receive the explosive chat volume of large streamers without dropping messages.

## 🛠 Build Instructions (for advanced users)

If you want to modify the source code yourself and rebuild the executables, use the commands below.

```bash
# Install dependencies
npm install

# Build for all platforms (output goes to the dist folder)
# macOS binaries are automatically ad-hoc signed.
npm run build

# Build for a specific platform only
npm run build:win-x64
npm run build:win-arm64
npm run build:mac-x64
npm run build:mac-arm64
npm run build:linux-x64
npm run build:linux-arm64
```

Build output is created in the `dist/` folder.

| Command | Output file |
|--------|---------|
| `build:win-x64` | `dist/chzzk-chat-collector-win-x64.exe` |
| `build:win-arm64` | `dist/chzzk-chat-collector-win-arm64.exe` |
| `build:mac-x64` | `dist/chzzk-chat-collector-macos-x64` |
| `build:mac-arm64` | `dist/chzzk-chat-collector-macos-arm64` |
| `build:linux-x64` | `dist/chzzk-chat-collector-linux-x64` |
| `build:linux-arm64` | `dist/chzzk-chat-collector-linux-arm64` |

> [!NOTE]
> **Automated macOS signing**: When you run `npm run build`, it automatically downloads the `rcodesign` tool - even without a Mac - and applies an ad-hoc signature to the macOS binaries. A signature is required in order to run on Apple Silicon.

## Frequently Asked Questions (FAQ)

**Q: Chat collection isn't working!**

- **A1**: If the streamer has enabled an overseas viewing block, using a Korean IP will solve it. If you are on a non-Korean IP, collection is impossible unless the streamer lifts the restriction.
- **A2**: If the streamer's chosen category includes `[Watch Together] (같이보기)`, collection is not possible for copyright reasons.
- **A3**: Broadcasts restricted to adults (minors barred) cannot be collected.

**Q: I searched by nickname but a different person came up.**

- **A**: The search returns the channel with the highest prominence first. If the result is wrong, enter the streamer's 32-character unique channel ID directly.

**Q: What is a UID?**

- **A**: The UID (User ID Hash) is a unique hash value that Chzzk assigns to each user. A nickname can be changed by the user, but the UID does not change, which makes it useful for tracking the same user or for data analysis.

## 📝 License

This project may be freely modified and distributed.

## 🤖 AI Assistance Notice

Portions of this project may have been created, modified, translated, or reviewed with the assistance of AI tools. Such contributions may appear anywhere in the project, including source code, documentation, and other materials, and are not individually marked.
