// Global state
let releaseNotes = []; // Array of all individual updates
let activeFilter = 'all';
let searchQuery = '';
let lastFetchedTimestamp = null;
let syncTimer = null;

// Categories configuration: colors, icons, names
const categoryConfigs = {
    'feature': {
        name: 'Feature',
        icon: 'sparkles',
        badgeClass: 'badge-feature',
        color: 'var(--color-feature)'
    },
    'announcement': {
        name: 'Announcement',
        icon: 'megaphone',
        badgeClass: 'badge-announcement',
        color: 'var(--color-announcement)'
    },
    'issue': {
        name: 'Issue',
        icon: 'alert-triangle',
        badgeClass: 'badge-issue',
        color: 'var(--color-issue)'
    },
    'deprecated': {
        name: 'Deprecated',
        icon: 'trash-2',
        badgeClass: 'badge-deprecated',
        color: 'var(--color-deprecated)'
    },
    'changed': {
        name: 'Changed',
        icon: 'refresh-cw',
        badgeClass: 'badge-changed',
        color: 'var(--color-changed)'
    },
    'general': {
        name: 'General Update',
        icon: 'book-open',
        badgeClass: 'badge-general',
        color: 'var(--color-general)'
    }
};

// DOM Elements
const elements = {
    btnRefresh: document.getElementById('btn-refresh'),
    syncStatus: document.getElementById('sync-status'),
    searchInput: document.getElementById('search-input'),
    btnClearSearch: document.getElementById('btn-clear-search'),
    filterChips: document.getElementById('filter-chips'),
    notesFeed: document.getElementById('notes-feed'),
    loadingSkeleton: document.getElementById('loading-skeleton'),
    errorState: document.getElementById('error-state'),
    errorMessage: document.getElementById('error-message'),
    btnRetry: document.getElementById('btn-retry'),
    emptyState: document.getElementById('empty-state'),
    btnResetFilters: document.getElementById('btn-reset-filters'),
    
    // Modal
    composerModal: document.getElementById('composer-modal'),
    modalClose: document.getElementById('modal-close'),
    tweetTextarea: document.getElementById('tweet-textarea'),
    charCounter: document.getElementById('char-counter'),
    charProgressBar: document.getElementById('char-progress-bar'),
    tweetWarning: document.getElementById('tweet-warning'),
    btnCancelTweet: document.getElementById('btn-cancel-tweet'),
    btnPostTweet: document.getElementById('btn-post-tweet')
};

// Initialize Application
document.addEventListener('DOMContentLoaded', () => {
    fetchReleaseNotes();
    setupEventListeners();
});

// Setup Event Listeners
function setupEventListeners() {
    // Refresh button
    elements.btnRefresh.addEventListener('click', () => {
        fetchReleaseNotes(true);
    });
    
    // Retry button in error state
    elements.btnRetry.addEventListener('click', () => {
        fetchReleaseNotes(true);
    });
    
    // Reset filters button in empty state
    elements.btnResetFilters.addEventListener('click', resetFilters);
    
    // Search input typing
    elements.searchInput.addEventListener('input', (e) => {
        searchQuery = e.target.value.toLowerCase().trim();
        elements.btnClearSearch.style.display = searchQuery ? 'flex' : 'none';
        applyFiltersAndRender();
    });
    
    // Clear search button
    elements.btnClearSearch.addEventListener('click', () => {
        elements.searchInput.value = '';
        searchQuery = '';
        elements.btnClearSearch.style.display = 'none';
        applyFiltersAndRender();
    });
    
    // Category chips
    elements.filterChips.addEventListener('click', (e) => {
        const chip = e.target.closest('.chip');
        if (!chip) return;
        
        // Remove active class from previous
        elements.filterChips.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        
        activeFilter = chip.dataset.filter;
        applyFiltersAndRender();
    });
    
    // Modal Events
    elements.modalClose.addEventListener('click', closeModal);
    elements.btnCancelTweet.addEventListener('click', closeModal);
    
    // Close modal by clicking overlay
    elements.composerModal.addEventListener('click', (e) => {
        if (e.target === elements.composerModal) closeModal();
    });
    
    // Live tweet character counting
    elements.tweetTextarea.addEventListener('input', updateCharCounter);
    
    // Post Tweet
    elements.btnPostTweet.addEventListener('click', postTweet);
}

// Fetch Notes from API
async function fetchReleaseNotes(forceRefresh = false) {
    showLoadingState();
    
    try {
        const url = `/api/release-notes${forceRefresh ? '?refresh=true' : ''}`;
        const response = await fetch(url);
        const result = await response.json();
        
        if (!result.success) {
            throw new Error(result.error || 'Server returned unsuccessful response');
        }
        
        // Process and parse XML content details into individual structured updates
        processFeedEntries(result.data);
        
        lastFetchedTimestamp = result.last_fetched;
        startSyncTimer();
        
        hideStates();
        applyFiltersAndRender();
    } catch (error) {
        console.error('Failed to load release notes:', error);
        showErrorState(error.message);
    }
}

