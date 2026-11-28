import axios from 'axios';
import { highlightEmotes } from './emotes.js';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'fs';
import { join } from 'path';

// Starter glossaries bundled into the build; copied to ./glossary on first use so they can be edited
import defaultBase from './glossary/base.json' with { type: 'json' };
import defaultTft from './glossary/games/tft.json' with { type: 'json' };

// ===== Configuration =====
export const DEFAULT_ENDPOINT = 'http://127.0.0.1:9931/v1';  // llama-server's new default port
const LEGACY_ENDPOINT = 'http://127.0.0.1:8080/v1';          // llama-server's old default port
const SETTINGS_FILE = join(process.cwd(), 'translate-settings.json');
const GLOSSARY_DIR = join(process.cwd(), 'glossary');
const IDLE_FLUSH = 1_200;        // Send a batch after chat has been quiet this long (1.2s)
const MAX_WAIT = 3_000;          // ...or once the oldest waiting message is this old (3s)
const BATCH_SIZE = 8;            // ...or once this many messages are waiting
const MAX_LAG = 30_000;          // Give up on messages that waited longer than this (30s)
const CONTEXT_LINES = 30;        // Recent translated lines sent along as context
const MAX_GLOSSARY_ENTRIES = 60; // Glossary entries per request
const REQUEST_TIMEOUT = 60_000;
const SHUTDOWN_GRACE = 5_000;    // How long Ctrl+C waits for in-flight translations

const C = {
    reset: '\x1b[0m', bold: '\x1b[1m', dim: '\x1b[2m',
    red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m', cyan: '\x1b[36m', gray: '\x1b[90m',
};
const NICK_COLORS = ['\x1b[36m', '\x1b[32m', '\x1b[35m', '\x1b[34m', '\x1b[96m', '\x1b[92m', '\x1b[95m', '\x1b[94m'];

const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;

// ===== Command-line flags =====

/** Parse --translate, --endpoint <url>, --model <id>, --api-key <key> (also --flag=value) */
export function parseArgs(argv = process.argv.slice(2)) {
    const args = {};
    for (let i = 0; i < argv.length; i++) {
        const [flag, inline] = argv[i].split(/=(.*)/s, 2);
        const value = () => inline ?? argv[++i];
        if (flag === '--translate') args.translate = true;
        else if (flag === '--no-translate') args.translate = false;
        else if (flag === '--endpoint') { args.endpoint = value(); args.translate ??= true; }
        else if (flag === '--model') args.model = value();
        else if (flag === '--api-key') args.apiKey = value();
    }
    args.apiKey ??= process.env.TRANSLATE_API_KEY;
    return args;
}

// ===== Settings =====

function loadSettings() {
    try { return JSON.parse(readFileSync(SETTINGS_FILE, 'utf8')); } catch { return {}; }
}

function saveSettings(settings) {
    try { writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2) + '\n', 'utf8'); } catch { /* Not critical */ }
}

/** Accept "127.0.0.1:9931", "http://host:port", "http://host:port/v1/" etc. */
export function normalizeEndpoint(input) {
    let url = input.trim();
    if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
    url = url.replace(/\/+$/, '');
    if (/\/chat\/completions$/.test(url)) url = url.replace(/\/chat\/completions$/, '');
    if (!/\/v\d+$/.test(new URL(url).pathname)) url += '/v1';
    return url;
}

// ===== Endpoint check =====

async function listModels(endpoint, apiKey) {
    const headers = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
    const { data } = await axios.get(`${endpoint}/models`, { timeout: 5000, headers });
    const models = (data?.data ?? data?.models ?? []).map(m => m.id ?? m.name ?? m.model).filter(Boolean);
    return [...new Set(models)];
}

/**
 * Interactive translation setup. Returns null when translation is off,
 * otherwise { endpoint, model, apiKey }.
 */
