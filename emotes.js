// Chzzk sends emotes inside messages as {:id:} codes. This turns them into something readable:
// a Unicode emoji when one fits, a :name: label otherwise, and [Emoticon] when nothing is known.
//
// - Channel (subscriber) emotes carry the name the streamer gave them, e.g. {:moneeClap:} -> :moneeClap:
// - Chzzk's built-in emotes only have numbered ids (d_1 ... d_280); the table below was made by
//   looking at each image. Korean text emotes get their English meaning.

export const EMOTE_CODE = /\{:([^}]+?):\}/g;
export const FALLBACK = '[Emoticon]';

// Built-in "CHZZK 이모티콘" pack (dp_1)
const DEFAULT_EMOTES = {
    // Purple blob faces
    d_1: '😐', d_2: '😃', d_3: '🥰', d_4: '😰', d_5: '😠', d_6: '🥺', d_7: '😑', d_8: '🤯', d_9: '😮‍💨',
    // Korean text emotes
    d_11: ':hi:', d_12: ':bye:', d_13: ':thanks:', d_14: ':letsgo:', d_15: ':lol:', d_16: ':shook:',
    d_17: ':gogo:', d_18: ':nono:', d_19: ':ooh:', d_20: ':goodwork:', d_21: ':goodplay:', d_22: ':badplay:',
    d_23: ':greatgame:', d_24: ':goodfight:', d_25: ':huh:', d_26: ':pleaseSupport:', d_27: ':checkin:',
    d_28: ':upvote:', d_29: ':downvote:', d_30: ':awesome:', d_31: ':hmm:', d_32: ':welcome:',
    d_34: ':sorry:', d_35: ':GOAT:', d_36: ':seriously:', d_37: ':getout:', d_38: ':hehe:', d_39: ':cute:',
    d_40: ':bigW:',
    // Animated blobs and characters
    d_41: '👋', d_42: '😎', d_43: ':vibing:', d_44: '😂', d_45: '🙂', d_46: ':lazy:', d_47: ':cheer:',
    d_48: '😭', d_49: ':cheer:', d_50: '🥳', d_51: '😍', d_52: ':duckface:', d_53: ':peek:', d_54: '👏',
    d_55: ':fighting:', d_56: '🙏', d_57: ':letsgo:', d_58: '😭', d_59: ':coolcat:', d_60: ':coolcat:',
    d_61: '🧀', d_62: '👏', d_63: '🥊', d_64: '👀', d_65: ':lol:', d_66: ':ooh:', d_67: '❓', d_68: '‼️',
    d_70: ':gasp:', d_71: ':shook:', d_72: ':GOAT:', d_73: '🤨', d_74: '👍', d_75: ':wow:', d_76: ':kyaa:',
    d_77: '🍿', d_78: ':squished:', d_79: ':exactly:', d_80: ':nice:', d_81: '🥺',
    d_82: ':omg:', d_83: ':comfy:', d_84: '🙌', d_85: ':whatchaDoing:', d_86: '😤', d_87: ':murmur:',
    d_88: ':ugh:', d_89: ':satisfying:', d_90: '🤦', d_91: '🫡', d_92: ':yay:', d_93: ':yay:', d_94: '🤩',
    d_95: '😶', d_96: '😭', d_97: '🤬', d_98: ':ohdear:', d_99: ':openTheDoor:', d_100: ':tsk:',
    d_101: '🫶', d_102: '🫶', d_103: ':bliss:', d_104: ':bliss:', d_105: '😍', d_106: '😂', d_107: '🤩',
    d_108: ':derp:', d_109: ':yay:', d_110: '🙇', d_111: '😱', d_112: ':dazzled:', d_113: '😒', d_114: '😮‍💨',
    d_115: ':grin:', d_116: '😰', d_117: '🥲', d_118: ':itsOkay:', d_119: '😊', d_120: ':blank:', d_121: '🤐',
    d_122: '🤮', d_123: '🤔', d_124: '😎', d_125: '🤔', d_126: '😏', d_127: ':holdingBackTears:',
    d_128: '😭', d_129: '😭', d_130: '😡', d_131: '👊', d_132: '👊', d_133: '😮', d_134: '😲',
    d_135: ':stunned:', d_136: '😫', d_137: '😭', d_138: ':good:', d_139: ':peek:', d_140: '😴',
    d_141: '☺️', d_142: ':frLol:', d_143: ':bonk:', d_144: ':cut:', d_145: '🎆', d_146: '🪩', d_147: ':waterGun:',
    d_148: ':cheeseCoin:', d_149: '🚨', d_150: '⚠️', d_151: ':loading:',
    // Animals
    d_152: ':cheer:', d_153: ':cheer:', d_154: ':cheer:', d_155: ':nice:', d_156: ':cheer:', d_157: ':cheer:',
    d_158: ':GG:', d_159: '🥳', d_160: '😭', d_161: ':speechless:', d_162: ':agreed:', d_163: ':pfft:',
    d_164: '🪫', d_165: '😳', d_166: '😨', d_167: '😱', d_168: '💕', d_169: '😆', d_170: '🥹', d_171: '👏',
    d_172: '🟥', d_173: '💘', d_174: ':peek:', d_175: '😭', d_176: '🥶', d_177: ':dance:', d_178: ':excited:',
    d_179: ':peek:', d_180: '🐶', d_181: ':shaking:', d_182: ':eating:', d_183: '🦄', d_184: ':wow:',
    d_185: '❓', d_186: ':peek:', d_187: ':dab:', d_188: ':shook:', d_189: '🥱', d_190: ':awkward:',
    d_191: '😱', d_192: '😤', d_193: ':excited:', d_194: '❗', d_195: ':tubeDance:', d_196: ':superFun:',
    // Chzzk branding
    d_197: ':chzzk:', d_198: ':chzzk:', d_199: ':chzzk:', d_200: '🧀', d_201: '🧀', d_202: ':hotCheese:',
    d_203: '⚡', d_204: '⚡', d_205: '⚡', d_206: '🧀', d_207: '🏆', d_208: '🔔', d_209: ':chzzk:',
    d_210: ':chzzk:', d_211: '🎁', d_212: '📣', d_213: '🎥', d_214: '🎙️', d_215: '🎫', d_216: '👾',
    d_217: '⚡', d_218: '🕹️', d_219: '🕹️',
    // Plain emoji
    d_220: '🫰', d_221: '✌️', d_222: '👉', d_223: '👉', d_224: '👍', d_225: '☝️', d_226: '🤘', d_227: '👏',
    d_228: '❌', d_229: '✅', d_230: '❤️', d_231: '💔', d_232: '⭐', d_233: '💬', d_234: '🎀', d_235: '🎵',
    d_236: '☘️', d_237: '🍀', d_238: '🌷', d_239: '⏳', d_240: '🐾', d_241: '🐾', d_242: '💣', d_243: '🎈',
    d_244: '🎈', d_245: '🍩', d_246: '🍦', d_247: ':popsicle:', d_248: '🧁', d_249: '🍉', d_250: '🍒',
    d_251: '🍔', d_252: '🍭', d_253: '☕', d_254: '🍄', d_255: '☀️', d_256: '🌙', d_257: '🌧️', d_258: '🌲',
    d_259: '☂️', d_260: '🎧', d_261: '🎃', d_262: '🎄', d_263: '🎉', d_264: '💢', d_265: '💦', d_266: '💥',
    d_267: '💨', d_268: '💡', d_269: '✨', d_270: '🔥', d_271: '⚡', d_272: '🔇', d_273: '🔊', d_274: '📷',
    d_275: '🧂', d_276: ':sugar:', d_277: '🍿', d_278: '🦌', d_279: ':gingerbread:', d_280: '🔔',
};