// Process entries
function processFeedEntries(entries) {
    releaseNotes = [];
    let idCounter = 0;
    
    entries.forEach(entry => {
        const dateStr = entry.title; // e.g., "June 22, 2026"
        const link = entry.link;
        const entryHtml = entry.content;
        
        // Parse HTML content to separate individual notes by h3 tags
        const parser = new DOMParser();
        const doc = parser.parseFromString(entryHtml, 'text/html');
        
        let currentType = 'general';
        let currentContentElements = [];
        
        const childNodes = Array.from(doc.body.childNodes);
        
        childNodes.forEach((node) => {
            if (node.nodeType === Node.ELEMENT_NODE && node.tagName.toLowerCase() === 'h3') {
                // If there's pending content under the previous category, save it
                if (currentContentElements.length > 0) {
                    saveUpdate(idCounter++, dateStr, currentType, currentContentElements, link);
                    currentContentElements = [];
                }
                
                // Set the category for the next block
                const h3Text = node.textContent.trim().toLowerCase();
                currentType = categoryConfigs[h3Text] ? h3Text : 'general';
            } else {
                currentContentElements.push(node);
            }
        });
        
        // Save the final block
        if (currentContentElements.length > 0) {
            saveUpdate(idCounter++, dateStr, currentType, currentContentElements, link);
        }
    });
}

// Helper to save parsed update
function saveUpdate(id, date, category, elements, link) {
    // Generate clean outerHTML representation
    const htmlContent = elements.map(el => {
        if (el.nodeType === Node.ELEMENT_NODE) {
            return el.outerHTML;
        }
        return el.textContent;
    }).join('').trim();
    
    if (!htmlContent) return; // Skip empty blocks
    
    releaseNotes.push({
        id: `update-${id}`,
        date: date,
        category: category,
        html: htmlContent,
        link: link
    });
}

// Apply Search Query and Category Filter, then render
function applyFiltersAndRender() {
    let filtered = releaseNotes;
    
    // 1. Filter by category chip
    if (activeFilter !== 'all') {
        filtered = filtered.filter(note => note.category === activeFilter);
    }
    
    // 2. Filter by search text
    if (searchQuery) {
        filtered = filtered.filter(note => {
            const rawText = stripHtml(note.html).toLowerCase();
            const dateText = note.date.toLowerCase();
            const categoryText = note.category.toLowerCase();
            return rawText.includes(searchQuery) || dateText.includes(searchQuery) || categoryText.includes(searchQuery);
        });
    }
    
    // Render Results
    renderNotes(filtered);
}

// Render release notes UI
function renderNotes(notes) {
    elements.notesFeed.innerHTML = '';
    
    if (notes.length === 0) {
        elements.emptyState.style.display = 'flex';
        elements.notesFeed.style.display = 'none';
        return;
    }
    
    elements.emptyState.style.display = 'none';
    elements.notesFeed.style.display = 'flex';
    
    // Group updates by date
    const grouped = {};
    notes.forEach(note => {
        if (!grouped[note.date]) {
            grouped[note.date] = [];
        }
        grouped[note.date].push(note);
    });
    
    // Generate timeline
    for (const [date, items] of Object.entries(grouped)) {
        const dateGroup = document.createElement('div');
        dateGroup.className = 'date-group';
        
        // Group Header (Dot + Date)
        const header = document.createElement('div');
        header.className = 'date-group-header';
        header.innerHTML = `
            <div class="date-dot"></div>
            <h2 class="date-title">${date}</h2>
        `;
        dateGroup.appendChild(header);
        
        // Group Cards Container
        const cardsContainer = document.createElement('div');
        cardsContainer.className = 'date-cards-container';
        
        items.forEach(item => {
            const card = createUpdateCard(item);
            cardsContainer.appendChild(card);
        });
        
        dateGroup.appendChild(cardsContainer);
        elements.notesFeed.appendChild(dateGroup);
    }
    
    // Re-initialize lucide icons for dynamically added HTML
    lucide.createIcons();
}

// Create Card DOM Element
function createUpdateCard(item) {
    const card = document.createElement('article');
    card.className = 'update-card';
    card.id = item.id;
    
    const config = categoryConfigs[item.category] || categoryConfigs['general'];
    
    card.innerHTML = `
        <div class="card-meta">
            <div class="card-category">
                <i data-lucide="${config.icon}" style="color: ${config.color}" class="category-icon"></i>
                <span class="badge ${config.badgeClass}">${config.name}</span>
            </div>
            <div class="card-actions">
                <a href="${item.link}" target="_blank" rel="noopener noreferrer" class="btn-card-tweet" title="View Source Docs">
                    <i data-lucide="external-link"></i>
                </a>
            </div>
        </div>
        <div class="card-content">
            ${item.html}
        </div>
        <div class="card-share-row">
            <button class="btn-card-tweet btn-share-x" data-id="${item.id}">
                <svg viewBox="0 0 24 24" fill="currentColor">
                    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
                </svg>
                <span>Share update</span>
            </button>
        </div>
    `;
    
    // Bind Tweet button inside this specific card
    card.querySelector('.btn-share-x').addEventListener('click', () => {
        openTweetComposer(item);
    });
    
    return card;
}