export async function setupTranslation(ask, log, args = {}) {
    if (args.translate === false) return null;

    if (args.translate !== true) {
        console.log(`
${C.cyan}${C.bold}┌─ Chat Translation ──────────────────────────┐${C.reset}
  Translate chat into English with a local LLM
  (any OpenAI-compatible server, e.g. llama.cpp).
  English lines are saved to a separate _en.txt
  file; the original log is not changed.
${C.cyan}${C.bold}└─────────────────────────────────────────────┘${C.reset}`);
        const answer = (await ask(`${C.yellow}Translate chat? (y/N):${C.reset} `)).trim().toLowerCase();
        if (answer !== 'y') return null;
    }

    const settings = loadSettings();
    let apiKey = args.apiKey || '';
    let typed = args.endpoint;
    let fromFlag = Boolean(args.endpoint); // --endpoint skips the confirmation

    while (true) {
        if (!typed) {
            const remembered = settings.endpoint || DEFAULT_ENDPOINT;
            const input = (await ask(`${C.yellow}OpenAI-compatible endpoint [${remembered}]:${C.reset} `)).trim();
            typed = input || remembered;
            fromFlag = false;
        }

        let endpoint;
        try { endpoint = normalizeEndpoint(typed); } catch {
            log('Error', C.red, `"${typed}" is not a valid URL.`);
            typed = null;
            continue;
        }

        // Older llama.cpp builds still listen on 8080, so try that when the default is silent
        const candidates = endpoint === DEFAULT_ENDPOINT ? [endpoint, LEGACY_ENDPOINT] : [endpoint];
        let found = null;
        let lastError = null;
        for (const candidate of candidates) {
            log('Translate', C.cyan, `Checking ${candidate} ...`);
            try {
                found = { endpoint: candidate, models: await listModels(candidate, apiKey) };
                break;
            } catch (err) {
                lastError = err;
                if (err.response?.status === 401 && !apiKey) {
                    apiKey = (await ask(`${C.yellow}The server requires an API key:${C.reset} `)).trim();
                    try {
                        found = { endpoint: candidate, models: await listModels(candidate, apiKey) };
                        break;
                    } catch (retryErr) { lastError = retryErr; }
                }
            }
        }

        if (!found) {
            log('Error', C.red, `Could not reach the server: ${lastError?.message || 'unknown error'}`);
            const retry = (await ask(`${C.yellow}Try another endpoint? (Y/n, n = continue without translation):${C.reset} `)).trim().toLowerCase();
            if (retry === 'n') return null;
            typed = null;
            continue;
        }

        if (found.endpoint !== endpoint) log('Translate', C.yellow, `Nothing on ${endpoint}, but found a server on ${found.endpoint}.`);

        let model = args.model || null;
        if (!model) {
            if (found.models.length === 0) {
                model = (await ask(`${C.yellow}The server listed no models. Model name to use:${C.reset} `)).trim() || 'default';
            } else if (found.models.length === 1) {
                model = found.models[0];
            } else {
                console.log('');
                found.models.forEach((m, i) => console.log(`  ${C.cyan}${i + 1}${C.reset}. ${m}${m === settings.model ? ` ${C.dim}(last used)${C.reset}` : ''}`));
                const lastIndex = found.models.indexOf(settings.model);
                const fallback = lastIndex >= 0 ? lastIndex + 1 : 1;
                const pick = Number((await ask(`${C.yellow}Pick a model [${fallback}]:${C.reset} `)).trim() || fallback);
                model = found.models[Math.min(Math.max(pick, 1), found.models.length) - 1];
            }
        }

        console.log(`
${C.green}${C.bold}┌─ Translation Server ────────────────────────┐${C.reset}
  Endpoint: ${C.cyan}${found.endpoint}${C.reset}
  Model:    ${C.bold}${model}${C.reset}
${C.green}${C.bold}└─────────────────────────────────────────────┘${C.reset}`);
        const confirm = fromFlag ? 'y' : (await ask(`${C.yellow}Use this server? (Y/n):${C.reset} `)).trim().toLowerCase();
        if (confirm === 'n') { typed = null; args = { ...args, model: undefined }; continue; }

        saveSettings({ ...settings, endpoint: found.endpoint, model });
        return { endpoint: found.endpoint, model, apiKey };
    }
}

// ===== Glossary =====

