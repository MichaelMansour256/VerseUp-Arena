// Bible API Integration - Smith and Van Dyck Arabic Bible
class BibleAPI {
    constructor() {
        this.apiUrl = 'https://api.getbible.net/v2/arabicsv.json';
        this.cache = new Map();
        this.isLoading = false;
    }

    // Remove invisible bidi/directional controls for contexts that cannot
    // render them (filenames, plain-text comparisons). Canvas keeps them.
    stripBidiControls(value) {
        return String(value || '').replace(/[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/g, '');
    }

    // Load the entire Bible data
    async loadBibleData(onRetry) {
        if (this.cache.has('bibleData')) {
            return this.cache.get('bibleData');
        }

        try {
            this.showLoading(true);
            const response = await fetch(this.apiUrl);
            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
            
            const bibleData = await response.json();
            this.cache.set('bibleData', bibleData);
            this.showLoading(false);
            return bibleData;
        } catch (error) {
            console.error('Error loading Bible data:', error);
            this.showLoading(false);
            const message = (typeof I18N !== 'undefined' && I18N.t)
                ? I18N.t('bible-load-error')
                : 'فشل تحميل بيانات الكتاب المقدس. يرجى المحاولة مرة أخرى.';
            this.showError(message, onRetry);
            return null;
        }
    }

    // Get book data by name
    getBookByName(bibleData, bookName) {
        if (!bibleData || !bibleData.books) return null;

        const normalizedBookName = this.normalizeSearchText(bookName);

        return bibleData.books.find(book =>
            this.normalizeSearchText(book.name) === normalizedBookName ||
            this.normalizeSearchText(book.name_ar || book.name) === normalizedBookName ||
            this.normalizeSearchText(book.abbreviation || '') === normalizedBookName
        ) || null;
    }

    // Get chapters for a book
    getChaptersForBook(bibleData, bookName) {
        const book = this.getBookByName(bibleData, bookName);
        if (!book) return [];
        
        // Handle the correct API structure where chapters is an array
        const chapters = [];
        
        if (book.chapters && Array.isArray(book.chapters)) {
            book.chapters.forEach(chapterObj => {
                if (chapterObj && chapterObj.chapter) {
                    const verses = {};
                    
                    if (chapterObj.verses && Array.isArray(chapterObj.verses)) {
                        // Extract verses from the verses array
                        chapterObj.verses.forEach(verseObj => {
                            if (verseObj && verseObj.verse) {
                                verses[verseObj.verse.toString()] = verseObj.text || verseObj;
                            }
                        });
                    }
                    
                    chapters.push({
                        number: chapterObj.chapter,
                        verses: verses
                    });
                }
            });
        }
        
        return chapters.sort((a, b) => a.number - b.number);
    }

    // Get specific verse
    getVerse(bibleData, bookName, chapter, verse) {
        const book = this.getBookByName(bibleData, bookName);
        if (!book || !book.chapters || !Array.isArray(book.chapters)) return null;
        
        // Find the chapter object in the chapters array
        const chapterObj = book.chapters.find(ch => ch && ch.chapter == chapter);
        if (!chapterObj || !chapterObj.verses || !Array.isArray(chapterObj.verses)) return null;
        
        // Find the verse object in the verses array
        const verseObj = chapterObj.verses.find(v => v && v.verse == verse);
        return verseObj ? verseObj.text : null;
    }

    // Search verses by text, book name, or book+chapter reference
    searchVerses(bibleData, query) {
        if (!bibleData || !bibleData.books || !query) return [];

        const normalizedQuery = this.normalizeSearchText(query);

        // 1. Exact verse reference: "يوحنا 3:16" or "يوحنا 3-16"
        const exactRef = this.parseExactReference(query);
        if (exactRef) {
            const verse = this.findVerseByReference(bibleData, exactRef);
            return verse ? [verse] : [];
        }

        // 2. Book + chapter prefix: "يوحنا 1" → all chapters starting with "1"
        const chapterRef = this.parseChapterQuery(query);
        if (chapterRef) {
            return this.findChaptersByPrefix(bibleData, chapterRef);
        }

        // 3. Book name only: "يوحنا" → all chapters of that book
        const bookOnly = this.findBookByQuery(bibleData, normalizedQuery);
        if (bookOnly) {
            return this.getAllChaptersAsResults(bibleData, bookOnly);
        }

        // 4. Full-text search across all verses
        const results = [];
        for (const book of bibleData.books) {
            if (!book.chapters || !Array.isArray(book.chapters)) continue;
            for (const chapterObj of book.chapters) {
                if (!chapterObj || !chapterObj.verses || !Array.isArray(chapterObj.verses)) continue;
                for (const verseObj of chapterObj.verses) {
                    if (verseObj && verseObj.text) {
                        if (this.normalizeSearchText(verseObj.text).includes(normalizedQuery)) {
                            results.push(this.buildVerseResult(book, chapterObj.chapter, verseObj));
                            if (results.length >= 50) return results;
                        }
                    }
                }
            }
        }
        return results;
    }

    // Parse "bookName chapter:verse" or "bookName chapter-verse"
    parseExactReference(query) {
        const normalized = this.normalizeReferenceQuery(query);
        const m = normalized.match(/^(.+?)\s+(\d+)\s*[:\-]\s*(\d+)$/);
        if (!m) return null;
        const bookName = m[1].trim();
        const chapter = parseInt(m[2], 10);
        const verse = parseInt(m[3], 10);
        if (!bookName || isNaN(chapter) || isNaN(verse)) return null;
        return { bookName, chapter, verse };
    }

    // Parse "bookName chapterPrefix" e.g. "يوحنا 1" or "يوحنا 11"
    parseChapterQuery(query) {
        // A full "book chapter:verse" reference belongs to parseExactReference,
        // not to a chapter-prefix query.
        if (this.parseExactReference(query)) return null;
        const normalized = this.normalizeSearchText(query).replace(/\s+/g, ' ').trim();
        const m = normalized.match(/^(.+?)\s+(\d+)$/);
        if (!m) return null;
        return { bookName: m[1].trim(), chapterPrefix: m[2] };
    }

    // Prepare a query for reference parsing: strip diacritics, convert Arabic
    // digits to ASCII, and collapse whitespace — while KEEPING the `:` / `-`
    // separators that normalizeSearchText deliberately turns into spaces.
    normalizeReferenceQuery(query) {
        return this.removeDiacritics(String(query || ''))
            .replace(/[٠-٩]/g, digit => '0123456789'['٠١٢٣٤٥٦٧٨٩'.indexOf(digit)])
            .replace(/[،؛.,]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    findBookByQuery(bibleData, normalizedQuery) {
        return bibleData.books.find(book =>
            this.normalizeSearchText(book.name) === normalizedQuery ||
            this.normalizeSearchText(book.name_ar || book.name) === normalizedQuery
        ) || null;
    }

    // Return one result per chapter whose number starts with chapterPrefix
    findChaptersByPrefix(bibleData, { bookName, chapterPrefix }) {
        const book = this.getBookByName(bibleData, bookName);
        if (!book || !book.chapters) return [];

        return book.chapters
            .filter(ch => ch && String(ch.chapter).startsWith(chapterPrefix))
            .sort((a, b) => a.chapter - b.chapter)
            .map(ch => this.buildChapterResult(book, ch))
            .filter(Boolean);
    }

    // Return one result per chapter (first verse as preview)
    getAllChaptersAsResults(bibleData, book) {
        if (!book.chapters) return [];
        return book.chapters
            .sort((a, b) => a.chapter - b.chapter)
            .map(ch => this.buildChapterResult(book, ch))
            .filter(Boolean);
    }

    // Build a result representing a whole chapter (verse 1 as preview)
    buildChapterResult(book, chapterObj) {
        if (!chapterObj || !chapterObj.verses || !Array.isArray(chapterObj.verses)) return null;
        const firstVerse = chapterObj.verses.find(v => v && v.text);
        if (!firstVerse) return null;
        const bookName = book.name_ar || book.name;
        return {
            book: book.name,
            book_ar: bookName,
            bookId: book.abbreviation || book.name,
            bookName,
            chapter: chapterObj.chapter,
            verse: firstVerse.verse,
            text: firstVerse.text.replace(/\s+/g, ' ').trim(),
            reference: `${bookName} ${chapterObj.chapter}`,
            isChapterResult: true
        };
    }

    buildVerseResult(book, chapter, verseObj) {
        const bookName = book.name_ar || book.name;
        return {
            book: book.name,
            book_ar: bookName,
            bookId: book.abbreviation || book.name,
            bookName,
            chapter,
            verse: verseObj.verse,
            text: verseObj.text.replace(/\s+/g, ' ').trim(),
            reference: this.formatArabicReference(bookName, chapter, verseObj.verse)
        };
    }

    findVerseByReference(bibleData, referenceQuery) {
        const book = this.getBookByName(bibleData, referenceQuery.bookName);
        if (!book || !book.chapters || !Array.isArray(book.chapters)) return null;

        const chapterObj = book.chapters.find(ch => ch && ch.chapter == referenceQuery.chapter);
        if (!chapterObj || !chapterObj.verses || !Array.isArray(chapterObj.verses)) return null;

        const verseObj = chapterObj.verses.find(v => v && v.verse == referenceQuery.verse);
        if (!verseObj || !verseObj.text) return null;

        return this.buildVerseResult(book, chapterObj.chapter, verseObj);
    }

    // Remove Arabic diacritics (tashkeel) for better search matching
    removeDiacritics(text) {
        // Normalize common Arabic search variants and remove diacritics
        return text
            .normalize('NFKD')
            .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
            .replace(/[أإآٱ]/g, 'ا')
            .replace(/ى/g, 'ي')
            .replace(/ؤ/g, 'و')
            .replace(/ئ/g, 'ي')
            .replace(/ة/g, 'ه')
            .toLowerCase();
    }

    normalizeSearchText(text) {
        return this.removeDiacritics(text)
            .replace(/[٠-٩]/g, digit => '0123456789'['٠١٢٣٤٥٦٧٨٩'.indexOf(digit)])
            .replace(/[\u060C\u061B\u061F\.,!?:;"'()\[\]{}«»ـ]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    // Get popular verses
    getPopularVerses(bibleData) {
        const popularReferences = [
            { book: 'يوحنا', chapter: 3, verse: 16 },
            { book: 'مزمور', chapter: 23, verse: 1 },
            { book: 'فيلبي', chapter: 4, verse: 13 },
            { book: 'إرميا', chapter: 29, verse: 11 },
            { book: 'إشعياء', chapter: 41, verse: 10 },
            { book: 'أمثال', chapter: 3, verse: 5 },
            { book: 'رومية', chapter: 8, verse: 28 },
            { book: 'متى', chapter: 6, verse: 9 },
            { book: 'ناحوم', chapter: 1, verse: 7 }
        ];

        const verses = [];
        for (const ref of popularReferences) {
            const verse = this.getVerse(bibleData, ref.book, ref.chapter, ref.verse);
            if (verse) {
                verses.push({
                    text: verse,
                    reference: `${ref.book} ${ref.chapter}:${ref.verse}`
                });
            }
        }

        return verses;
    }

    // Get all books list
    getAllBooks(bibleData) {
        if (!bibleData || !bibleData.books) return [];
        
        return bibleData.books.map(book => ({
            id: book.abbreviation || book.name,
            name: book.name_ar || book.name,
            chapters: book.chapters ? book.chapters.length : 0
        }));
    }

    // Validate reference
    validateReference(bibleData, bookName, chapter, verse) {
        const book = this.getBookByName(bibleData, bookName);
        if (!book || !book.chapters || !Array.isArray(book.chapters)) return false;
        
        // Find the chapter object in the chapters array
        const chapterObj = book.chapters.find(ch => ch && ch.chapter == chapter);
        if (!chapterObj || !chapterObj.verses || !Array.isArray(chapterObj.verses)) return false;
        
        // Check if verse exists in the verses array
        return chapterObj.verses.some(v => v && v.verse == verse);
    }

    // Show loading state
    showLoading(show) {
        this.isLoading = show;
        const loadingElements = document.querySelectorAll('.loading-indicator');
        loadingElements.forEach(el => {
            el.style.display = show ? 'block' : 'none';
        });

        // Disable/enable controls during loading
        const controls = document.querySelectorAll('select, button:not(.cancel-btn)');
        controls.forEach(control => {
            control.disabled = show;
        });
    }

    // Show error message. With onRetry, the message stays on screen with a
    // "try again" button instead of fading out, so a failed download is never
    // mistaken for empty selects.
    showError(message, onRetry) {
        const existingError = document.querySelector('.api-error');
        if (existingError) existingError.remove();

        const errorDiv = document.createElement('div');
        errorDiv.className = 'api-error validation-message error';
        errorDiv.setAttribute('role', 'alert');

        const text = document.createElement('span');
        text.textContent = message;
        errorDiv.appendChild(text);

        if (typeof onRetry === 'function') {
            const retryBtn = document.createElement('button');
            retryBtn.type = 'button';
            retryBtn.className = 'api-error-retry';
            retryBtn.textContent = (typeof I18N !== 'undefined' && I18N.t)
                ? I18N.t('retry-btn')
                : 'حاول تاني';
            retryBtn.addEventListener('click', () => {
                errorDiv.remove();
                onRetry();
            });
            errorDiv.appendChild(retryBtn);
        }

        const container = document.querySelector('.verse-selection-section, .memorize-game-section, main');
        if (container) {
            container.prepend(errorDiv);
            if (typeof onRetry !== 'function') {
                setTimeout(() => errorDiv.remove(), 5000);
            }
        }
    }

    // Format Arabic numbers
    formatArabicNumber(num) {
        const arabicNumbers = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
        return num.toString().split('').map(digit => arabicNumbers[parseInt(digit)] || digit).join('');
    }

    // Convert reference to Arabic format
    formatArabicReference(bookName, chapter, verse) {
        return `${bookName} ${this.formatArabicNumber(chapter)}: ${this.formatArabicNumber(verse)}`;
    }

    // Convert a consecutive verse RANGE to Arabic format.
    // Single-verse ranges collapse to formatArabicReference so old call sites
    // and existing styling stay untouched. The numeric cluster is wrapped in
    // an LTR isolate (LRI..PDI, U+2066/U+2069) so the ":" and "-" (neutral
    // bidi classes) stay glued to the digits — without it the hyphen splits
    // the run and RTL reorders the range into mirrored digits on canvas.
    formatArabicRangeReference(bookName, chapter, startVerse, endVerse) {
        const start = parseInt(startVerse, 10);
        const end = endVerse === undefined || endVerse === null || endVerse === ''
            ? start
            : parseInt(endVerse, 10);
        if (isNaN(start) || isNaN(end) || start === end) {
            return this.formatArabicReference(bookName, chapter, isNaN(start) ? startVerse : start);
        }
        const range = start <= end ? [start, end] : [end, start];
        const cluster = `${this.formatArabicNumber(chapter)} : ${this.formatArabicNumber(range[0])} - ${this.formatArabicNumber(range[1])}`;
        // NOTE: 8294 = U+2066 (LRI), 8297 = U+2069 (PDI) in decimal.
        // Do NOT write fromCharCode(2066) — decimal 2066 is U+0812, a visible
        // Samaritan letter that leaked into references as "ࠒ/ࠕ" before.
        const LRI = String.fromCharCode(8294);
        const PDI = String.fromCharCode(8297);
        return `${bookName} ${LRI}${cluster}${PDI}`;
    }

    // Sorted list of verse numbers available in a chapter (generic — no
    // hardcoded counts; works with any book/chapter in the dataset).
    getChapterVerseNumbers(bibleData, bookName, chapter) {
        const book = this.getBookByName(bibleData, bookName);
        if (!book || !book.chapters || !Array.isArray(book.chapters)) return [];
        const chapterObj = book.chapters.find(ch => ch && ch.chapter == chapter);
        if (!chapterObj || !chapterObj.verses || !Array.isArray(chapterObj.verses)) return [];
        return chapterObj.verses
            .filter(v => v && v.verse !== undefined && v.verse !== null)
            .map(v => parseInt(v.verse, 10))
            .filter(v => !isNaN(v))
            .sort((a, b) => a - b);
    }

    // Fetch consecutive verses start..end (inclusive) from the SAME chapter,
    // in biblical order. Returns null when the range is invalid or any verse
    // in the range is missing. Never paraphrases — raw stored text only.
    getVerseRange(bibleData, bookName, chapter, startVerse, endVerse) {
        const start = parseInt(startVerse, 10);
        const end = parseInt(endVerse, 10);
        if (isNaN(start) || isNaN(end)) return null;
        const [from, to] = start <= end ? [start, end] : [end, start];
        const verses = [];
        for (let v = from; v <= to; v += 1) {
            const text = this.getVerse(bibleData, bookName, chapter, v);
            if (!text) return null;
            verses.push({ verse: v, text });
        }
        return verses.length ? verses : null;
    }

    // Validate a consecutive range inside one chapter. Returns
    // { valid, reason } where reason is a machine-readable code the UI maps
    // to a friendly Arabic message.
    validateVerseRange(bibleData, bookName, chapter, startVerse, endVerse) {
        const start = parseInt(startVerse, 10);
        const end = parseInt(endVerse, 10);
        if (isNaN(start) || isNaN(end)) return { valid: false, reason: 'empty' };
        if (start > end) return { valid: false, reason: 'reversed' };
        const available = this.getChapterVerseNumbers(bibleData, bookName, chapter);
        if (!available.length) return { valid: false, reason: 'no-chapter' };
        const max = available[available.length - 1];
        const min = available[0];
        if (start < min || end > max) return { valid: false, reason: 'out-of-range', min, max };
        for (let v = start; v <= end; v += 1) {
            if (!available.includes(v)) return { valid: false, reason: 'gap', min, max, missing: v };
        }
        return { valid: true, reason: null, min, max };
    }
}

// Create global instance
const bibleAPI = new BibleAPI();
