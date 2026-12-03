// Inline feedback messages shared by the quote page and every game.
// Previously this lived in the quote feature and assumed #verse-text, so a
// game calling it (e.g. "write your answer first") threw on its own page.
export const messagesMixin = {
    showValidationMessage(message, type) {
        const existingMessage = document.querySelector('.validation-message:not(.api-error)');
        if (existingMessage) existingMessage.remove();

        const messageDiv = document.createElement('div');
        messageDiv.className = `validation-message ${type}`;
        messageDiv.setAttribute('role', type === 'error' ? 'alert' : 'status');
        messageDiv.textContent = message;

        // Quote page: under the verse text. Games: inside the section the
        // player is working in, falling back to the page's main content.
        const verseText = document.getElementById('verse-text');
        const active = document.activeElement;
        const anchor = (verseText && verseText.closest('.input-group'))
            || (active && active !== document.body && active.closest && active.closest('section, .view-panel'))
            || document.querySelector('main .view-panel, main section, main');
        if (!anchor) return;

        anchor.appendChild(messageDiv);
        setTimeout(() => messageDiv.remove(), 5000);
    }
};
