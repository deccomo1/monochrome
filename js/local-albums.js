// js/local-albums.js
// Local library albums: renders local files grouped as album cards and an
// album detail page that reuses the built-in album page layout.
import { SVG_PLAY } from './icons.js';
import { calculateTotalDuration, createPlaceholder, escapeHtml, formatDuration } from './utils.js';
import { navigate } from './router.js';
import { db } from './db.js';
import { cardSettings } from './storage.js';
import { LOCAL_ALBUM_DEFAULT_COVER, groupLocalTracksIntoAlbums } from './local-albums-core.js';

const LOCAL_VIEW_STORAGE_KEY = 'localLibraryView';
const LOCAL_VIEWS = new Set(['albums', 'songs']);

let playerRef = null;
let uiRef = null;
let interactionsInitialized = false;

function getLocalAlbums(tracks = window.localFilesCache) {
    return groupLocalTracksIntoAlbums(Array.isArray(tracks) ? tracks : []);
}

function getLocalAlbumById(albumId, tracks = window.localFilesCache) {
    if (!albumId) return null;
    return getLocalAlbums(tracks).find((album) => album.id === albumId) || null;
}

export function getLocalLibraryView() {
    try {
        const stored = localStorage.getItem(LOCAL_VIEW_STORAGE_KEY);
        return LOCAL_VIEWS.has(stored) ? stored : 'albums';
    } catch {
        return 'albums';
    }
}

export function setLocalLibraryView(view) {
    if (!LOCAL_VIEWS.has(view)) return;
    try {
        localStorage.setItem(LOCAL_VIEW_STORAGE_KEY, view);
    } catch {
        // Ignore storage failures (private mode, quota, etc.)
    }
}

function getReleaseYear(releaseDate) {
    if (!releaseDate) return '';
    const yearMatch = String(releaseDate).match(/\d{4}/);
    if (yearMatch) return yearMatch[0];
    const date = new Date(releaseDate);
    return isNaN(date.getTime()) ? '' : String(date.getFullYear());
}

/**
 * Wait for the startup/background local-folder scan to finish, triggering one
 * if the folder handle is saved but nothing has been scanned yet.
 */
async function ensureLocalTracksLoaded({ rescan = false } = {}) {
    if (window.localFilesScanInProgress) {
        try {
            await window.localFilesScanPromise;
        } catch {
            // Ignore scan failures; fall through to the cache check below.
        }
        if (!rescan && Array.isArray(window.localFilesCache)) return window.localFilesCache;
    }

    if (rescan || !Array.isArray(window.localFilesCache)) {
        try {
            await window.refreshLocalMediaFolder?.();
        } catch {
            // Permission denied / no folder selected; treat as an empty library.
        }
    }

    return Array.isArray(window.localFilesCache) ? window.localFilesCache : [];
}

export function createLocalAlbumCardHTML(album) {
    const isCompact = cardSettings.isCompactAlbum();
    const coverUrl = album.cover || LOCAL_ALBUM_DEFAULT_COVER;
    const year = getReleaseYear(album.releaseDate);
    const subtitleParts = [album.artist?.name || 'Unknown Artist'];
    if (year) subtitleParts.push(year);
    subtitleParts.push(`${album.tracks.length} ${album.tracks.length === 1 ? 'track' : 'tracks'}`);

    const explicitBadge = album.explicit ? '<span class="explicit-badge" title="Explicit">E</span>' : '';
    const playButton = `
        <button type="button" class="play-btn card-play-btn local-album-play-btn" title="Play album" aria-label="Play ${escapeHtml(album.title)}">
            ${SVG_PLAY(20)}
        </button>`;

    return `
        <div class="card local-album-card${isCompact ? ' compact' : ''}" data-local-album-id="${escapeHtml(album.id)}" role="button" tabindex="0" style="cursor: pointer;" title="${escapeHtml(album.title)}">
            <div class="card-image-wrapper">
                <img crossorigin="anonymous" referrerpolicy="no-referrer" src="${escapeHtml(coverUrl)}" alt="${escapeHtml(album.title)}" class="card-image" loading="lazy" onerror="this.onerror=null;this.src='${LOCAL_ALBUM_DEFAULT_COVER}'">
                ${isCompact ? '' : playButton}
            </div>
            <div class="card-info">
                <h3 class="card-title" title="${escapeHtml(album.title)}">${escapeHtml(album.title)} ${explicitBadge}</h3>
                <p class="card-subtitle">${escapeHtml(subtitleParts.join(' • '))}</p>
            </div>
            ${isCompact ? playButton : ''}
        </div>
    `;
}