// LCK pack (lckp_1): team logos and esports text emotes
const LCK_EMOTES = {
    lck_1: ':GenG:', lck_2: ':T1:', lck_3: ':KT:', lck_4: ':HLE:', lck_5: ':DK:', lck_6: ':KRX:',
    lck_7: ':FearX:', lck_8: ':BRO:', lck_9: ':NS:', lck_10: ':DNS:', lck_12: ':firstBlood:', lck_13: ':soloKill:',
    lck_14: ':pentaKill:', lck_15: ':down:', lck_17: ':GG:', lck_18: ':carry:', lck_19: ':neverGiveUp:',
    lck_21: ':agree:', lck_22: ':favored:', lck_23: ':upset:', lck_24: ':fighting:', lck_25: ':MVP:',
    lck_26: ':circus:', lck_27: ':clashOfGeniuses:', lck_28: ':gasp:', lck_29: ':unblockable:', lck_30: ':ace:',
    lck_31: ':unfair:', lck_32: ':wiped:', lck_33: ':revive:', lck_34: ':lineSwap:', lck_35: ':engage:',
    lck_36: ':oneClick:', lck_37: ':backdoor:', lck_38: ':mysteryDeath:',
};

// MLB pack (mlb_1): team logos, baseball items and Korean baseball-call text emotes
const MLB_EMOTES = {
    mlb_1: ':MLB:', mlb_2: ':AL:', mlb_3: ':Orioles:', mlb_4: ':Guardians:', mlb_5: ':Royals:', mlb_6: ':Yankees:',
    mlb_7: ':Rays:', mlb_8: ':RedSox:', mlb_9: ':Tigers:', mlb_10: ':Athletics:', mlb_11: ':Angels:', mlb_12: ':Rangers:',
    mlb_13: ':WhiteSox:', mlb_14: ':Astros:', mlb_15: ':Twins:', mlb_16: ':Mariners:', mlb_17: ':BlueJays:', mlb_18: ':NL:',
    mlb_19: ':Dbacks:', mlb_20: ':Reds:', mlb_21: ':Marlins:', mlb_22: ':Phillies:', mlb_23: ':Padres:', mlb_24: ':Braves:',
    mlb_25: ':Rockies:', mlb_26: ':Brewers:', mlb_27: ':Pirates:', mlb_28: ':Giants:', mlb_29: ':Cubs:', mlb_30: ':Dodgers:',
    mlb_31: ':Mets:', mlb_32: ':Cardinals:', mlb_33: ':Nationals:',
    mlb_34: '⚾', mlb_35: ':bat:', mlb_36: ':hit:', mlb_37: '🧤', mlb_38: '📣', mlb_39: '🎉', mlb_40: ':fastball:',
    mlb_41: '🔥', mlb_42: '🔥', mlb_43: '⚾', mlb_44: ':fastball:', mlb_45: ':fastball:', mlb_46: ':nicePitch:',
    mlb_47: ':pitch:', mlb_48: ':1stBase:', mlb_49: ':2ndBase:', mlb_50: ':3rdBase:', mlb_51: ':ballpark:',
    mlb_52: '🍿', mlb_53: '🥤', mlb_54: '🍕', mlb_55: ':catcher:', mlb_56: ':catcher:', mlb_57: ':catcher:',
    mlb_58: ':out:', mlb_59: ':safe:', mlb_60: ':strike:', mlb_61: ':umpire:', mlb_62: ':pitcher:', mlb_63: ':catcher:',
    mlb_64: ':batter:', mlb_65: ':diveCatch:', mlb_66: ':batFlip:', mlb_67: ':fielder:', mlb_68: '💨', mlb_69: '💨',
    mlb_70: ':slide:', mlb_71: ':homePlate:', mlb_72: ':firedUp:', mlb_73: '💨', mlb_74: '💨', mlb_75: '🧯',
    mlb_76: '🥰', mlb_77: '😴', mlb_78: '😭', mlb_79: '😡', mlb_80: '😲', mlb_81: ':homeRunSignal:', mlb_82: '🪦',
    mlb_83: ':strike:', mlb_84: ':strike:', mlb_85: ':strike:', mlb_86: ':deadBall:', mlb_87: ':ball:', mlb_88: ':win:',
    mlb_89: ':loss:', mlb_90: ':hold:', mlb_91: ':swing:', mlb_92: '~', mlb_93: ':foul:', mlb_94: ':benchClear:',
    mlb_95: ':DP:', mlb_96: ':WP:', mlb_97: ':SA:', mlb_98: ':FE:', mlb_99: ':VS:', mlb_100: ':walk:', mlb_101: ':steal:',
    mlb_102: ':strikeout:', mlb_103: ':out:', mlb_104: ':error:', mlb_105: ':infield:', mlb_106: ':doublePlay:',
    mlb_107: ':hit:', mlb_108: ':pickoff:', mlb_109: ':homeRun:', mlb_110: ':luckyCharm:', mlb_111: ':run:',
    mlb_112: ':play:', mlb_113: ':liner:', mlb_114: ':wildPitch:', mlb_115: ':inning:', mlb_116: ':topInning:',
    mlb_117: ':bottomInning:', mlb_118: ':HR:', mlb_119: ':heHitThat:', mlb_120: ':heCaughtThat:', mlb_121: ':missedIt:',
    mlb_122: ':niceCatch:', mlb_123: ':walkOff:', mlb_124: ':triplePlay:', mlb_125: ':runnerOn1st:',
    mlb_126: ':runnerOn2nd:', mlb_127: ':runnerOn3rd:', mlb_128: ':runnersOn1st2nd:', mlb_129: ':runnersOn2nd3rd:',
    mlb_130: ':runnersOn1st3rd:', mlb_131: ':basesLoaded:',
};

