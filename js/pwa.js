/**
 * VerseUp Arena - PWA Initialization
 * Handles service worker registration, install prompt, and standalone detection.
 */

const PWA = {
    KEYS: {
        INSTALL_PROMPT_DISMISSED: 'verseup-install-dismissed',
        FIRST_VISIT: 'verseup-first-visit',
        SESSION_START: 'verseup-session-start',
        PAGES_VIEWED: 'verseup-pages-viewed'
    },
    
    deferredPrompt: null,
    isStandalone: false,
    isInstalled: false,
    isReturning: false,
    pagesViewed: 1,
    
    init() {
        this.isStandalone = window.matchMedia('(display-mode: standalone)').matches;
        this.recordVisit();
        this.checkInstalled();
        this.registerServiceWorker();
        this.setupInstallPrompt();
        this.setupInstallBanner();
    },
    
    registerServiceWorker() {
        if ('serviceWorker' in navigator) {
            window.addEventListener('load', () => {
                navigator.serviceWorker.register('/service-worker.js')
                    .then(reg => {
                        console.log('[PWA] SW registered:', reg.scope);
                        reg.addEventListener('updatefound', () => {
                            const newWorker = reg.installing;
                            if (newWorker) {
                                newWorker.addEventListener('statechange', () => {
                                    if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                                        console.log('[PWA] New SW available');
                                    }
                                });
                            }
                        });
                    })
                    .catch(err => console.error('[PWA] SW registration failed:', err));
            });
        }
    },
    
    checkInstalled() {
        this.isStandalone = window.matchMedia('(display-mode: standalone)').matches;
        if (this.isStandalone || window.navigator.standalone === true) {
            this.isInstalled = true;
            this.hideInstallBanner();
        }
    },
    
    // Tracks engagement so the install banner never greets a first-time
    // visitor on landing: it waits for a returning visitor, or for someone
    // who has opened a game and come back to the home page.
    recordVisit() {
        try {
            const now = Date.now();
            let sessionStart = sessionStorage.getItem(this.KEYS.SESSION_START);
            if (!sessionStart) {
                sessionStart = String(now);
                sessionStorage.setItem(this.KEYS.SESSION_START, sessionStart);
            }
            const firstVisit = localStorage.getItem(this.KEYS.FIRST_VISIT);
            if (!firstVisit) localStorage.setItem(this.KEYS.FIRST_VISIT, String(now));
            this.isReturning = !!firstVisit && Number(firstVisit) < Number(sessionStart);

            this.pagesViewed = Number(sessionStorage.getItem(this.KEYS.PAGES_VIEWED) || 0) + 1;
            sessionStorage.setItem(this.KEYS.PAGES_VIEWED, String(this.pagesViewed));
        } catch (e) { /* storage blocked: stay quiet, never show the banner */ }
    },

    isEngaged() {
        return this.isReturning || this.pagesViewed >= 2;
    },
    
    setupInstallPrompt() {
        if (!('BeforeInstallPromptEvent' in window)) return;
        
        window.addEventListener('beforeinstallprompt', (event) => {
            event.preventDefault();
            this.deferredPrompt = event;
            // Only offer install once the browser can actually prompt, so
            // the Install button always does something.
            if (this.shouldShowBanner()) this.showInstallBanner();
        });
    },
    
    setupInstallBanner() {
        const banner = document.getElementById('install-banner');
        if (!banner) return;
        
        const installBtn = document.getElementById('install-btn');
        const dismissBtn = document.getElementById('dismiss-install');
        
        if (installBtn) installBtn.addEventListener('click', () => this.installApp());
        if (dismissBtn) dismissBtn.addEventListener('click', () => this.dismissBanner());
    },
    
    showInstallBanner() {
        const banner = document.getElementById('install-banner');
        if (banner) banner.classList.add('visible');
    },
    
    hideInstallBanner() {
        const banner = document.getElementById('install-banner');
        if (banner) banner.classList.remove('visible');
        this.deferredPrompt = null;
    },
    
    dismissBanner() {
        this.hideInstallBanner();
        try {
            const expiry = Date.now() + (14 * 24 * 60 * 60 * 1000);
            localStorage.setItem(this.KEYS.INSTALL_PROMPT_DISMISSED, expiry.toString());
        } catch (e) {}
    },
    
    shouldShowBanner() {
        if (this.isStandalone || this.isInstalled) return false;
        
        try {
            const dismissed = localStorage.getItem(this.KEYS.INSTALL_PROMPT_DISMISSED);
            if (dismissed && Date.now() < parseInt(dismissed, 10)) return false;
        } catch (e) {}
        
        if (!('BeforeInstallPromptEvent' in window)) return false;
        
        return this.isEngaged();
    },
    
    installApp() {
        if (!this.deferredPrompt) return;
        
        this.deferredPrompt.prompt();
        
        this.deferredPrompt.userChoice
            .then(choice => {
                if (choice.outcome === 'accepted') {
                    console.log('[PWA] User accepted install');
                }
                this.deferredPrompt = null;
                this.hideInstallBanner();
                try {
                    const expiry = Date.now() + (7 * 24 * 60 * 60 * 1000);
                    localStorage.setItem(this.KEYS.INSTALL_PROMPT_DISMISSED, expiry.toString());
                } catch (e) {}
            })
            .catch(err => {
                console.error('[PWA] Install error:', err);
                this.deferredPrompt = null;
            });
    }
};

function initializePWA() {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => PWA.init());
    } else {
        PWA.init();
    }
}