/**
 * Render the Library > Local Files tab.
 * @param {object} ui UIRenderer instance
 * @param {HTMLElement} container `#library-local-container`
 */
export async function renderLocalLibrary(ui, container) {
    if (!container) return;
    const activeUi = ui || uiRef;

    const introDiv = document.getElementById('local-files-intro');
    const headerDiv = document.getElementById('local-files-header');
    const listContainer = document.getElementById('local-files-list');
    const albumsContainer = document.getElementById('local-albums-container');
    const selectBtnText = document.getElementById('select-local-folder-text');
    const summaryEl = document.getElementById('local-files-summary');

    const handle = await db.getSetting('local_folder_handle');
    const tracks = Array.isArray(window.localFilesCache) ? window.localFilesCache : null;
    const hasTracks = Boolean(tracks && tracks.length);
    const view = getLocalLibraryView();

    document.querySelectorAll('[data-local-view]').forEach((button) => {
        const isActive = button.dataset.localView === view;
        button.classList.toggle('active', isActive);
        button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });

    const showIntroOnly = () => {
        if (introDiv) introDiv.style.display = 'block';
        if (headerDiv) headerDiv.style.display = 'none';
        if (albumsContainer) {
            albumsContainer.style.display = 'none';
            albumsContainer.innerHTML = '';
        }
        if (listContainer) {
            listContainer.style.display = '';
            listContainer.innerHTML = '';
        }
    };

    if (!handle) {
        if (selectBtnText) selectBtnText.textContent = 'Select Music Folder';
        showIntroOnly();
        return;
    }

    if (selectBtnText) selectBtnText.textContent = `Load "${handle.name}"`;

    if (!hasTracks) {
        showIntroOnly();
        // Kick off a background scan when a saved folder handle exists but the
        // cache hasn't been populated yet (e.g. first visit after a reload where
        // the startup scan was silently denied permission).
        if (!window.localFilesScanInProgress && !window.localFilesCache) {
            window.refreshLocalMediaFolder?.();
        }
        return;
    }

    if (introDiv) introDiv.style.display = 'none';
    if (headerDiv) {
        headerDiv.style.display = 'flex';
        const titleEl = headerDiv.querySelector('h3');
        if (titleEl) titleEl.textContent = `Local Files (${tracks.length})`;
    }

    const albums = getLocalAlbums(tracks);
    if (summaryEl) {
        summaryEl.textContent = `${albums.length} ${albums.length === 1 ? 'album' : 'albums'} • ${tracks.length} ${tracks.length === 1 ? 'song' : 'songs'}`;
    }

    if (view === 'albums' && albumsContainer) {
        if (listContainer) {
            listContainer.style.display = 'none';
            listContainer.innerHTML = '';
        }
        albumsContainer.style.display = '';
        albumsContainer.innerHTML = albums.map((album) => createLocalAlbumCardHTML(album)).join('');
    } else if (activeUi) {
        if (albumsContainer) {
            albumsContainer.style.display = 'none';
            albumsContainer.innerHTML = '';
        }
        if (listContainer) {
            listContainer.style.display = '';
            await activeUi.renderListWithTracks(listContainer, tracks, true);
        }
    }
}

function resetAlbumImageElement(imageEl) {
    if (!imageEl) return null;
    if (imageEl.tagName === 'VIDEO') {
        const img = document.createElement('img');
        img.crossOrigin = 'anonymous';
        img.referrerPolicy = 'no-referrer';
        img.id = imageEl.id;
        img.className = imageEl.className;
        img.alt = '';
        imageEl.replaceWith(img);
        return img;
    }
    return imageEl;
}

function hideAlbumExtraSections() {
    for (const id of [
        'album-section-more-albums',
        'album-section-eps',
        'album-section-similar-artists',
        'album-section-similar-albums',
    ]) {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
    }
}

const TRACKLIST_HEADER_HTML = `
    <div class="track-list-header">
        <span style="width: 40px; text-align: center;">#</span>
        <span>Title</span>
        <span class="duration-header">Duration</span>
        <span style="display: flex; justify-content: flex-end; opacity: 0.8;">Menu</span>
    </div>
`;

/**
 * Render a local album on the built-in album page (`/local-album/<id>`).
 * @param {object} ui UIRenderer instance
 * @param {string} albumId Local album id
 */
