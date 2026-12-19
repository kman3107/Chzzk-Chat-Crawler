import axios from 'axios';
import WebSocket from 'ws';
import { createInterface } from 'readline';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { highlightEmotes, renderEmotes } from './emotes.js';
import { DATA_DIR, IS_PORTABLE, LOG_DIR, PROGRAM_DIR, hasUnusedProgramData } from './paths.js';
import { Glossary, SHUTDOWN_GRACE, TranslationSession, parseArgs, setupTranslation } from './translator.js';

// ===== Configuration =====
const POLL_INTERVAL = 30_000;   // Broadcast status check interval (30s)
const PING_INTERVAL = 20_000;   // WebSocket ping interval (20s)
const RECONNECT_DELAY = 5_000;  // WebSocket reconnect delay (5s)
const FLUSH_INTERVAL = 3_000;   // Log file flush interval (3s)
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const API = {
    search:     (keyword) => `https://api.chzzk.naver.com/service/v1/search/channels?keyword=${encodeURIComponent(keyword)}&size=5`,
    channel:    (id)      => `https://api.chzzk.naver.com/service/v1/channels/${id}`,
    liveDetail: (id)      => `https://api.chzzk.naver.com/service/v2/channels/${id}/live-detail`,
    liveStatus: (id)      => `https://api.chzzk.naver.com/polling/v2/channels/${id}/live-status`,
    chatToken:  (chatId)  => `https://comm-api.game.naver.com/nng_main/v1/chats/access-token?channelId=${chatId}&chatType=STREAMING`,
};

// ===== ANSI colors =====
const C = {
    reset: '\x1b[0m',  bold: '\x1b[1m',   dim: '\x1b[2m',
    red: '\x1b[31m',   green: '\x1b[32m', yellow: '\x1b[33m',
    cyan: '\x1b[36m',  magenta: '\x1b[35m', gray: '\x1b[90m',
};

