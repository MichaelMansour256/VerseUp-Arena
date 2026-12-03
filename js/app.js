// VerseUp Arena — application shell. Owns the shared app state, the page
// dispatcher (one HTML page per feature, selected via <body data-page>), the
// verse browser, and composition of the shared + feature mixins. Shared
// UI concerns live in js/shared/, features in js/features/.
import { attachSwipeGrading } from './features/games/game-utils.js';
import { navbarMixin } from './shared/navbar.js';
import { themeMixin } from './shared/theme.js';
import { navigationMixin } from './shared/navigation.js';
import { messagesMixin } from './shared/messages.js';

// Each page loads only its own feature module; home loads none. Started at
// module evaluation so the download runs in parallel with HTML parsing.
const PAGE_FEATURES = {
    quote: () => import('./features/quote/quote-feature.js').then(m => m.quoteFeatureMixin),
    memory: () => import('./features/games/memory-game.js').then(m => m.memoryGameMixin),
    reverse: () => import('./features/games/reverse-game.js').then(m => m.reverseGameMixin),
    scramble: () => import('./features/games/scramble-game.js').then(m => m.scrambleGameMixin),
    whoami: () => import('./features/games/whoami-game.js').then(m => m.whoamiGameMixin),
    wordle: () => import('./features/games/wordle-game.js').then(m => m.wordleGameMixin),
    emojiverse: () => import('./features/games/emojiverse-game.js').then(m => m.emojiverseGameMixin),
    crossword: () => import('./features/games/crossword-game.js').then(m => m.crosswordGameMixin)
};
const currentPage = (document.body && document.body.dataset.page) || 'home';
const pageFeatureReady = PAGE_FEATURES[currentPage]
    ? PAGE_FEATURES[currentPage]().catch(error => {
        console.error('VerseUp: failed to load page feature:', error);
        return null;
    })
    : Promise.resolve(null);

class BibleQuoteGenerator {
    constructor() {
        // The quote canvas only exists on the quote page now. Guard against
        // pages that don't contain it so the constructor never throws.
        this.canvas = document.getElementById('quote-canvas');
        this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
        this.bibleData = null;
        this.bibleDataReady = false;
        this.currentBook = null;
        this.currentChapter = null;
        this.currentVerse = null;
        this.searchTimeout = null;
        this.searchResults = [];
        this.searchActiveIndex = -1;
        this.logoImage = new Image();
        this.logoLoaded = false;

        this.selectedBg = 'gradient1';
        this.selectedText = 'white';
        this.selectedFont = 'aref-ruqaa';
        this.gameState = {
            verse: null,
            maskedText: '',
            hiddenIndices: [],
            hiddenWords: [],
            lastScore: 0
        };
        this.activeView = 'quote';
        this.gameTimer = null;
        this.gameStartTime = null;
        this.gameElapsedSeconds = 0;
        this.gameDifficulty = 'medium';
        this.gameStateKey = 'bible-game-state';
        this.gameDifficultyKey = 'bible-game-difficulty';
        this.pendingGameRestore = null;
        this.gameVersePool = [];
        this.reverseGameTimer = null;
        this.reverseGameStartTime = null;
        this.reverseGameState = {
            term: null,
            clue: '',
            category: '',
            difficulty: 'medium',
            lastScore: 0
        };
        this.reverseGameStateKey = 'bible-reverse-game-state';
        this.reverseGameCategoryKey = 'bible-reverse-game-category';
        this.reverseGameDifficultyKey = 'bible-reverse-game-difficulty';
        // Pools come from the feature mixin loaded for this page (only one is).
        this.reverseGamePool = this.callFeature('createReverseGamePool') || this.callFeature('createScrambleGamePool');
        this.scrambleGameTimer = null;
        this.scrambleGameStartTime = null;
        this.scrambleGameState = {
            term: null,
            clue: '',
            category: '',
            difficulty: 'medium',
            lastScore: 0
        };
        this.scrambleGameStateKey = 'bible-scramble-game-state';
        this.scrambleGameCategoryKey = 'bible-scramble-game-category';
        this.scrambleGameDifficultyKey = 'bible-scramble-game-difficulty';
        this.scrambleGamePool = this.reverseGamePool;
        this.termGameUsedTerms = new Set();
        this.whoamiGameState = {
            person: null,
            category: '',
            difficulty: 'medium',
            revealed: false,
            graded: false,
            seenCount: 0,
            knewCount: 0,
            didntCount: 0
        };
        this.whoamiGameDifficultyKey = 'bible-whoami-game-difficulty';
        this.whoamiGamePool = this.callFeature('createWhoamiGamePool');
        this.whoamiUsedPersons = new Set();
        this.wordleGameTimer = null;
        this.wordleGameStartTime = null;
        this.wordleGameState = {
            target: null,
            targetLetters: [],
            displayLetters: [],
            length: 5,
            category: 'random',
            displayCategory: '',
            rows: [],
            current: [],
            finished: null,
            lastScore: 0
        };
        this.wordleGameStateKey = 'bible-wordle-game-state';
        this.wordleGameCategoryKey = 'bible-wordle-game-category';
        this.wordleGameLengthKey = 'bible-wordle-game-length';
        this.wordleGamePool = this.callFeature('createWordlePool');
        this.wordleUsedWords = new Set();
        this.emojiverseGameState = {
            card: null,
            category: '',
            difficulty: 'medium',
            revealed: false,
            graded: false,
            seenCount: 0,
            knewCount: 0,
            didntCount: 0
        };
        this.emojiverseGameDifficultyKey = 'bible-emojiverse-game-difficulty';
        this.emojiverseGamePool = this.callFeature('createEmojiverseGamePool');
        this.emojiverseUsedCards = new Set();
        this.crosswordGameState = {
            entries: [],
            current: null,
            currentIndex: 0,
            guess: '',
            revealed: false,
            score: 0,
            totalRounds: 1,
            status: '',
            difficulty: 'medium',
            puzzle: null,
            selectedCell: null,
            puzzleTitle: '',
            crosswordSolved: new Map()
        };
        this.crosswordDifficultyKey = 'bible-crossword-difficulty';

        this.logoImage.onload = () => { this.logoLoaded = true; };
        // Resolve from this module, not the page: pages live under /pages/ and a
        // page-relative path 404s there, silently dropping the logo overlay.
        this.logoImage.src = new URL('../assets/icons/logo.svg', import.meta.url).href;

        // Each page sets <body data-page="..."> so this shared app only wires
        // and initializes the feature rendered on the current page.
        this.page = (document.body && document.body.dataset.page) || 'home';

        // Set up the splash first so it can never be blocked by an init error.
        this.setupSplash();

        // Initialise the page feature; any error here must not freeze the app.
        try {
            this.setupNavbar();
            this.initializePage();
            this.setupThemeToggle();
        } catch (error) {
            console.error('VerseUp initialisation error:', error);
        }
    }