export async function renderLocalAlbumPage(ui, albumId) {
    await ui.showPage('album');

    const pageEl = document.getElementById('page-album');
    pageEl?.classList.add('local-album-page');
    pageEl?.classList.remove('local-album-not-found');

    const titleEl = document.getElementById('album-detail-title');
    const metaEl = document.getElementById('album-detail-meta');
    const prodEl = document.getElementById('album-detail-producer');
    const rateCriticsEl = document.getElementById('album-detail-ratings-critics');
    const rateUsersEl = document.getElementById('album-detail-ratings-users');
    const tracklistContainer = document.getElementById('album-detail-tracklist');
    const playBtn = document.getElementById('play-album-btn');
    const shuffleBtn = document.getElementById('shuffle-album-btn');
    const mixBtn = document.getElementById('album-mix-btn');
    let imageEl = document.getElementById('album-detail-image');

    if (!imageEl || !titleEl || !metaEl || !prodEl || !tracklistContainer) {
        console.warn('Album page elements missing; skipping local album render.');
        return;
    }

    imageEl = resetAlbumImageElement(imageEl);
    imageEl.src = '';
    imageEl.style.backgroundColor = 'var(--muted)';
    titleEl.innerHTML = '<div class="skeleton" style="height: 48px; width: 280px; max-width: 80%;"></div>';
    metaEl.innerHTML = '<div class="skeleton" style="height: 16px; width: 200px; max-width: 80%;"></div>';
    prodEl.innerHTML = '';
    if (rateCriticsEl) rateCriticsEl.textContent = '';
    if (rateUsersEl) rateUsersEl.textContent = '';
    if (playBtn) {
        playBtn.disabled = false;
        playBtn.innerHTML = `${SVG_PLAY(20)}<span>Play Album</span>`;
    }
    if (shuffleBtn) shuffleBtn.disabled = false;
    if (mixBtn) mixBtn.style.display = 'none';
    hideAlbumExtraSections();
    tracklistContainer.innerHTML = `${TRACKLIST_HEADER_HTML}${ui.createSkeletonTracks(10, false)}`;

    const tracks = await ensureLocalTracksLoaded();
    const albums = groupLocalTracksIntoAlbums(tracks);
    const album = albums.find((item) => item.id === albumId);

    if (!album) {
        pageEl?.classList.add('local-album-not-found');
        imageEl.src = LOCAL_ALBUM_DEFAULT_COVER;
        imageEl.style.backgroundColor = '';
        titleEl.textContent = 'Local album not found';
        metaEl.textContent = 'This album is not in your local library right now.';
        prodEl.textContent = 'Open Library → Local Files and load your music folder to scan it again.';
        tracklistContainer.innerHTML = createPlaceholder('Local album not found.');
        ui.setPageBackground(null);
        ui.resetVibrantColor?.();
        document.title = 'Local album not found';
        return;
    }

    const coverUrl = album.cover || LOCAL_ALBUM_DEFAULT_COVER;
    const hasRealCover = coverUrl !== LOCAL_ALBUM_DEFAULT_COVER;
    imageEl.src = coverUrl;
    imageEl.onerror = () => {
        imageEl.onerror = null;
        imageEl.src = LOCAL_ALBUM_DEFAULT_COVER;
    };
    imageEl.style.backgroundColor = '';

    if (hasRealCover) {
        ui.setPageBackground(coverUrl);
        void ui.extractAndApplyColor(coverUrl);
    } else {
        ui.setPageBackground(null);
        ui.resetVibrantColor?.();
    }

    const explicitBadge = album.explicit ? '<span class="explicit-badge" title="Explicit">E</span>' : '';
    titleEl.innerHTML = `${escapeHtml(album.title)} ${explicitBadge}`;
    ui.adjustTitleFontSize(titleEl, album.title);

    const year = getReleaseYear(album.releaseDate);
    const totalDuration = calculateTotalDuration(album.tracks);
    metaEl.textContent = `${year ? `${year} • ` : ''}${album.tracks.length} ${album.tracks.length === 1 ? 'track' : 'tracks'} • ${formatDuration(totalDuration)}`;
    prodEl.innerHTML = `By ${escapeHtml(album.artist.name)} • Local files`;

    tracklistContainer.innerHTML = TRACKLIST_HEADER_HTML;
    await ui.renderListWithTracks(tracklistContainer, album.tracks, false, true, true, false);

    const moreAlbumsSection = document.getElementById('album-section-more-albums');
    const moreAlbumsContainer = document.getElementById('album-detail-more-albums');
    const moreAlbumsTitle = document.getElementById('album-title-more-albums');
    const artistKey = album.artist.name.trim().toLowerCase();
    const relatedAlbums = albums.filter(
        (item) => item.id !== album.id && item.artist.name.trim().toLowerCase() === artistKey
    );
    if (moreAlbumsSection && moreAlbumsContainer && relatedAlbums.length > 0) {
        if (moreAlbumsTitle) moreAlbumsTitle.textContent = `More local albums from ${album.artist.name}`;
        moreAlbumsContainer.innerHTML = relatedAlbums.map((item) => createLocalAlbumCardHTML(item)).join('');
        moreAlbumsSection.style.display = 'block';
    }

    document.title = `${album.title} - ${album.artist.name}`;
}