// ===== Utilities =====
function now() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function getUptime(openDateStr) {
    if (!openDateStr) return '00h 00m 00s';
    // Parse as KST (Korea Standard Time)
    const startMs = new Date(openDateStr.replace(' ', 'T') + '+09:00').getTime();
    const diff = Math.max(0, Date.now() - startMs);
    const h = Math.floor(diff / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(h)}h ${p(m)}m ${p(s)}s`;
}

function log(tag, color, msg) {
    console.log(`${C.gray}[${now()}]${C.reset} ${color}[${tag}]${C.reset} ${msg}`);
}

function datestamp(date = new Date()) {
    const p = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}_${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

function ask(rl, question) {
    return new Promise((resolve, reject) => {
        rl.question(question, resolve);
        rl.once('close', () => reject(new Error('Input was closed.')));
    });
}

function parseJson(str) {
    if (!str) return {};
    if (typeof str === 'object') return str;
    try {
        const parsed = JSON.parse(str);
        if (typeof parsed === 'string') {
            try { return JSON.parse(parsed); } catch { return {}; }
        }
        return parsed || {};
    } catch {
        return {};
    }
}

function parseAmount(extras, m) {
    const raw = extras?.payAmount ?? extras?.pay_amount ?? extras?.amount ?? extras?.cheeseAmount ?? extras?.totalPayAmount ?? extras?.donationAmount ?? extras?.params?.payAmount ?? m?.payAmount ?? m?.amount ?? 0;
    if (typeof raw === 'number') return raw;
    if (typeof raw === 'string') {
        const cleaned = raw.replace(/,/g, '').trim();
        const num = Number(cleaned);
        return isNaN(num) ? 0 : num;
    }
    return 0;
}

// Korean system-notice text sent by the Chzzk server. These strings must stay in
// Korean -- they are matched against incoming messages. English meanings:
//   1. "Chat participation has been restricted"
//   2. "The temporary restriction has been lifted"
//   3. "The chat restriction has been lifted"
//   4. "Your activity has been restricted"
//   5. "The activity restriction has been lifted"
const SYSTEM_IGNORED_PATTERNS = [
    '채팅 참여가 제한되었습니다',
    '임시 제한이 해제되었습니다',
    '채팅 제한이 해제되었습니다',
    '활동이 제한되었습니다',
    '활동 제한이 해제되었습니다',
];

function isSystemNotice(msg) {
    if (!msg || typeof msg !== 'string') return false;
    const trimmed = msg.trim();
    return SYSTEM_IGNORED_PATTERNS.some(pattern => trimmed.includes(pattern));
}

// ===== HTTP client =====
const http = axios.create({
    timeout: 8000,
    headers: { 'User-Agent': USER_AGENT },
});

// ===== API functions =====

/** Search by streamer name */
async function searchStreamer(keyword) {
    const { data } = await http.get(API.search(keyword));
    if (data.code === 200 && data.content?.data?.length > 0) {
        const ch = data.content.data[0].channel;
        return {
            channelId: ch.channelId,
            channelName: ch.channelName,
            followerCount: ch.followerCount,
            verifiedMark: ch.verifiedMark,
        };
    }
    return null;
}

/** Look up channel info directly by channel ID */
async function getChannelByID(channelId) {
    const { data } = await http.get(API.channel(channelId));
    if (data.code === 200 && data.content) {
        const ch = data.content;
        return {
            channelId: ch.channelId || channelId,
            channelName: ch.channelName,
            followerCount: ch.followerCount,
        };
    }
    return null;
}

/** Check broadcast status (OPEN / CLOSE) */
async function getLiveStatus(channelId) {
    const { data } = await http.get(API.liveStatus(channelId));
    if (data.code === 200 && data.content) {
        return {
            status: data.content.status,
            liveTitle: data.content.liveTitle,
            chatChannelId: data.content.chatChannelId,
            openDate: data.content.openDate,
            liveCategory: data.content.liveCategory,
            liveCategoryValue: data.content.liveCategoryValue,
        };
    }
    return null;
}

/** Issue a chat access token (anonymous, no login) */
async function getChatToken(chatChannelId) {
    const { data } = await http.get(API.chatToken(chatChannelId));
    if (data.code === 200 && data.content) {
        return {
            accessToken: data.content.accessToken,
            extraToken: data.content.extraToken,
        };
    }
    return null;
}

// ===== WebSocket chat =====

/** Compute the chat server number */
function serverNumber(chatChannelId) {
    let sum = 0;
    for (const ch of chatChannelId) sum += ch.charCodeAt(0);
    return (sum % 9) + 1;
}

/**
 * Connect to the chat WebSocket
 * @returns {{ disconnect: Function, isConnected: boolean }}
 */
function connectChat(chatChannelId, accessToken, callbacks) {
    const num = serverNumber(chatChannelId);
    const url = `wss://kr-ss${num}.chat.naver.com/chat`;
    const ws = new WebSocket(url);
    let pingTimer = null;
    let tid = 1;
    let closed = false;

    function clearPing() {
        if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
    }

    ws.on('open', () => {
        // Register entry into the chat room (cmd 100)
        ws.send(JSON.stringify({
            ver: '2', cmd: 100, svcid: 'game', cid: chatChannelId,
            bdy: { uid: null, devType: 2001, accTkn: accessToken, auth: 'READ' },
            tid: tid++,
        }));

        clearPing(); // Prevent duplicate timers
        pingTimer = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ ver: '2', cmd: 10000 }));
            }
        }, PING_INTERVAL);

        callbacks.onConnect?.();
    });

    ws.on('message', (raw) => {
        try {
            const data = JSON.parse(raw.toString());

            // Respond with pong (cmd 10000) to the server ping (cmd 0)
            if (data.cmd === 0) {
                ws.send(JSON.stringify({ ver: '2', cmd: 10000 }));
                return;
            }

            // Regular chat message (cmd 93101)
            if (data.cmd === 93101 && Array.isArray(data.bdy)) {
                for (const m of data.bdy) {
                    try {
                        const profile = parseJson(m.profile);
                        const extras = parseJson(m.extras);
                        const amount = parseAmount(extras, m);

                        let msg = m.msg || '';
                        if (!msg && m.msgTypeCode) msg = '[Emoticon]';
                        const { text: cleanMsg, emotes } = renderEmotes(msg);

                        // Ignore system restriction / ban notices, etc.
                        if (isSystemNotice(cleanMsg)) continue;

                        const uid = profile.userIdHash || m.uid || 'Unknown';
                        const nickname = profile.nickname || 'Unknown';

                        if (amount > 0) {
                            callbacks.onDonation?.({
                                uid,
                                nickname: profile.nickname || 'Anonymous supporter',
                                message: cleanMsg,
                                emotes,
                                amount,
                            });
                        } else {
                            callbacks.onChat?.({
                                uid,
                                nickname,
                                message: cleanMsg,
                                emotes,
                            });
                        }
                    } catch { /* Skip items that fail to parse */ }
                }
            }

            // Donation message (cmd 93102)
            if (data.cmd === 93102 && Array.isArray(data.bdy)) {
                for (const m of data.bdy) {
                    try {
                        const profile = parseJson(m.profile);
                        const extras = parseJson(m.extras);
                        const amount = parseAmount(extras, m);
                        const { text: cleanMsg, emotes } = renderEmotes(m.msg || '');

                        // Ignore system restriction / ban notices, etc.
                        if (isSystemNotice(cleanMsg)) continue;

                        const uid = profile.userIdHash || m.uid || 'Unknown';
                        const nickname = profile.nickname || 'Anonymous supporter';

                        if (amount > 0) {
                            callbacks.onDonation?.({
                                uid,
                                nickname,
                                message: cleanMsg,
                                emotes,
                                amount,
                            });
                        } else {
                            callbacks.onChat?.({
                                uid,
                                nickname: profile.nickname || 'System',
                                message: cleanMsg,
                                emotes,
                            });
                        }
                    } catch { /* Skip items that fail to parse */ }
                }
            }
        } catch { /* Ignore JSON parse errors */ }
    });

    ws.on('close', (code) => {
        clearPing();
        if (!closed) callbacks.onDisconnect?.(code);
    });

    ws.on('error', (err) => {
        callbacks.onError?.(err);
    });

    return {
        disconnect() {
            closed = true;
            clearPing();
            if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
                ws.close();
            }
        },
        get isConnected() { return ws.readyState === WebSocket.OPEN; },
    };
}