function readJson(path) {
    try { return JSON.parse(readFileSync(path, 'utf8')); } catch (err) {
        if (existsSync(path)) console.log(`${C.red}[Glossary] Could not read ${path}: ${err.message}${C.reset}`);
        return null;
    }
}

/** Create ./glossary with the starter files if it does not exist yet */
function ensureGlossaryFiles() {
    if (existsSync(GLOSSARY_DIR)) return false;
    mkdirSync(join(GLOSSARY_DIR, 'games'), { recursive: true });
    mkdirSync(join(GLOSSARY_DIR, 'streamers'), { recursive: true });
    writeFileSync(join(GLOSSARY_DIR, 'base.json'), JSON.stringify(defaultBase, null, 2) + '\n', 'utf8');
    writeFileSync(join(GLOSSARY_DIR, 'games', 'tft.json'), JSON.stringify(defaultTft, null, 2) + '\n', 'utf8');
    return true;
}

/** "World_of_Warcraft*" matches every WoW category; otherwise exact, case-insensitive */
function categoryMatches(pattern, category) {
    if (!category) return false;
    const p = pattern.toLowerCase();
    const c = category.toLowerCase();
    return p.endsWith('*') ? c.startsWith(p.slice(0, -1)) : c === p;
}

export class Glossary {
    constructor(channelName) {
        this.channelName = channelName;
        this.created = ensureGlossaryFiles();
        mkdirSync(join(GLOSSARY_DIR, 'streamers'), { recursive: true });

        // Streamer file stub, so it is obvious where streamer-specific terms go
        this.streamerFile = join(GLOSSARY_DIR, 'streamers', `${channelName}.json`);
        if (!existsSync(this.streamerFile)) {
            writeFileSync(this.streamerFile, JSON.stringify({
                name: channelName,
                notes: '',
                terms: {},
            }, null, 2) + '\n', 'utf8');
        }
        this.unknownFile = join(GLOSSARY_DIR, 'streamers', `${channelName}.unknown.txt`);
        this.category = null;
        this.reload();
    }

    /** Re-read the files (cheap; done at every collection start and category change) */
    reload() {
        this.base = readJson(join(GLOSSARY_DIR, 'base.json'));
        this.streamer = readJson(this.streamerFile);
        const gamesDir = join(GLOSSARY_DIR, 'games');
        this.games = existsSync(gamesDir)
            ? readdirSync(gamesDir).filter(f => f.endsWith('.json')).map(f => readJson(join(gamesDir, f))).filter(Boolean)
            : [];
        this.setCategory(this.category);
    }

    setCategory(category) {
        this.category = category;
        this.game = this.games.find(g => (g.categories || []).some(p => categoryMatches(p, category))) || null;
        // Streamer terms win over game terms, which win over base terms
        this.terms = new Map();
        for (const layer of [this.base, this.game, this.streamer]) {
            for (const [ko, en] of Object.entries(layer?.terms || {})) this.terms.set(ko, en);
        }
        this.sortedTerms = [...this.terms.keys()].sort((a, b) => b.length - a.length);
    }

    get layerNames() {
        return [this.base && 'base', this.game && `game: ${this.game.name}`, `streamer: ${this.channelName}`].filter(Boolean);
    }

    get notes() {
        return [this.base?.notes, this.game?.notes, this.streamer?.notes].filter(Boolean);
    }

    /** Only the entries whose Korean term appears in the given text */
    match(text) {
        const hits = [];
        for (const ko of this.sortedTerms) {
            if (text.includes(ko)) hits.push([ko, this.terms.get(ko)]);
            if (hits.length >= MAX_GLOSSARY_ENTRIES) break;
        }
        return hits;
    }

    /** Append new unknown terms (with the message they came from) for later review */
    recordUnknown(terms, sourceText) {
        let existing = '';
        try { existing = readFileSync(this.unknownFile, 'utf8'); } catch { /* New file */ }
        const known = new Set(existing.split('\n').map(line => line.split('\t')[0]));
        const lines = [];
        for (const raw of terms) {
            const term = String(raw).trim();
            if (!term || term.length > 20 || !HANGUL.test(term)) continue;
            if (known.has(term) || this.terms.has(term)) continue;
            known.add(term);
            const example = sourceText.find(t => t.includes(term)) || '';
            lines.push(`${term}\t${example}`);
        }
        if (lines.length === 0) return;
        try { appendFileSync(this.unknownFile, lines.join('\n') + '\n', 'utf8'); } catch { /* Not critical */ }
    }
}