async function playLocalAlbum(albumId, { shuffle = false } = {}) {
    const player = playerRef;
    if (!player) return;
    const album = getLocalAlbumById(albumId);
    if (!album || album.tracks.length === 0) return;

    const tracks = shuffle ? [...album.tracks].sort(() => Math.random() - 0.5) : album.tracks;
    player.setQueue(tracks, 0);
    document.getElementById('shuffle-btn')?.classList.remove('active');
    player.shuffleActive = false;
    await player.playTrackFromQueue();
}

function getLocalAlbumIdFromPath() {
    const parts = window.location.pathname.split('/').filter(Boolean);
    if (parts[0] !== 'local-album' || !parts[1]) return null;
    try {
        return decodeURIComponent(parts[1]);
    } catch {
        return parts[1];
    }
}

function isLocalAlbumPageActive() {
    const pageEl = document.getElementById('page-album');
    return Boolean(pageEl?.classList.contains('active') && pageEl.classList.contains('local-album-page'));
}

function handleDocumentClickCapture(event) {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const viewButton = target.closest('[data-local-view]');
    if (viewButton) {
        event.preventDefault();
        event.stopPropagation();
        setLocalLibraryView(viewButton.dataset.localView);
        if (uiRef) {
            void renderLocalLibrary(uiRef, document.getElementById('library-local-container'));
        }
        return;
    }

    const albumCard = target.closest('.local-album-card');
    if (albumCard) {
        event.preventDefault();
        event.stopPropagation();
        const albumId = albumCard.dataset.localAlbumId;
        if (!albumId) return;
        if (target.closest('.local-album-play-btn')) {
            void playLocalAlbum(albumId);
        } else {
            navigate(`/local-album/${encodeURIComponent(albumId)}`);
        }
        return;
    }

    if (!isLocalAlbumPageActive()) return;

    const actionTarget = target.closest(
        '#play-album-btn, #shuffle-album-btn, #download-album-btn, #add-album-to-playlist-btn, #like-album-btn, #album-menu-btn, #album-mix-btn'
    );
    if (!actionTarget) return;

    event.preventDefault();
    event.stopPropagation();

    if (actionTarget.id === 'play-album-btn') {
        const albumId = getLocalAlbumIdFromPath();
        if (albumId) void playLocalAlbum(albumId);
    } else if (actionTarget.id === 'shuffle-album-btn') {
        const albumId = getLocalAlbumIdFromPath();
        if (albumId) void playLocalAlbum(albumId, { shuffle: true });
    }
}

/**
 * Install delegated handlers for local album cards, view toggles and the local
 * album page header buttons. Called once from app.js after UI init.
 */
export function setupLocalAlbumInteractions(player, ui) {
    playerRef = player;
    uiRef = ui;
    if (interactionsInitialized) return;
    interactionsInitialized = true;

    // Capture phase so local albums/controls are handled before the API album
    // handlers in events.js / app.js see the click.
    document.addEventListener('click', handleDocumentClickCapture, true);

    document.addEventListener(
        'contextmenu',
        (event) => {
            const target = event.target instanceof Element ? event.target : null;
            if (target?.closest('.local-album-card')) {
                event.preventDefault();
                event.stopPropagation();
            }
        },
        true
    );

    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        const target = event.target instanceof Element ? event.target : null;
        const albumCard = target?.closest('.local-album-card');
        if (!albumCard || target !== albumCard) return;
        event.preventDefault();
        const albumId = albumCard.dataset.localAlbumId;
        if (albumId) navigate(`/local-album/${encodeURIComponent(albumId)}`);
    });
}
