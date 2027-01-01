/** The sidebar pinned open, per browser: a cookie, so the page is drawn that
 *  way from the server and never jumps on load. Read on the server and set
 *  in AppShell, so it lives outside that client module. */
export const NAV_COOKIE = 'ioi-nav';

/** The rep's own choice (pinned open or collapsed), or null if they've never
 *  made one: then the menu is open where there's room for its labels. */
export const navChoice = (cookie: string | undefined): boolean | null => (cookie === '1' ? true : cookie === '0' ? false : null);