// ===== Rule-based shortcuts (no LLM needed) =====

const SHORTCUTS = [
    [/^ㅋ{5,}$/, 'lmao'], [/^ㅋ{2,4}$/, 'lol'], [/^ㅋ$/, 'heh'],
    [/^ㅎ{2,}$/, 'hehe'], [/^[ㅠㅜ]+$/, 'T_T'], [/^ㄷ{2,}$/, 'whoa'],
    [/^(ㄱㄱ)+ㄱ*$/, 'go go'], [/^ㅇㅇ+$/, 'yeah'], [/^ㄴㄴ+$/, 'nope'], [/^ㅇㅋ$/, 'ok'],
    [/^ㅊㅊ+$/, 'congrats'], [/^ㅎㅇ+$/, 'hi'], [/^ㅂㅇ$|^ㅂㅂ+$/, 'bye'], [/^ㄳ+$|^ㄱㅅ$/, 'thanks'],
    [/^ㅈㅅ$/, 'sorry'], [/^ㄹㅇ$/, 'fr'], [/^ㅇㅈ$/, 'true'], [/^헐+$/, 'whoa'], [/^굿+$/, 'nice'],
    [/^(\[Emoticon\])+$/, null], [/^[?!.~^]+$/, null],
];

/** Text with the given emote strings cut out */
function withoutEmotes(text, emotes) {
    let out = text;
    for (const e of emotes) out = out.split(e).join('');
    return out;
}

/** Translate lines made only of jamo slang / emotes / punctuation; null if the LLM is needed */
export function shortcutTranslate(text, emotes = []) {
    const trimmed = text.trim();
    if (!trimmed) return trimmed;
    // Already English, numbers, URLs, emote names... (emote labels may contain Hangul)
    if (!HANGUL.test(withoutEmotes(trimmed, emotes))) return trimmed;
    const out = [];
    for (const token of trimmed.split(/\s+/)) {
        if (!withoutEmotes(token, emotes)) { out.push(token); continue; } // Emotes only
        const rule = SHORTCUTS.find(([re]) => re.test(token));
        if (!rule) return null;
        out.push(rule[1] ?? token);
    }
    return out.join(' ');
}

function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Swap emotes for [E1], [E2]... so the model cannot translate or drop them.
 * @returns {{ text: string, slots: string[] }} slots[n - 1] is the emote behind [En]
 */
function maskEmotes(text, emotes) {
    const unique = [...new Set(emotes)].sort((a, b) => b.length - a.length);
    if (!unique.length) return { text, slots: [] };
    const slots = [];
    const masked = text.replace(new RegExp(unique.map(escapeRegExp).join('|'), 'g'), (e) => {
        slots.push(e);
        return `[E${slots.length}]`;
    });
    return { text: masked, slots };
}

/** Put the emotes back; any the model left out are added at the end */
function unmaskEmotes(text, slots) {
    if (!slots.length) return text;
    const used = new Set();
    let out = text.replace(/\[E(\d+)\]/g, (tag, n) => {
        const e = slots[Number(n) - 1];
        if (e === undefined) return '';
        used.add(Number(n) - 1);
        return e;
    });
    const missing = slots.filter((_, i) => !used.has(i));
    if (missing.length) out = `${out.trimEnd()} ${missing.join(' ')}`;
    return out.replace(/ {2,}/g, ' ').trim();
}

// ===== Prompt =====