    // Calls a feature-mixin method if this page loaded that feature.
    callFeature(name) {
        return typeof this[name] === 'function' ? this[name]() : null;
    }

    // Lazy-loads the full Arabic Bible dataset the first time a view that needs
    // it (quote / memory game) is opened. Reverse, scrambled and "Who am I?"
    // games use their own bundled pools and never trigger this fetch.
    async ensureBibleDataLoaded() {
        if (this.bibleData) return this.bibleData;

        this.bibleData = await bibleAPI.loadBibleData(() => this.ensureBibleDataLoaded());
        if (this.bibleData && !this.bibleDataReady) {
            // Only populate the controls that actually exist on this page.
            if (document.getElementById('book-select')) this.populateBookSelect();
            if (document.getElementById('game-book-select')) this.populateGameBookSelect();
            if (typeof this.buildGameVersePool === 'function') this.buildGameVersePool();
            if (typeof this.restorePendingGameState === 'function' && document.getElementById('game-verse-display')) {
                this.restorePendingGameState();
            }
            // Once the full Bible is available the memory game can resolve the
            // next verse for its button (a restored round may need re-preview).
            if (typeof this.updateNextVersePreview === 'function' && document.getElementById('game-next-reference')) {
                this.updateNextVersePreview();
            }
            this.bibleDataReady = true;
        }
        return this.bibleData;
    }


    // Shows the branded splash screen on first open and fades it out once the
    // page has finished loading (or after a short safety timeout).
    setupSplash() {
        const splash = document.getElementById('splash');
        if (!splash) return;

        // The splash is a first-launch intro, not a per-page toll: later pages
        // in the same visit hide it before paint (see the <head> script).
        try { sessionStorage.setItem('verseup-splash-seen', '1'); } catch (e) { /* storage blocked */ }
        if (document.documentElement.classList.contains('splash-seen')) {
            splash.remove();
            return;
        }

        const startedAt = Date.now();
        const MIN_DISPLAY = 800; // keep the splash visible briefly for the branded intro

        const hideSplash = () => {
            const delay = Math.max(0, MIN_DISPLAY - (Date.now() - startedAt));
            const finalHide = () => {
                splash.classList.add('splash-hidden');
                setTimeout(() => {
                    if (splash.parentNode) splash.parentNode.removeChild(splash);
                }, 400);
            };

            if (delay > 0) {
                setTimeout(finalHide, delay);
            } else {
                finalHide();
            }
        };

        if (document.readyState === 'complete' || document.readyState === 'interactive') {
            hideSplash();
        } else {
            window.addEventListener('load', hideSplash, { once: true });
            window.addEventListener('pageshow', hideSplash, { once: true });
            setTimeout(hideSplash, 1800); // guaranteed safety fallback
        }
    }

    // Wire up only the controls present on the current page, based on
    // <body data-page="..."> set on each separate HTML page.
    initializePage() {
        switch (this.page) {
            case 'quote':
                this.wireQuoteControls();
                this.setupSearchFunctionality();
                this.setupColorCombinations();
                this.setupFontSelection();
                this.setupVerseTextSelection();
                this.initializeCanvas();
                this.ensureBibleDataLoaded();
                break;
            case 'memory':
                this.wireMemorizeControls();
                this.loadGamePreferences();
                this.ensureBibleDataLoaded();
                break;
            case 'reverse':
                this.wireReverseControls();
                this.loadReverseGamePreferences();
                // First word is ready immediately — no start button needed.
                this.startReverseGame();
                break;
            case 'scramble':
                this.wireScrambleControls();
                this.loadScrambleGamePreferences();
                // First word is ready immediately — no start button needed.
                this.startScrambleGame();
                break;
            case 'whoami':
                this.wireWhoamiControls();
                this.loadWhoamiGamePreferences();
                // First card is ready immediately — no start button needed.
                this.startWhoamiGame();
                break;
            case 'wordle':
                this.wireWordleControls();
                this.warmWordleDictionary();
                this.loadWordleGamePreferences();
                // Fresh visitors get a word immediately; returning players
                // resume the round saved from their last visit.
                if (!this.wordleGameState.target) this.startWordleGame();
                break;
            case 'emojiverse':
                this.wireEmojiverseControls();
                this.loadEmojiverseGamePreferences();
                // First card is ready immediately — no start button needed.
                this.startEmojiverseGame();
                break;
            case 'crossword':
                this.wireCrosswordControls();
                this.loadCrosswordGamePreferences();
                this.loadCrosswordDictionaryEntries();
                break;
            default:
                // 'home' needs no feature wiring: its launcher cards are plain
                // <a href> links to the feature pages.
                break;
        }
    }