// Open X/Twitter Composer Modal
function openTweetComposer(item) {
    const rawText = stripHtml(item.html).replace(/\s+/g, ' ').trim();
    
    // Construct default formatted text for Tweet
    const header = `📢 BigQuery Release Note (${item.date})\n\n`;
    const typeLabel = `🔹 ${item.category.toUpperCase()}: `;
    const linkStr = `\n\n🔗 ${item.link}`;
    
    // Calculate space left for the update snippet
    const maxSnippetLength = 280 - (header.length + typeLabel.length + linkStr.length);
    let snippet = rawText;
    
    if (rawText.length > maxSnippetLength) {
        snippet = rawText.substring(0, maxSnippetLength - 4) + '...';
    }
    
    const defaultTweet = `${header}${typeLabel}${snippet}${linkStr}`;
    
    elements.tweetTextarea.value = defaultTweet;
    updateCharCounter();
    
    // Open modal
    elements.composerModal.classList.add('open');
    elements.tweetTextarea.focus();
}

// Close Modal
function closeModal() {
    elements.composerModal.classList.remove('open');
}

// Live Character Counter and Validation
function updateCharCounter() {
    const text = elements.tweetTextarea.value;
    const len = text.length;
    
    elements.charCounter.textContent = len;
    
    // Calculate percentage for progress bar
    const percentage = Math.min((len / 280) * 100, 100);
    elements.charProgressBar.style.width = `${percentage}%`;
    
    // Color status shifts based on limit
    elements.charProgressBar.className = 'progress-bar-fill';
    if (len > 280) {
        elements.charProgressBar.classList.add('error');
        elements.tweetWarning.style.display = 'inline-flex';
        elements.btnPostTweet.disabled = true;
    } else if (len > 240) {
        elements.charProgressBar.classList.add('warning');
        elements.tweetWarning.style.display = 'none';
        elements.btnPostTweet.disabled = false;
    } else {
        elements.tweetWarning.style.display = 'none';
        elements.btnPostTweet.disabled = false;
    }
}

// Redirect to Web Intent
function postTweet() {
    const tweetText = elements.tweetTextarea.value;
    if (tweetText.length > 280) return;
    
    const intentUrl = `https://x.com/intent/tweet?text=${encodeURIComponent(tweetText)}`;
    window.open(intentUrl, '_blank');
    closeModal();
}

// Reset filters
function resetFilters() {
    elements.searchInput.value = '';
    searchQuery = '';
    elements.btnClearSearch.style.display = 'none';
    
    elements.filterChips.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
    elements.filterChips.querySelector('[data-filter="all"]').classList.add('active');
    activeFilter = 'all';
    
    applyFiltersAndRender();
}

// Sync timer logic
function startSyncTimer() {
    if (syncTimer) clearInterval(syncTimer);
    
    updateSyncStatusText();
    syncTimer = setInterval(updateSyncStatusText, 30000);
}

function updateSyncStatusText() {
    if (!lastFetchedTimestamp) return;
    
    const secondsAgo = Math.floor((Date.now() - (lastFetchedTimestamp * 1000)) / 1000);
    
    if (secondsAgo < 5) {
        elements.syncStatus.textContent = 'Synced just now';
    } else if (secondsAgo < 60) {
        elements.syncStatus.textContent = `Synced ${secondsAgo}s ago`;
    } else {
        const minutes = Math.floor(secondsAgo / 60);
        elements.syncStatus.textContent = `Synced ${minutes}m ago`;
    }
}

// View states helper
function showLoadingState() {
    elements.loadingSkeleton.style.display = 'block';
    elements.notesFeed.style.display = 'none';
    elements.errorState.style.display = 'none';
    elements.emptyState.style.display = 'none';
    
    elements.btnRefresh.disabled = true;
    elements.btnRefresh.classList.add('loading');
}

function showErrorState(msg) {
    elements.loadingSkeleton.style.display = 'none';
    elements.notesFeed.style.display = 'none';
    elements.emptyState.style.display = 'none';
    elements.errorState.style.display = 'flex';
    
    elements.errorMessage.textContent = msg;
    
    elements.btnRefresh.disabled = false;
    elements.btnRefresh.classList.remove('loading');
}

function hideStates() {
    elements.loadingSkeleton.style.display = 'none';
    elements.errorState.style.display = 'none';
    
    elements.btnRefresh.disabled = false;
    elements.btnRefresh.classList.remove('loading');
}

// Helper to strip HTML
function stripHtml(html) {
    const tmp = document.createElement("DIV");
    tmp.innerHTML = html;
    return tmp.textContent || tmp.innerText || "";
}