const SYSTEM_PROMPT = `You translate live chat from a Korean livestream on Chzzk into English, so an English speaker can read the chat as if it had been written in English.

Rules:
- Translate the meaning and tone, not word for word. Keep it short, casual and natural, like real English stream chat.
- Turn Korean slang into equivalent English slang (ㅋㅋㅋ -> lol, ㅠㅠ -> T_T, ㄷㄷ -> whoa).
- [E1], [E2]... are emotes. Keep every one of them exactly as written, where it fits naturally in the sentence.
- Keep URLs, numbers and English words exactly as they are.
- Never translate or change usernames. Chat often addresses the streamer or other users by name.
- Use the glossary when one of its terms appears. It overrides your own guesses.
- Recent chat is only there so you understand the conversation. Do not translate it again.
- Messages that are already English stay unchanged.
- Never add explanations, notes, quotes or romanization in parentheses.
- Return every message id exactly once.
- In unknown_terms, list Korean slang, abbreviations or names from the new messages that you could not translate confidently (empty list if none).`;

const RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
        translations: {
            type: 'array',
            items: {
                type: 'object',
                properties: { id: { type: 'integer' }, en: { type: 'string' } },
                required: ['id', 'en'],
            },
        },
        unknown_terms: { type: 'array', items: { type: 'string' } },
    },
    required: ['translations', 'unknown_terms'],
};

function buildUserPrompt({ streamer, liveInfo, glossary, history, batch }) {
    const parts = [];
    const category = liveInfo?.liveCategoryValue
        ? `${liveInfo.liveCategoryValue}${liveInfo.liveCategory ? ` (${liveInfo.liveCategory})` : ''}`
        : 'unknown';
    parts.push(`Streamer: ${streamer}\nStream title: ${liveInfo?.liveTitle || 'unknown'}\nCategory: ${category}`);

    if (glossary.notes.length) parts.push(`Notes:\n${glossary.notes.map(n => `- ${n}`).join('\n')}`);

    const allText = [...history.map(h => h.message), ...batch.map(b => b.message)].join('\n');
    const hits = glossary.match(allText);
    if (hits.length) parts.push(`Glossary (Korean -> English):\n${hits.map(([ko, en]) => `- ${ko} -> ${en}`).join('\n')}`);

    if (history.length) {
        parts.push(`Recent chat (context only, already translated):\n${history.map(h => `${h.nickname}: ${h.message}  =>  ${h.en}`).join('\n')}`);
    }

    const lines = batch.map(b => JSON.stringify({ id: b.id, user: b.nickname, text: b.masked.text, ...(b.amount ? { donation_krw: b.amount } : {}) }));
    parts.push(`Translate these new messages:\n${lines.join('\n')}`);
    return parts.join('\n\n');
}

/** Pull the JSON object out of a reply that may contain think tags or code fences */
function parseReply(content) {
    let text = String(content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end < start) throw new Error('No JSON in model reply');
    return JSON.parse(text.slice(start, end + 1));
}

// ===== Translation session (one per collected broadcast) =====

export class TranslationSession {
    /**
     * @param {object} opts
     * @param {{endpoint:string, model:string, apiKey?:string}} opts.config
     * @param {Glossary} opts.glossary
     * @param {string} opts.streamer
     * @param {object} opts.liveInfo
     * @param {string} opts.filePath   _en.txt path
     * @param {string} opts.header     File header text
     * @param {boolean} opts.logUid
     * @param {Function} opts.log
     */
    constructor({ config, glossary, streamer, liveInfo, filePath, header, logUid, log }) {
        this.config = config;
        this.glossary = glossary;
        this.streamer = streamer;
        this.liveInfo = liveInfo;
        this.filePath = filePath;
        this.logUid = logUid;
        this.log = log;

        this.queue = [];      // Every message in arrival order (printed/written from the front)
        this.pending = [];    // Messages waiting for the LLM
        this.history = [];    // Recent translated lines for context
        this.nextId = 1;
        this.inFlight = null;
        this.idleTimer = null;
        this.waitTimer = null;
        this.closed = false;
        this.useSchema = true;
        this.failStreak = 0;
        this.count = 0;

        this.glossary.reload();
        this.glossary.setCategory(liveInfo?.liveCategory);
        writeFileSync(filePath, header + '\n', 'utf8');
    }