    wireQuoteControls() {
        const generateBtn = document.getElementById('generate-btn');
        const downloadBtn = document.getElementById('download-btn');
        const loadVerseBtn = document.getElementById('load-verse-btn');
        const bookSelect = document.getElementById('book-select');
        const chapterSelect = document.getElementById('chapter-select');
        const verseSelect = document.getElementById('verse-select');
        const quotePrevBtn = document.getElementById('quote-prev-btn');
        const quoteNextBtn = document.getElementById('quote-next-btn');

        if (generateBtn) generateBtn.addEventListener('click', () => this.generateImage());
        if (downloadBtn) downloadBtn.addEventListener('click', () => this.downloadImage());
        if (loadVerseBtn) loadVerseBtn.addEventListener('click', () => this.loadSelectedVerse());
        if (bookSelect) bookSelect.addEventListener('change', () => this.onBookChange());
        if (chapterSelect) chapterSelect.addEventListener('change', () => this.onChapterChange());
        if (verseSelect) verseSelect.addEventListener('change', () => this.onVerseChange());
        if (typeof this.setupMultiVerseSelection === 'function') this.setupMultiVerseSelection();
        if (quotePrevBtn) quotePrevBtn.addEventListener('click', () => this.loadAdjacentQuoteVerse(-1));
        if (quoteNextBtn) quoteNextBtn.addEventListener('click', () => this.loadAdjacentQuoteVerse(1));

        const searchInput = document.getElementById('verse-search');
        if (searchInput) searchInput.value = '';
        const searchResults = document.getElementById('search-results');
        if (searchResults) {
            searchResults.innerHTML = '';
            searchResults.style.display = 'none';
        }
    }

    wireMemorizeControls() {
        const gameBookSelect = document.getElementById('game-book-select');
        const gameChapterSelect = document.getElementById('game-chapter-select');
        const gameVerseSelect = document.getElementById('game-verse-select');
        const gameStartBtn = document.getElementById('game-start-btn');
        const gameSpecificBtn = document.getElementById('game-specific-btn');
        const gameCheckBtn = document.getElementById('game-check-btn');
        const gameRevealBtn = document.getElementById('game-reveal-btn');
        const gameNextBtn = document.getElementById('game-next-btn');
        const gameVerseDisplay = document.getElementById('game-verse-display');
        const gameDifficultySelect = document.getElementById('game-difficulty-select');

        if (gameSpecificBtn) gameSpecificBtn.disabled = true;
        if (gameNextBtn) gameNextBtn.disabled = true;

        if (gameStartBtn) gameStartBtn.addEventListener('click', () => this.startMemorizeGame());
        if (gameSpecificBtn) gameSpecificBtn.addEventListener('click', () => this.startMemorizeGameFromSelection());
        if (gameNextBtn) gameNextBtn.addEventListener('click', () => this.startNextMemorizeGame());
        if (gameCheckBtn) gameCheckBtn.addEventListener('click', () => this.checkMemorizeGameAnswer());
        if (gameRevealBtn) gameRevealBtn.addEventListener('click', () => this.revealMemorizeGameAnswer());
        if (gameVerseDisplay) gameVerseDisplay.addEventListener('input', () => {
            if (gameCheckBtn) gameCheckBtn.disabled = !this.gameState.verse || !this.areGameAnswersFilled();
        });
        // Word-bank chips: tap a word to fill the first empty blank.
        const gameWordChips = document.getElementById('game-word-chips');
        if (gameWordChips) gameWordChips.addEventListener('click', (event) => {
            const chip = event.target.closest('.memory-chip');
            if (!chip) return;
            if (this.fillGameBlankFromChip(chip.textContent)) this.syncMemoryChipStates();
        });
        if (gameDifficultySelect) gameDifficultySelect.addEventListener('change', () => {
            this.gameDifficulty = gameDifficultySelect.value;
            this.persistGamePreferences();
            this.refreshGamePreviewForCurrentVerse();
        });
        if (gameBookSelect) gameBookSelect.addEventListener('change', () => this.onGameBookChange());
        if (gameChapterSelect) gameChapterSelect.addEventListener('change', () => this.onGameChapterChange());
        if (gameVerseSelect) gameVerseSelect.addEventListener('change', () => this.onGameVerseChange());
    }