// ===== Log buffer (I/O optimization) =====

class LogBuffer {
    constructor(filePath) {
        this.filePath = filePath;
        this.buffer = [];
        this.timer = setInterval(() => this.flush(), FLUSH_INTERVAL);
    }
    append(line) {
        this.buffer.push(line);
    }
    flush() {
        if (this.buffer.length === 0) return;
        try {
            appendFileSync(this.filePath, this.buffer.join('\n') + '\n', 'utf8');
            this.buffer = [];
        } catch (err) {
            // Keep the buffer if the file write fails (retried on the next flush)
        }
    }
    close() {
        if (this.timer) { clearInterval(this.timer); this.timer = null; }
        this.flush();
    }
}

// ===== Monitoring & collection =====

async function startMonitoring(streamer, logUid = false, translation = null) {
    const { channelId, channelName } = streamer;

    log('Monitor', C.magenta,
        `${C.bold}${channelName}${C.reset}${C.magenta}'s broadcast status is being monitored (every ${POLL_INTERVAL / 1000}s)`);
    log('Info', C.dim, 'Press Ctrl+C to stop collecting.\n');

    if (!existsSync(LOG_DIR)) mkdirSync(LOG_DIR, { recursive: true });

    let collecting = false;
    let chat = null;
    let logFile = null;
    let logBuffer = null;
    let msgCount = 0;
    let reconnecting = false;
    let currentLiveInfo = null;
    let translator = null;
    const glossary = translation ? new Glossary(channelName) : null;

    const footer = () => `\n${'='.repeat(50)}\nCollection ended: ${new Date().toLocaleString('en-US')}\nTotal messages collected: ${msgCount}`;

    // -- Shutdown handler --
    let stopping = false;
    const cleanup = async () => {
        if (stopping) process.exit(0); // Second Ctrl+C: exit right away
        stopping = true;
        console.log('');
        log('Exit', C.yellow, 'Stopping collection...');
        if (chat) chat.disconnect();
        if (logBuffer) {
            if (msgCount > 0 && logFile) logBuffer.append(footer());
            logBuffer.close();
            log('Saved', C.green, `${C.bold}${msgCount}${C.reset}${C.green} messages total → ${logFile}`);
        }
        if (translator) {
            log('Translate', C.cyan, 'Finishing queued translations...');
            await translator.close({ timeout: SHUTDOWN_GRACE, footer: msgCount > 0 ? footer() : undefined });
            log('Saved', C.green, `English translation → ${translator.filePath}`);
        }
        process.exit(0);
    };
    process.on('SIGINT', cleanup);
    process.on('SIGTERM', cleanup);

    // -- Immediate WebSocket reconnect --
    async function reconnect(liveInfo) {
        if (reconnecting) return;
        reconnecting = true;

        log('Reconnect', C.yellow, `Reconnecting to the chat server in ${RECONNECT_DELAY / 1000}s...`);
        await new Promise(r => setTimeout(r, RECONNECT_DELAY));

        try {
            // First check whether the broadcast is still live
            const live = await getLiveStatus(channelId);
            if (!live || live.status !== 'OPEN' || !live.chatChannelId) {
                log('Reconnect', C.yellow, 'The broadcast has ended; aborting reconnect.');
                endCollection();
                reconnecting = false;
                return;
            }

            // Issue a new token, then reconnect
            const token = await getChatToken(live.chatChannelId);
            if (!token) throw new Error('Failed to reissue chat token');

            currentLiveInfo = live;
            chat = connectChat(live.chatChannelId, token.accessToken, makeChatCallbacks(live));
            collecting = true;
        } catch (err) {
            log('Error', C.red, `Reconnect failed: ${err.message} — will retry on the next poll.`);
            collecting = false;
            chat = null;
        }
        reconnecting = false;
    }

    // -- Chat callback factory --
    function makeChatCallbacks(liveInfo) {
        return {
            onConnect() {
                log('Chat', C.cyan, 'Connected to chat server — collecting live...\n');
            },
            onChat({ uid, nickname, message, emotes = [] }) {
                const t = getUptime(liveInfo.openDate);
                const uidPart = logUid ? `[${uid}] ` : '';
                const line = `[${t}] ${uidPart}${nickname}: ${message}`;
                if (translator) {
                    translator.push({ t, uid, nickname, message, emotes });
                } else {
                    const consoleUid = logUid ? `${C.dim}(${uid})${C.reset} ` : '';
                    console.log(`  ${C.gray}${t}${C.reset}  ${consoleUid}${C.cyan}${nickname}${C.reset}: ${highlightEmotes(message, emotes)}`);
                }
                logBuffer?.append(line);
                msgCount++;
            },
            onDonation({ uid, nickname, message, emotes = [], amount }) {
                const t = getUptime(liveInfo.openDate);
                const uidPart = logUid ? `[${uid}] ` : '';
                const line = `[${t}] [💰Donation ${amount.toLocaleString()} KRW] ${uidPart}${nickname}: ${message}`;
                if (translator) {
                    translator.push({ t, uid, nickname, message, emotes, amount });
                } else {
                    console.log(`  ${C.yellow}${C.bold}${t}  [💰Donation ${amount.toLocaleString()} KRW] ${nickname}: ${highlightEmotes(message, emotes, C.yellow + C.bold)}${C.reset}`);
                }
                logBuffer?.append(line);
                msgCount++;
            },
            onDisconnect(code) {
                if (collecting) {
                    log('Disconnected', C.yellow, `Disconnected from the chat server. (code: ${code || 'N/A'})`);
                    collecting = false;
                    chat = null;
                    // If dropped mid-broadcast, attempt an immediate reconnect
                    reconnect(liveInfo);
                }
            },
            onError(err) {
                log('Error', C.red, `WebSocket error: ${err.message}`);
            },
        };
    }

    // -- Start the chat connection --
    async function beginCollection(liveInfo) {
        collecting = true;
        msgCount = 0;
        currentLiveInfo = liveInfo;
        const startTime = new Date();
        logFile = join(LOG_DIR, `${channelName}_${datestamp(startTime)}.txt`);

        console.log('');
        log('🔴 LIVE', `${C.green}${C.bold}`, `${channelName} has started broadcasting!`);
        log('Title', C.green, liveInfo.liveTitle || 'N/A');
        log('File', C.green, logFile);
        console.log('');

        // File header
        const header = [
            '='.repeat(50),
            `Chzzk Chat Log`,
            `Streamer: ${channelName}`,
            `Broadcast title: ${liveInfo.liveTitle || 'N/A'}`,
            `Collection started: ${startTime.toLocaleString('en-US')}`,
            `UID recording: ${logUid ? 'Enabled' : 'Disabled'}`,
            '='.repeat(50), '',
        ].join('\n');
        writeFileSync(logFile, header + '\n', 'utf8');
        logBuffer = new LogBuffer(logFile);

        if (translation) {
            const enFile = logFile.replace(/\.txt$/, '_en.txt');
            const enHeader = header
                .replace('Chzzk Chat Log', 'Chzzk Chat Log (English translation)')
                .replace(/(UID recording: .*\n)/, `$1Translated by: ${translation.model} @ ${translation.endpoint}\n`);
            translator = new TranslationSession({
                config: translation,
                glossary,
                streamer: channelName,
                liveInfo,
                filePath: enFile,
                header: enHeader,
                logUid,
                log,
            });
            log('Translate', C.green, `${enFile} (glossary: ${glossary.layerNames.join(', ')})`);
            console.log('');
        }

        try {
            const token = await getChatToken(liveInfo.chatChannelId);
            if (!token) throw new Error('Failed to obtain chat token');

            chat = connectChat(liveInfo.chatChannelId, token.accessToken, makeChatCallbacks(liveInfo));
        } catch (err) {
            log('Error', C.red, `Chat connection failed: ${err.message}`);
            collecting = false;
        }
    }

    // -- Handle end of collection --
    function endCollection() {
        collecting = false;
        if (chat) { chat.disconnect(); chat = null; }

        console.log('');
        log('⚫ OFFLINE', `${C.red}${C.bold}`, `${channelName}'s broadcast has ended.`);

        if (logBuffer) {
            if (msgCount > 0 && logFile) logBuffer.append(footer());
            logBuffer.close();
            logBuffer = null;
            log('Saved', C.green, `Saved ${C.bold}${msgCount}${C.reset}${C.green} messages total`);
        }
        if (translator) {
            // Let queued translations finish in the background; a new broadcast gets its own session
            const finishing = translator;
            translator = null;
            finishing.close({ footer: msgCount > 0 ? footer() : undefined })
                .then(() => log('Saved', C.green, `English translation → ${finishing.filePath}`));
        }
        console.log('');
        log('Monitor', C.magenta, 'Switching to waiting-for-broadcast mode...\n');
    }

    // -- Periodic polling --
    async function poll() {
        try {
            const live = await getLiveStatus(channelId);

            if (live && live.status === 'OPEN' && live.chatChannelId) {
                // Live + not yet collecting => start
                if (!collecting && !reconnecting) await beginCollection(live);
                // Title / category changes mid-stream switch the glossary
                else translator?.updateLiveInfo(live);
            } else {
                // Broadcast ended or offline
                if (collecting) endCollection();
                else if (!reconnecting) process.stdout.write(`\r${C.gray}[${now()}] [Waiting] Waiting for ${channelName} to go live...${C.reset}  `);
            }
        } catch (err) {
            // Network error
            if (collecting) {
                log('Warning', C.yellow, `Network error while checking status: ${err.message} (collection continues)`);
            } else {
                process.stdout.write(`\r${C.gray}[${now()}] [Waiting] Checking status... (retrying)${C.reset}         `);
            }
        }
    }

    await poll();
    setInterval(poll, POLL_INTERVAL);
}