    /** Called when polling sees a new title or category */
    updateLiveInfo(liveInfo) {
        const prev = this.liveInfo;
        this.liveInfo = { ...prev, ...liveInfo };
        if (liveInfo.liveCategory && liveInfo.liveCategory !== prev?.liveCategory) {
            this.glossary.reload();
            this.glossary.setCategory(liveInfo.liveCategory);
            this.log('Translate', C.cyan, `Category is now ${liveInfo.liveCategoryValue || liveInfo.liveCategory} — glossary: ${this.glossary.layerNames.join(', ')}`);
        }
    }

    /** @param {{t:string, uid:string, nickname:string, message:string, amount?:number}} item */
    push(item) {
        if (this.closed) return;
        const entry = { ...item, id: this.nextId++, at: Date.now(), en: null, failed: false };
        entry.emotes = item.emotes || [];
        entry.masked = maskEmotes(item.message, entry.emotes);
        const quick = shortcutTranslate(item.message, entry.emotes);
        if (quick !== null) { entry.en = quick; entry.quick = true; }
        this.queue.push(entry);

        if (entry.en !== null) { this.drain(); return; }

        this.pending.push(entry);
        clearTimeout(this.idleTimer);
        this.idleTimer = setTimeout(() => this.flush(), IDLE_FLUSH);
        if (!this.waitTimer) this.waitTimer = setTimeout(() => this.flush(), MAX_WAIT);
        if (this.pending.length >= BATCH_SIZE) this.flush();
    }

    flush() {
        clearTimeout(this.idleTimer); this.idleTimer = null;
        clearTimeout(this.waitTimer); this.waitTimer = null;
        if (this.inFlight || this.pending.length === 0) return;

        // Falling too far behind: skip old messages rather than lagging forever
        const now = Date.now();
        while (this.pending.length && now - this.pending[0].at > MAX_LAG) {
            this.pending.shift().failed = true;
        }
        if (this.pending.length === 0) { this.drain(); return; }

        const batch = this.pending.splice(0, BATCH_SIZE);
        this.inFlight = this.translate(batch)
            .catch(err => {
                // One retry for lines in a failed batch (e.g. a garbled reply); then give up on them
                const retry = batch.filter(b => b.en === null && !b.retried);
                for (const b of batch) if (b.en === null) b.retried ? (b.failed = true) : (b.retried = true);
                this.pending.unshift(...retry);
                this.failStreak++;
                if (this.failStreak === 1 || this.failStreak % 10 === 0) {
                    this.log('Translate', C.red, `Translation failed (${this.failStreak}x): ${err.message}`);
                }
            })
            .finally(() => {
                this.inFlight = null;
                this.drain();
                if (this.pending.length) {
                    if (this.pending.length >= BATCH_SIZE || this.closed || Date.now() - this.pending[0].at >= MAX_WAIT) this.flush();
                    else if (!this.waitTimer) this.waitTimer = setTimeout(() => this.flush(), Math.max(0, MAX_WAIT - (Date.now() - this.pending[0].at)));
                }
            });
    }

    async request(messages, batchSize) {
        const body = {
            model: this.config.model,
            messages,
            temperature: 0.2,
            max_tokens: 200 + batchSize * 150,
            stream: false,
        };
        if (this.useSchema) {
            body.response_format = { type: 'json_schema', json_schema: { name: 'chat_translation', strict: true, schema: RESPONSE_SCHEMA } };
        }
        const headers = this.config.apiKey ? { Authorization: `Bearer ${this.config.apiKey}` } : {};
        try {
            const { data } = await axios.post(`${this.config.endpoint}/chat/completions`, body, { timeout: REQUEST_TIMEOUT, headers });
            return data?.choices?.[0]?.message?.content;
        } catch (err) {
            // Some servers reject json_schema; fall back to plain prompting once
            if (this.useSchema && err.response?.status === 400) {
                this.useSchema = false;
                return this.request(messages, batchSize);
            }
            throw err;
        }
    }

    async translate(batch) {
        const history = this.history.slice(-CONTEXT_LINES);
        const messages = [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: buildUserPrompt({ streamer: this.streamer, liveInfo: this.liveInfo, glossary: this.glossary, history, batch }) },
        ];
        const reply = parseReply(await this.request(messages, batch.length));

