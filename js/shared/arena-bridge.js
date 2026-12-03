// Reports completed rounds to an app that embeds VerseUp Arena (e3dady), so
// it can award XP. Contract, as e3dady's games page expects it:
//   { type: 'verse-up-arena:round-completed', correct: true, roundId, game, score }
// e3dady checks the sender origin and the iframe, and rewards each roundId
// once, so a round reported twice (e.g. "check" pressed again) counts once.

export const ROUND_COMPLETED_TYPE = 'verse-up-arena:round-completed';

// Only apps allowed to frame us (see frame-ancestors in vercel.json) can
// receive the message: postMessage drops it for any other parent origin.
export const PARENT_ORIGINS = [
    'https://e3dady-ccen.vercel.app',
    'http://localhost:3000'
];

export function newRoundId(game) {
    const random = Math.random().toString(36).slice(2, 10);
    return `${game}:${Date.now().toString(36)}-${random}`;
}

export function isEmbedded(win = globalThis.window) {
    try {
        return !!win && win.parent && win.parent !== win;
    } catch (e) {
        return true; // cross-origin parent access can throw; that still means framed
    }
}

export function reportRoundCompleted({ game, roundId, score }, win = globalThis.window) {
    if (!roundId || !isEmbedded(win)) return false;
    const message = {
        type: ROUND_COMPLETED_TYPE,
        correct: true,
        roundId,
        game,
        score: typeof score === 'number' ? score : null
    };
    for (const origin of PARENT_ORIGINS) {
        try {
            win.parent.postMessage(message, origin);
        } catch (e) { /* a mismatched origin is dropped silently, never thrown */ }
    }
    return true;
}