    wireReverseControls() {
        const reverseNextBtn = document.getElementById('reverse-next-btn');
        const reverseCheckBtn = document.getElementById('reverse-check-btn');
        const reverseRevealBtn = document.getElementById('reverse-reveal-btn');
        const reverseAnswer = document.getElementById('reverse-game-answer');
        const reverseCategorySelect = document.getElementById('reverse-category-select');
        const reverseDifficultySelect = document.getElementById('reverse-difficulty-select');

        if (reverseNextBtn) reverseNextBtn.disabled = true;
        if (reverseCheckBtn) reverseCheckBtn.disabled = true;

        if (reverseNextBtn) reverseNextBtn.addEventListener('click', () => this.startReverseGame());
        if (reverseCheckBtn) reverseCheckBtn.addEventListener('click', () => this.checkReverseGameAnswer());
        if (reverseRevealBtn) reverseRevealBtn.addEventListener('click', () => this.revealReverseGameAnswer());
        if (reverseAnswer) reverseAnswer.addEventListener('input', () => {
            if (reverseCheckBtn) reverseCheckBtn.disabled = !this.reverseGameState.term || reverseAnswer.value.trim().length === 0;
            // Live auto-check: the moment the typed answer matches, jump ahead.
            if (this.reverseGameState.term && reverseAnswer.value.trim()) this.maybeAutoCheckReverseAnswer();
        });
        if (reverseAnswer) reverseAnswer.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && reverseCheckBtn && !reverseCheckBtn.disabled) this.checkReverseGameAnswer();
        });
        if (reverseCategorySelect) reverseCategorySelect.addEventListener('change', () => {
            this.reverseGameState.category = reverseCategorySelect.value;
            this.persistReverseGamePreferences();
        });
        if (reverseDifficultySelect) reverseDifficultySelect.addEventListener('change', () => {
            this.reverseGameState.difficulty = reverseDifficultySelect.value;
            this.persistReverseGamePreferences();
        });
    }

    wireScrambleControls() {
        const scrambleNextBtn = document.getElementById('scramble-next-btn');
        const scrambleCheckBtn = document.getElementById('scramble-check-btn');
        const scrambleRevealBtn = document.getElementById('scramble-reveal-btn');
        const scrambleAnswer = document.getElementById('scramble-game-answer');
        const scrambleCategorySelect = document.getElementById('scramble-category-select');
        const scrambleDifficultySelect = document.getElementById('scramble-difficulty-select');

        if (scrambleNextBtn) scrambleNextBtn.disabled = true;
        if (scrambleCheckBtn) scrambleCheckBtn.disabled = true;

        if (scrambleNextBtn) scrambleNextBtn.addEventListener('click', () => this.startScrambleGame());
        if (scrambleCheckBtn) scrambleCheckBtn.addEventListener('click', () => this.checkScrambleGameAnswer());
        if (scrambleRevealBtn) scrambleRevealBtn.addEventListener('click', () => this.revealScrambleGameAnswer());
        if (scrambleAnswer) scrambleAnswer.addEventListener('input', () => {
            if (scrambleCheckBtn) scrambleCheckBtn.disabled = !this.scrambleGameState.term || scrambleAnswer.value.trim().length === 0;
            this.syncScrambleTileStates();
            // Live auto-check: the moment the answer matches, jump ahead.
            if (this.scrambleGameState.term && scrambleAnswer.value.trim()) this.maybeAutoCheckScrambleAnswer();
        });
        if (scrambleAnswer) scrambleAnswer.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && scrambleCheckBtn && !scrambleCheckBtn.disabled) this.checkScrambleGameAnswer();
        });
        // Tap-to-build letter tiles (no OS keyboard needed on phones).
        const scrambleTiles = document.getElementById('scramble-tiles');
        if (scrambleTiles) scrambleTiles.addEventListener('click', (event) => {
            const tileEl = event.target.closest('.scramble-tile');
            if (tileEl) this.handleScrambleTileClick(tileEl);
        });
        const scrambleBackspace = document.getElementById('scramble-backspace');
        if (scrambleBackspace) scrambleBackspace.addEventListener('click', () => this.scrambleBackspace());
        if (scrambleCategorySelect) scrambleCategorySelect.addEventListener('change', () => {
            this.scrambleGameState.category = scrambleCategorySelect.value;
            this.persistScrambleGamePreferences();
        });
        if (scrambleDifficultySelect) scrambleDifficultySelect.addEventListener('change', () => {
            this.scrambleGameState.difficulty = scrambleDifficultySelect.value;
            this.persistScrambleGamePreferences();
        });
    }

    wireWordleControls() {
        const wordleNextBtn = document.getElementById('wordle-next-btn');
        const wordleRevealBtn = document.getElementById('wordle-reveal-btn');
        const wordleCategorySelect = document.getElementById('wordle-category-select');
        const wordleLengthSelect = document.getElementById('wordle-length-select');

        if (wordleNextBtn) wordleNextBtn.disabled = true;
        if (wordleRevealBtn) wordleRevealBtn.disabled = true;

        if (wordleNextBtn) wordleNextBtn.addEventListener('click', () => this.startWordleGame());
        if (wordleRevealBtn) wordleRevealBtn.addEventListener('click', () => this.revealWordleAnswer());
        // In-board replay: one tap right where the round just ended.
        const wordleAgainBtn = document.getElementById('wordle-again-btn');
        if (wordleAgainBtn) wordleAgainBtn.addEventListener('click', () => this.startWordleGame());

        if (wordleCategorySelect) wordleCategorySelect.addEventListener('change', () => {
            this.wordleGameState.category = wordleCategorySelect.value;
            this.persistWordleGamePreferences();
        });
        if (wordleLengthSelect) wordleLengthSelect.addEventListener('change', () => {
            this.wordleGameState.length = parseInt(wordleLengthSelect.value, 10) || 5;
            this.persistWordleGamePreferences();
            // A different word length starts a fresh round immediately.
            this.startWordleGame();
        });

        this.buildWordleKeyboard();

        // Physical keyboard support: Arabic-layout letters, Enter, Backspace.
        // Skips keystrokes while a form control has focus, and lets buttons
        // keep their native Enter/Space activation.
        if (!this.wordleKeyHandler) {
            this.wordleKeyHandler = (event) => {
                const active = document.activeElement;
                const tag = active ? active.tagName : '';
                if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
                if (tag === 'BUTTON' && (event.key === 'Enter' || event.key === ' ')) return;
                this.handleWordleKey(event.key);
            };
            document.addEventListener('keydown', this.wordleKeyHandler);
        }
    }

    wireWhoamiControls() {
        const whoamiNextBtn = document.getElementById('whoami-next-btn');
        const whoamiFlipCard = document.getElementById('whoami-flip-card');
        const whoamiDifficultySelect = document.getElementById('whoami-difficulty-select');
        const whoamiKnewBtn = document.getElementById('whoami-knew-btn');
        const whoamiDidntBtn = document.getElementById('whoami-didnt-btn');

        if (whoamiNextBtn) whoamiNextBtn.addEventListener('click', () => this.nextWhoamiCard());
        if (whoamiFlipCard) {
            whoamiFlipCard.addEventListener('click', () => this.flipWhoamiCard());
            whoamiFlipCard.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    this.flipWhoamiCard();
                }
            });
            // Phone gesture (RTL): swipe left = knew it, swipe right = didn't.
            attachSwipeGrading(whoamiFlipCard, {
                onSwipeLeft: () => this.gradeWhoamiCard(true),
                onSwipeRight: () => this.gradeWhoamiCard(false)
            });
        }
        if (whoamiKnewBtn) whoamiKnewBtn.addEventListener('click', () => this.gradeWhoamiCard(true));
        if (whoamiDidntBtn) whoamiDidntBtn.addEventListener('click', () => this.gradeWhoamiCard(false));
        if (whoamiDifficultySelect) whoamiDifficultySelect.addEventListener('change', () => {
            this.whoamiGameState.difficulty = whoamiDifficultySelect.value;
            this.persistWhoamiGamePreferences();
            // Restart cleanly when switching levels (score is per-level) and
            // show the first card of the new level right away.
            this.startWhoamiGame();
        });
    }

    // EmojiVerse (إيموجي آية) — emoji flash-card game controls.
    wireEmojiverseControls() {
        const nextBtn = document.getElementById('emojiverse-next-btn');
        const flipCard = document.getElementById('emojiverse-flip-card');
        const difficultySelect = document.getElementById('emojiverse-difficulty-select');
        const knewBtn = document.getElementById('emojiverse-knew-btn');
        const didntBtn = document.getElementById('emojiverse-didnt-btn');

        if (nextBtn) nextBtn.addEventListener('click', () => this.nextEmojiverseCard());
        if (flipCard) {
            flipCard.addEventListener('click', () => this.flipEmojiverseCard());
            flipCard.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    this.flipEmojiverseCard();
                }
            });
            // Phone gesture (RTL): swipe left = knew it, swipe right = didn't.
            attachSwipeGrading(flipCard, {
                onSwipeLeft: () => this.gradeEmojiverseCard(true),
                onSwipeRight: () => this.gradeEmojiverseCard(false)
            });
        }
        if (knewBtn) knewBtn.addEventListener('click', () => this.gradeEmojiverseCard(true));
        if (didntBtn) didntBtn.addEventListener('click', () => this.gradeEmojiverseCard(false));
        if (difficultySelect) difficultySelect.addEventListener('change', () => {
            this.emojiverseGameState.difficulty = difficultySelect.value;
            this.persistEmojiverseGamePreferences();
            // Restart cleanly when switching levels (score is per-level) and
            // show the first card of the new level right away.
            this.startEmojiverseGame();
        });
    }

    wireCrosswordControls() {
        const nextBtn = document.getElementById('crossword-next-btn');
        const checkBtn = document.getElementById('crossword-check-btn');
        const revealBtn = document.getElementById('crossword-reveal-btn');
        const answerInput = document.getElementById('crossword-answer');
        const difficultySelect = document.getElementById('crossword-difficulty-select');

        // "New Board" loads a whole fresh puzzle, not just the next clue —
        // switching clues is already possible by clicking a clue or a cell.
        if (nextBtn) nextBtn.addEventListener('click', () => this.startNewCrosswordBoard());
        if (checkBtn) checkBtn.addEventListener('click', () => this.checkCrosswordAnswer());
        if (revealBtn) revealBtn.addEventListener('click', () => this.revealCrosswordAnswer());
        if (answerInput) {
            answerInput.addEventListener('keydown', (event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    this.checkCrosswordAnswer();
                }
            });
            answerInput.addEventListener('input', () => {
                const active = this.crosswordGameState.current || (this.crosswordGameState.entries || [])[0];
                if (active && active.answer) {
                    answerInput.value = answerInput.value.slice(0, active.answer.length);
                }
                this.crosswordGameState.guess = answerInput.value;
                this.updateCrosswordTypedLetters();
            });
        }
        if (difficultySelect) {
            difficultySelect.addEventListener('change', () => {
                this.crosswordGameState.difficulty = difficultySelect.value;
                localStorage.setItem(this.crosswordDifficultyKey, difficultySelect.value);
                // Rebuild the whole board for the selected difficulty level.
                this.startNewCrosswordBoard();
            });
        }
    }

    loadCrosswordGamePreferences() {
        const saved = localStorage.getItem(this.crosswordDifficultyKey);
        if (!saved) return;
        const select = document.getElementById('crossword-difficulty-select');
        // Only apply saved values that still exist as dropdown options so a
        // stale localStorage entry can never leave the dropdown blank.
        if (select && Array.from(select.options).some(option => option.value === saved)) {
            select.value = saved;
            this.crosswordGameState.difficulty = saved;
        }
    }


    getGameVersePool() {
        const verses = [];

        if (this.currentVerse && this.currentVerse.text && this.currentVerse.reference) {
            verses.push({
                bookId: this.currentVerse.bookId || this.currentVerse.book || this.currentVerse.book_ar,
                bookName: this.currentVerse.bookName || this.currentVerse.book_ar || this.currentVerse.book || this.currentVerse.reference,
                chapter: parseInt(this.currentVerse.chapter),
                verse: parseInt(this.currentVerse.verse),
                text: this.currentVerse.text,
                reference: this.currentVerse.reference
            });
        }

        if (this.gameVersePool.length > 0) {
            verses.push(...this.gameVersePool);
        } else if (this.bibleData) {
            verses.push(...this.buildGameVersePool());
        }

        return verses;
    }

    populateBookSelect() {
        const bookSelect = document.getElementById('book-select');
        const books = bibleAPI.getAllBooks(this.bibleData);

        const canonicalOrder = [
            'تكوين', 'خروج', 'لاويين', 'عدد', 'تثنية',
            'يشوع', 'القضاة', 'راعوث', '1 صموئيل', '2 صموئيل',
            '1 الملوك', '2 الملوك', '1 أخبار الأيام', '2 أخبار الأيام',
            'عزرا', 'نحميا', 'أستير', 'أيوب', 'المزامير', 'الأمثال',
            'الجامعة', 'نشيد الأنشاد', 'إشعياء', 'إرميا', 'مراثي إرميا',
            'حزقيال', 'دانيال', 'هوشع', 'يوئيل', 'عاموس', 'عوبديا',
            'يونان', 'ميخا', 'ناحوم', 'حبقوق', 'صفنيا', 'حجي', 'زكريا',
            'ملاخي', 'متى', 'مرقس', 'لوقا', 'يوحنا', 'أعمال الرسل',
            'رومية', '1 كورنثوس', '2 كورنثوس', 'غلاطية',
            'أفسس', 'فيليبي', 'كولوسي', '1 تسالونيكي', '2 تسالونيكي',
            '1 تيموثاوس', '2 تيموثاوس', 'تيطس', 'فليمون',
            'عبرانيين', 'يعقوب', '1 بطرس', '2 بطرس', '1 يوحنا',
            '2 يوحنا', '3 يوحنا', 'يهوذا', 'الرؤيا'
        ];

        books.sort((a, b) => {
            const aIndex = canonicalOrder.indexOf(a.name);
            const bIndex = canonicalOrder.indexOf(b.name);
            if (aIndex === -1 && bIndex === -1) return a.name.localeCompare(b.name, 'ar');
            if (aIndex === -1) return 1;
            if (bIndex === -1) return -1;
            return aIndex - bIndex;
        });

        books.forEach(book => {
            const option = document.createElement('option');
            option.value = book.id;
            option.textContent = book.name;
            bookSelect.appendChild(option);
        });
    }

    onBookChange() {
        const bookSelect = document.getElementById('book-select');
        const chapterSelect = document.getElementById('chapter-select');
        const verseSelect = document.getElementById('verse-select');
        const loadVerseBtn = document.getElementById('load-verse-btn');

        chapterSelect.innerHTML = '<option value="">-- اختر إصحاح --</option>';
        verseSelect.innerHTML = '<option value="">-- اختر آية --</option>';
        chapterSelect.disabled = true;
        verseSelect.disabled = true;
        loadVerseBtn.disabled = true;
        if (typeof this.resetVerseRangeControls === 'function') this.resetVerseRangeControls();

        const selectedBookId = bookSelect.value;
        if (!selectedBookId || !this.bibleData) return;

        const book = bibleAPI.getBookByName(this.bibleData, selectedBookId);
        if (!book) return;

        const chapters = bibleAPI.getChaptersForBook(this.bibleData, selectedBookId);
        chapters.forEach(chapter => {
            const option = document.createElement('option');
            option.value = chapter.number;
            option.textContent = `الإصحاح ${chapter.number}`;
            chapterSelect.appendChild(option);
        });

        chapterSelect.disabled = false;
    }

    onChapterChange() {
        const bookSelect = document.getElementById('book-select');
        const chapterSelect = document.getElementById('chapter-select');
        const verseSelect = document.getElementById('verse-select');
        const loadVerseBtn = document.getElementById('load-verse-btn');

        verseSelect.innerHTML = '<option value="">-- اختر آية --</option>';
        verseSelect.disabled = true;
        loadVerseBtn.disabled = true;
        if (typeof this.resetVerseRangeControls === 'function') this.resetVerseRangeControls();

        const selectedBookId = bookSelect.value;
        const selectedChapter = chapterSelect.value;
        if (!selectedBookId || !selectedChapter || !this.bibleData) return;

        const chapters = bibleAPI.getChaptersForBook(this.bibleData, selectedBookId);
        const chapterData = chapters.find(ch => ch.number === parseInt(selectedChapter));

        if (chapterData && chapterData.verses) {
            Object.keys(chapterData.verses)
                .map(v => parseInt(v))
                .filter(v => !isNaN(v))
                .sort((a, b) => a - b)
                .forEach(verseNum => {
                    const option = document.createElement('option');
                    option.value = verseNum;
                    option.textContent = `الآية ${verseNum}`;
                    verseSelect.appendChild(option);
                });
        }

        verseSelect.disabled = false;
        if (typeof this.populateVerseRangeControls === 'function') {
            this.populateVerseRangeControls(bookSelect.value, chapterSelect.value);
        }
    }

    onVerseChange() {
        const bookSelect = document.getElementById('book-select');
        const chapterSelect = document.getElementById('chapter-select');
        const verseSelect = document.getElementById('verse-select');
        const loadVerseBtn = document.getElementById('load-verse-btn');
        if (typeof this.isMultiVerseMode === 'function' && this.isMultiVerseMode()) {
            loadVerseBtn.disabled = !(typeof this.getSelectedVerseRange === 'function' && this.getSelectedVerseRange());
            return;
        }
        loadVerseBtn.disabled = !(bookSelect.value && chapterSelect.value && verseSelect.value);
    }

    isMultiVerseMode() {
        const toggle = document.getElementById('multi-verse-toggle');
        return !!(toggle && toggle.checked);
    }

    getSelectedVerseRange() {
        const bookSelect = document.getElementById('book-select');
        const chapterSelect = document.getElementById('chapter-select');
        const startSelect = document.getElementById('verse-start');
        const endSelect = document.getElementById('verse-end');
        if (!bookSelect || !chapterSelect || !startSelect || !endSelect) return null;
        if (!bookSelect.value || !chapterSelect.value || !startSelect.value || !endSelect.value) return null;
        const start = parseInt(startSelect.value, 10);
        const end = parseInt(endSelect.value, 10);
        if (isNaN(start) || isNaN(end)) return null;
        const range = start <= end ? [start, end] : [end, start];
        return { bookId: bookSelect.value, chapter: chapterSelect.value, startVerse: range[0], endVerse: range[1] };
    }

    resetVerseRangeControls() {
        const startSelect = document.getElementById('verse-start');
        const endSelect = document.getElementById('verse-end');
        const preview = document.getElementById('verse-range-preview');
        const loadVerseBtn = document.getElementById('load-verse-btn');
        if (startSelect) {
            startSelect.innerHTML = '<option value="">-- اختر آية --</option>';
            startSelect.disabled = true;
        }
        if (endSelect) {
            endSelect.innerHTML = '<option value="">-- اختر آية --</option>';
            endSelect.disabled = true;
        }
        if (preview) preview.textContent = '';
        if (loadVerseBtn && this.isMultiVerseMode()) loadVerseBtn.disabled = true;
    }

    populateVerseRangeControls(bookId, chapter) {
        const startSelect = document.getElementById('verse-start');
        const endSelect = document.getElementById('verse-end');
        if (!startSelect || !endSelect) return;
        if (!this.isMultiVerseMode() || !this.bibleData) return;
        const numbers = bibleAPI.getChapterVerseNumbers(this.bibleData, bookId, chapter);
        startSelect.innerHTML = '<option value="">-- من آية --</option>';
        endSelect.innerHTML = '<option value="">-- إلى آية --</option>';
        numbers.forEach(verseNum => {
            const startOption = document.createElement('option');
            startOption.value = verseNum;
            startOption.textContent = `من ${verseNum}`;
            startSelect.appendChild(startOption);
            const endOption = document.createElement('option');
            endOption.value = verseNum;
            endOption.textContent = `إلى ${verseNum}`;
            endSelect.appendChild(endOption);
        });
        const enabled = numbers.length > 0;
        startSelect.disabled = !enabled;
        endSelect.disabled = !enabled;
        this.updateVerseRangePreview();
    }

    syncVerseRangeEndOptions() {
        const endSelect = document.getElementById('verse-end');
        const startSelect = document.getElementById('verse-start');
        if (!endSelect || !startSelect || !startSelect.value) return;
        const start = parseInt(startSelect.value, 10);
        Array.from(endSelect.options).forEach(option => {
            if (!option.value) { option.disabled = false; return; }
            option.disabled = parseInt(option.value, 10) < start;
        });
        if (endSelect.value && parseInt(endSelect.value, 10) < start) {
            endSelect.value = String(start);
        }
    }

    updateVerseRangePreview() {
        const preview = document.getElementById('verse-range-preview');
        const loadVerseBtn = document.getElementById('load-verse-btn');
        if (!preview) return;
        const range = this.getSelectedVerseRange();
        if (!range) {
            preview.textContent = '';
            if (loadVerseBtn && this.isMultiVerseMode()) loadVerseBtn.disabled = true;
            return;
        }
        const book = this.bibleData ? bibleAPI.getBookByName(this.bibleData, range.bookId) : null;
        const bookName = book ? (book.name_ar || book.name) : range.bookId;
        preview.textContent = `المعاينة: ${bibleAPI.formatArabicRangeReference(bookName, range.chapter, range.startVerse, range.endVerse)}`;
        if (loadVerseBtn) loadVerseBtn.disabled = false;
        const check = bibleAPI.validateVerseRange(this.bibleData, range.bookId, range.chapter, range.startVerse, range.endVerse);
        if (!check.valid) {
            preview.textContent = this.describeRangeError(check);
            if (loadVerseBtn) loadVerseBtn.disabled = true;
        }
    }

    describeRangeError(check) {
        if (!check) return 'اختر آيتي البداية والنهاية.';
        if (check.reason === 'reversed') return 'بداية النطاق أكبر من النهاية — اختر آية بداية أصغر.';
        if (check.reason === 'out-of-range') return `النطاق خارج الإصحاح — المتاح من ${check.min} إلى ${check.max}.`;
        if (check.reason === 'gap') return `الآية ${check.missing} غير موجودة في هذا الإصحاح.`;
        if (check.reason === 'no-chapter') return 'اختر السفر والإصحاح أولاً.';
        return 'اختر آيتي البداية والنهاية.';
    }

    setupMultiVerseSelection() {
        const toggle = document.getElementById('multi-verse-toggle');
        const controls = document.getElementById('verse-range-controls');
        const verseGroup = document.querySelector('.book-chapter-controls');
        const startSelect = document.getElementById('verse-start');
        const endSelect = document.getElementById('verse-end');
        const bookSelect = document.getElementById('book-select');
        const chapterSelect = document.getElementById('chapter-select');
        if (!toggle) return;
        toggle.addEventListener('change', () => {
            const active = toggle.checked;
            if (controls) controls.classList.toggle('hidden', !active);
            if (verseGroup) verseGroup.classList.toggle('multi-verse-active', active);
            this.resetVerseRangeControls();
            if (active && bookSelect && chapterSelect && bookSelect.value && chapterSelect.value) {
                this.populateVerseRangeControls(bookSelect.value, chapterSelect.value);
            }
            this.onVerseChange();
        });
        if (startSelect) startSelect.addEventListener('change', () => {
            this.syncVerseRangeEndOptions();
            this.updateVerseRangePreview();
            this.onVerseChange();
        });
        if (endSelect) endSelect.addEventListener('change', () => {
            this.updateVerseRangePreview();
            this.onVerseChange();
        });
    }

    loadSelectedVerse() {
        if (typeof this.isMultiVerseMode === 'function' && this.isMultiVerseMode()) {
            this.loadSelectedVerseRange();
            return;
        }
        const bookSelect = document.getElementById('book-select');
        const chapterSelect = document.getElementById('chapter-select');
        const verseSelect = document.getElementById('verse-select');

        const selectedBookId = bookSelect.value;
        const selectedChapter = chapterSelect.value;
        const selectedVerse = verseSelect.value;

        const verseText = bibleAPI.getVerse(this.bibleData, selectedBookId, selectedChapter, selectedVerse);

        if (verseText) {
            const book = bibleAPI.getBookByName(this.bibleData, selectedBookId);
            const reference = bibleAPI.formatArabicReference(book.name_ar || book.name, selectedChapter, selectedVerse);

            this.currentVerse = {
                text: verseText,
                reference,
                bookId: selectedBookId,
                bookName: book.name_ar || book.name,
                chapter: selectedChapter,
                verse: selectedVerse
            };

            document.getElementById('verse-text').value = verseText;
            document.getElementById('verse-reference').value = reference;
            this._fullVerseText = null;
            document.getElementById('restore-verse-btn').disabled = true;
            document.getElementById('use-selection-btn').disabled = true;
            this.showValidationMessage('تم تحميل الآية بنجاح', 'success');
            // Re-evaluate the prev/next verse buttons for the newly loaded verse.
            this.updateQuoteAdjacentButtons();
        } else {
            this.showValidationMessage('الآية غير موجودة', 'error');
        }
    }

    loadSelectedVerseRange() {
        const range = typeof this.getSelectedVerseRange === 'function' ? this.getSelectedVerseRange() : null;
        if (!range) {
            this.showValidationMessage('اختر آيتي البداية والنهاية أولاً', 'error');
            return;
        }
        const check = bibleAPI.validateVerseRange(this.bibleData, range.bookId, range.chapter, range.startVerse, range.endVerse);
        if (!check.valid) {
            this.showValidationMessage(this.describeRangeError(check), 'error');
            return;
        }
        const verses = bibleAPI.getVerseRange(this.bibleData, range.bookId, range.chapter, range.startVerse, range.endVerse);
        if (!verses || !verses.length) {
            this.showValidationMessage('تعذر تحميل النطاق المحدد', 'error');
            return;
        }
        const book = bibleAPI.getBookByName(this.bibleData, range.bookId);
        const bookName = book ? (book.name_ar || book.name) : range.bookId;
        const reference = bibleAPI.formatArabicRangeReference(bookName, range.chapter, range.startVerse, range.endVerse);
        const combinedText = verses.map(v => `${bibleAPI.formatArabicNumber(v.verse)} ${v.text}`).join('\n');
        this.currentVerse = {
            text: combinedText,
            reference,
            bookId: range.bookId,
            bookName,
            chapter: range.chapter,
            verse: String(range.startVerse),
            endVerse: String(range.endVerse),
            isRange: range.startVerse !== range.endVerse,
            verses
        };
        document.getElementById('verse-text').value = combinedText;
        document.getElementById('verse-reference').value = reference;
        this._fullVerseText = null;
        document.getElementById('restore-verse-btn').disabled = true;
        document.getElementById('use-selection-btn').disabled = true;
        const count = verses.length;
        this.showValidationMessage(count > 1 ? `تم تحميل ${count} آيات بنجاح` : 'تم تحميل الآية بنجاح', 'success');
        this.updateQuoteAdjacentButtons();
        this.generateImage();
    }


}

// Compose the shared app-shell mixins (navigation, navbar, theme, messages)
// onto the prototype; the current page's feature mixin is added once its
// module has loaded (see PAGE_FEATURES above).
Object.assign(
    BibleQuoteGenerator.prototype,
    navigationMixin,
    navbarMixin,
    themeMixin,
    messagesMixin
);

document.addEventListener('DOMContentLoaded', async () => {
    const featureMixin = await pageFeatureReady;
    if (featureMixin) Object.assign(BibleQuoteGenerator.prototype, featureMixin);
    new BibleQuoteGenerator();
    
    // Initialize PWA features
    if (typeof initializePWA === 'function') {
        initializePWA();
    }
});

document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey) {
        const generateBtn = document.getElementById('generate-btn');
        const downloadBtn = document.getElementById('download-btn');
        switch (e.key) {
            case 'Enter':
                if (!generateBtn) break;
                e.preventDefault();
                generateBtn.click();
                break;
            case 's':
                if (!downloadBtn || downloadBtn.disabled) break;
                e.preventDefault();
                downloadBtn.click();
                break;
        }
    }
});