// ===== Main =====

async function main() {
    const args = parseArgs();

    console.log(`
${C.cyan}${C.bold}╔══════════════════════════════════════════════╗
║       Chzzk Live Chat Collector v1.2.3       ║
╚══════════════════════════════════════════════╝${C.reset}
`);

    mkdirSync(DATA_DIR, { recursive: true });
    log('Data', C.cyan, `${DATA_DIR}${IS_PORTABLE ? ' (portable)' : ''}`);
    if (hasUnusedProgramData()) {
        log('Data', C.yellow, `Data from an older version was found in ${PROGRAM_DIR} and is not being used. To use it, create an empty portable.txt there and restart.`);
    }
    console.log('');

    const rl = createInterface({ input: process.stdin, output: process.stdout });
    let streamer = null;

    // -- Search loop (repeats until confirmed) --
    while (!streamer) {
        const input = (await ask(rl, `${C.yellow}Enter a streamer name or channel ID:${C.reset} `)).trim();
        if (!input) { log('Error', C.red, 'Input is empty.\n'); continue; }

        log('Search', C.cyan, `Searching for "${input}"...`);

        try {
            const isId = /^[0-9a-f]{32}$/i.test(input);
            const result = isId ? await getChannelByID(input) : await searchStreamer(input);

            if (!result) {
                log('Result', C.red, 'Streamer not found. Please try again.\n');
                continue;
            }

            // Display the result
            console.log(`
${C.green}${C.bold}┌─ Search Result ─────────────────────────────┐${C.reset}
  Streamer:   ${C.bold}${C.cyan}${result.channelName}${C.reset}
  Channel ID: ${C.dim}${result.channelId}${C.reset}${
    result.followerCount != null
        ? `\n  Followers:  ${result.followerCount.toLocaleString()}` : ''}
${C.green}${C.bold}└─────────────────────────────────────────────┘${C.reset}
  ${C.yellow}Check this link to confirm it is the right streamer:${C.reset}
  ${C.cyan}${C.bold}https://chzzk.naver.com/${result.channelId}${C.reset}
`);

            const confirm = (await ask(rl, `${C.yellow}Start collecting? (Y/n):${C.reset} `)).trim();
            if (confirm.toLowerCase() === 'n') { console.log(''); continue; }

            streamer = result;
        } catch (err) {
            log('Error', C.red, `Error during search: ${err.message}\n`);
        }
    }

    // -- Ask whether to record UIDs --
    console.log(`
${C.cyan}${C.bold}┌─ UID Recording Setting ─────────────────────┐${C.reset}
  Choose whether to record each user's unique
  ID (UID) in the log file. The UID is a hash
  that identifies the same user even after a
  nickname change.
${C.cyan}${C.bold}└─────────────────────────────────────────────┘${C.reset}`);
    const uidAnswer = (await ask(rl, `${C.yellow}Record UIDs in the log? (y/N):${C.reset} `)).trim();
    const logUid = uidAnswer.toLowerCase() === 'y';
    log('Setting', C.cyan, `UID recording: ${logUid ? `${C.green}Enabled` : `${C.dim}Disabled`}${C.reset}`);

    // -- Ask whether to translate chat --
    const translation = await setupTranslation((q) => ask(rl, q), log, args);
    log('Setting', C.cyan, `Translation: ${translation ? `${C.green}Enabled (${translation.model})` : `${C.dim}Disabled`}${C.reset}`);

    rl.close();
    console.log('');

    await startMonitoring(streamer, logUid, translation);
}

main().catch(err => {
    log('Fatal error', C.red, err.message);
    process.exit(1);
});
