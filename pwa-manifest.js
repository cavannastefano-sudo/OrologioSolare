(function () {
    const currentUrl = new URL(window.location.href);
    const pagePath = currentUrl.pathname + currentUrl.search;
    const baseScope = new URL('./', currentUrl).pathname;

    const rawTitle = (document.title || 'SunClock24').trim();
    let shortName = rawTitle;
    if (rawTitle.includes(' - ')) {
        shortName = rawTitle.split(' - ').pop().trim();
    }
    if (shortName.length > 16) {
        shortName = shortName.slice(0, 16).trim();
    }

    const themeMeta = document.querySelector('meta[name="theme-color"]');
    const themeColor = themeMeta ? themeMeta.getAttribute('content') : '#000000';

    const iconHref = new URL('IMG_20260808_102945.jpg', currentUrl).href;

    const dynamicManifest = {
        id: pagePath,
        name: rawTitle,
        short_name: shortName || rawTitle,
        start_url: currentUrl.href,
        scope: baseScope,
        display: 'standalone',
        background_color: themeColor,
        theme_color: themeColor,
        icons: [
            {
                src: iconHref,
                sizes: '192x192',
                type: 'image/jpeg',
                purpose: 'any maskable'
            },
            {
                src: iconHref,
                sizes: '512x512',
                type: 'image/jpeg',
                purpose: 'any maskable'
            }
        ]
    };

    const blob = new Blob([JSON.stringify(dynamicManifest)], { type: 'application/manifest+json' });
    const manifestUrl = URL.createObjectURL(blob);

    let linkEl = document.querySelector('link[rel="manifest"]');
    if (!linkEl) {
        linkEl = document.createElement('link');
        linkEl.rel = 'manifest';
        document.head.appendChild(linkEl);
    }
    linkEl.href = manifestUrl;
})();