/** True for :name: labels and the [Emoticon] fallback (as opposed to Unicode emoji) */
export function isLabel(shown) {
    return shown.startsWith(':') || shown === FALLBACK;
}

/** Readable form of one emote id */
export function emoteDisplay(id) {
    if (DEFAULT_EMOTES[id]) return DEFAULT_EMOTES[id];
    if (LCK_EMOTES[id]) return LCK_EMOTES[id];
    if (MLB_EMOTES[id]) return MLB_EMOTES[id];
    if (/^lck_\d+$/.test(id)) return ':LCK:';
    if (/^mlb_\d+$/.test(id)) return ':MLB:';
    if (/^d_\d+$/.test(id)) return FALLBACK;          // Built-in emote we have no name for
    if (/^[\w-]{2,40}$/.test(id)) return `:${id}:`;   // Channel emote: the id is its name
    return FALLBACK;
}

const MAGENTA = '\x1b[35m';
const RESET = '\x1b[0m';

/**
 * Color the :name: labels in text for the terminal.
 * @param {string} resume  ANSI codes to restore after each label (the surrounding color)
 */
export function highlightEmotes(text, emotes = [], resume = '') {
    let out = text;
    for (const label of new Set(emotes.filter(isLabel))) {
        out = out.split(label).join(`${MAGENTA}${label}${RESET}${resume}`);
    }
    return out;
}

/**
 * Replace {:id:} codes in a chat message.
 * @returns {{ text: string, emotes: string[] }} rendered text and the emote strings it contains
 */
export function renderEmotes(msg) {
    const emotes = [];
    let prevEnd = -1;
    let prevShown = '';
    const text = msg.replace(EMOTE_CODE, (code, id, offset) => {
        const shown = emoteDisplay(id);
        emotes.push(shown);
        // Keep back-to-back text labels apart (":clap: :clap:"); emoji can sit together
        const gap = offset === prevEnd && (isLabel(shown) || isLabel(prevShown)) ? ' ' : '';
        prevEnd = offset + code.length;
        prevShown = shown;
        return gap + shown;
    });
    return { text, emotes };
}