        const byId = new Map((reply.translations || []).map(t => [Number(t.id), t.en]));
        const skipped = [];
        for (const b of batch) {
            const en = byId.get(b.id);
            if (typeof en === 'string' && en.trim()) {
                b.en = unmaskEmotes(en.trim(), b.masked.slots);
                this.history.push({ nickname: b.nickname, message: b.message, en: b.en });
            } else if (!b.retried) {
                // Small models sometimes skip a line; give it one more try in the next batch
                b.retried = true;
                skipped.push(b);
            } else {
                b.failed = true;
            }
        }
        this.pending.unshift(...skipped);
        if (this.history.length > CONTEXT_LINES * 2) this.history = this.history.slice(-CONTEXT_LINES);
        this.failStreak = 0;

        if (Array.isArray(reply.unknown_terms) && reply.unknown_terms.length) {
            this.glossary.recordUnknown(reply.unknown_terms, batch.map(b => b.message));
        }
    }

    /** Print and write every finished message at the front of the queue, keeping chat order */
    drain() {
        const lines = [];
        while (this.queue.length && (this.queue[0].en !== null || this.queue[0].failed)) {
            const m = this.queue.shift();
            const text = m.en ?? `[untranslated] ${m.message}`;
            const uidPart = this.logUid ? `[${m.uid}] ` : '';
            const donation = m.amount ? `[💰Donation ${m.amount.toLocaleString()} KRW] ` : '';
            lines.push(`[${m.t}] ${donation}${uidPart}${m.nickname}: ${text}`);
            this.print(m, text);
            this.count++;
        }
        if (lines.length) {
            try { appendFileSync(this.filePath, lines.join('\n') + '\n', 'utf8'); } catch { /* Lines already shown in the terminal */ }
        }
    }

    print(m, text) {
        const indent = ' '.repeat(2 + m.t.length + 2);
        const showOriginal = m.en !== null && !m.quick && m.en !== m.message.trim();
        if (m.amount) {
            console.log(`  ${C.yellow}${C.bold}${m.t}  [💰Donation ${m.amount.toLocaleString()} KRW] ${m.nickname}: ${highlightEmotes(text, m.emotes, C.yellow + C.bold)}${C.reset}`);
        } else {
            const color = m.failed ? C.gray : nickColor(m.nickname);
            const consoleUid = this.logUid ? `${C.dim}(${m.uid})${C.reset} ` : '';
            console.log(`  ${C.gray}${m.t}${C.reset}  ${consoleUid}${color}${m.nickname}${C.reset}: ${m.failed ? C.gray : ''}${highlightEmotes(text, m.emotes, m.failed ? C.gray : '')}${C.reset}`);
        }
        if (showOriginal) console.log(`${indent}${C.gray}${C.dim}${highlightEmotes(m.message, m.emotes, C.gray + C.dim)}${C.reset}`);
    }

    /**
     * Stop accepting messages and finish what is queued.
     * @param {object} opts
     * @param {number} [opts.timeout]  Give up after this long and write the rest as untranslated
     * @param {string} [opts.footer]
     */
    async close({ timeout = Infinity, footer } = {}) {
        this.closed = true;
        const deadline = Date.now() + timeout;
        while ((this.pending.length || this.inFlight) && Date.now() < deadline) {
            this.flush();
            const wait = this.inFlight || new Promise(r => setTimeout(r, 50));
            await Promise.race([wait, new Promise(r => setTimeout(r, Math.max(0, Math.min(1000, deadline - Date.now()))))]);
        }
        clearTimeout(this.idleTimer);
        clearTimeout(this.waitTimer);
        for (const m of this.queue) if (m.en === null) m.failed = true;
        this.pending = [];
        this.drain();
        if (footer) {
            try { appendFileSync(this.filePath, footer + '\n', 'utf8'); } catch { /* Not critical */ }
        }
    }
}

function nickColor(nickname) {
    let hash = 0;
    for (const ch of nickname) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
    return NICK_COLORS[hash % NICK_COLORS.length];
}

export { SHUTDOWN_GRACE };
