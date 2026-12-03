import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
    ROUND_COMPLETED_TYPE,
    PARENT_ORIGINS,
    newRoundId,
    isEmbedded,
    reportRoundCompleted
} from '../js/shared/arena-bridge.js';
import { crosswordGameMixin } from '../js/features/games/crossword-game.js';

// A framed window whose parent records postMessage calls.
function framedWindow() {
    const sent = [];
    const parent = { postMessage: (message, origin) => sent.push({ message, origin }) };
    const win = { parent };
    return { win, sent };
}

describe('arena bridge', () => {
    test('round ids are unique and name the game', () => {
        const a = newRoundId('wordle');
        const b = newRoundId('wordle');
        assert.match(a, /^wordle:/);
        assert.notEqual(a, b);
    });

    test('a top-level window is not embedded and sends nothing', () => {
        const win = {};
        win.parent = win;
        assert.equal(isEmbedded(win), false);
        assert.equal(reportRoundCompleted({ game: 'memory', roundId: 'memory:x', score: 90 }, win), false);
    });

    test('posts the e3dady contract to each allowed parent origin only', () => {
        const { win, sent } = framedWindow();
        assert.equal(reportRoundCompleted({ game: 'reverse', roundId: 'reverse:1', score: 70 }, win), true);
        assert.deepEqual(sent.map(s => s.origin), PARENT_ORIGINS);
        assert.ok(!sent.some(s => s.origin === '*'), 'never broadcast to any origin');
        for (const { message } of sent) {
            assert.deepEqual(message, {
                type: ROUND_COMPLETED_TYPE,
                correct: true,
                roundId: 'reverse:1',
                game: 'reverse',
                score: 70
            });
        }
    });

    test('nothing is sent without a round id', () => {
        const { win, sent } = framedWindow();
        assert.equal(reportRoundCompleted({ game: 'wordle', roundId: undefined }, win), false);
        assert.equal(sent.length, 0);
    });
});

describe('crossword board completion', () => {
    const originalWindow = globalThis.window;
    afterEach(() => { globalThis.window = originalWindow; });

    function board(solvedKeys, revealedAny = false) {
        return {
            ...crosswordGameMixin,
            crosswordGameState: {
                roundId: 'crossword:1',
                revealedAny,
                entries: [
                    { cells: [{ row: 0, col: 0 }, { row: 0, col: 1 }] },
                    { cells: [{ row: 0, col: 0 }, { row: 1, col: 0 }] }
                ],
                crosswordSolved: new Map(solvedKeys.map(k => [k, 'x']))
            }
        };
    }

    test('reports only once every cell is solved', () => {
        const { win, sent } = framedWindow();
        globalThis.window = win;
        assert.equal(board(['0:0', '0:1']).reportCrosswordBoardIfComplete(), false);
        assert.equal(sent.length, 0);
        assert.equal(board(['0:0', '0:1', '1:0']).reportCrosswordBoardIfComplete(), true);
        assert.equal(sent[0].message.game, 'crossword');
    });

    test('a board with a revealed word earns nothing', () => {
        const { win, sent } = framedWindow();
        globalThis.window = win;
        assert.equal(board(['0:0', '0:1', '1:0'], true).reportCrosswordBoardIfComplete(), false);
        assert.equal(sent.length, 0);
    });
});
