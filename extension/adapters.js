(() => {
  const C = globalThis.NarutoCore;
  function isVisible(el, autohide = null) {
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true' || el.closest('[hidden], [aria-hidden="true"], [inert]')) return false;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    for (let node = el; node instanceof Element; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      if (!autohide?.contains(node) && (Number(style.opacity) === 0 || style.pointerEvents === 'none')) return false;
    }
    return true;
  }
  function firstVisible(selector) { return Array.from(document.querySelectorAll(selector)).find(el => isVisible(el)) ?? null; }
  const netflix = {
    id: 'netflix',
    read() {
      const videoId = location.pathname.match(/^\/watch\/(\d+)/)?.[1];
      if (!videoId) return null;
      const title = document.querySelector('.video-title h4, .player-status-main-title');
      const known = C.catalogEntry(globalThis.NarutoNetflixCatalog, videoId);
      const visibleSeries = C.identifySeries(title?.textContent);
      // The catalog identity works even when the player hides its title controls.
      const series = visibleSeries ?? known?.series;
      if (!series) return null;
      // Position belongs to the title's siblings, never the whole page or recommendations.
      let position = C.parsePosition(Array.from(title?.parentElement.children ?? []).filter(el => el !== title).map(el => el.textContent).join(' '));
      if (known) {
        // Wait for stale player metadata after a route change to catch up.
        if ((title && visibleSeries !== known.series) || (position && (position.season !== null && position.season !== known.season || ![known.episode, known.localEpisode].includes(position.episode)))) return null;
        if (!title && !Array.from(document.querySelectorAll('video')).some(v => v.readyState >= 1)) return null;
        position ??= { season:known.season, episode:known.localEpisode };
        return { series, position, route:location.pathname, absolute:known.episode, identification:'catalog', videoId };
      }
      // A missing season must never reuse an unlabelled offset across Netflix seasons.
      if (position?.season === null) position = null;
      // Netflix uses the same title for One Piece's anime and live-action editions.
      // Unknown IDs require confirmation per route, preventing reuse across editions.
      const mappingScope = globalThis.NarutoData?.series[series]?.netflixRequiresEpisodeConfirmation ? location.pathname : null;
      return { series, position, route: location.pathname, absolute: null, mappingScope };
    },
    intro: () => firstVisible('[data-uia="player-skip-intro"]'),
    recap: () => firstVisible('[data-uia="player-skip-recap"]'),
    endNext: () => firstVisible('[data-uia*="next-episode-seamless-button"]'),
    fillerNext: () => firstVisible('[data-uia="control-next"], button[aria-label="Next Episode"], button[aria-label="Siguiente episodio"], button[aria-label="Siguiente capítulo"]'),
    targetRoute(state, target) {
      if (state.identification !== 'catalog' || target <= state.episode) return null;
      const id = C.catalogVideoId(globalThis.NarutoNetflixCatalog, state.series, target);
      return id ? `/watch/${id}` : null;
    },
    navigate: route => location.assign(route)
  };
  const crunchySeriesIds = { GYQ4MW246: 'naruto-shippuden', GY9PJ5KWR: 'naruto' };
  const crunchyTestIds = {
    intro: 'skip-intro-button', recap: 'skip-recap-button', credits: 'skip-credits-button', next: 'next-episode-button'
  };
  const crunchyLabels = {
    intro: /^(?:skip (?:intro|opening)|(?:saltar|omitir) (?:la )?(?:intro|introduccion)|pular (?:a )?abertura)$/,
    recap: /^(?:skip recap|(?:saltar|omitir) (?:el )?resumen|pular (?:o )?resumo)$/,
    credits: /^(?:skip credits|(?:saltar|omitir) (?:los )?creditos|pular (?:os )?creditos)$/,
    next: /^(?:next episode|play next episode|siguiente (?:episodio|capitulo)|(?:episodio|capitulo) siguiente|proximo episodio)$/
  };
  function crunchyId(url, type) {
    if (typeof url !== 'string' || !url) return null;
    try {
      const parsed = new URL(url, location.href);
      if (parsed.origin !== location.origin) return null;
      return parsed.pathname.match(new RegExp(`/${type}/([A-Z0-9]+)(?:/|$)`, 'i'))?.[1].toUpperCase() ?? null;
    } catch { return null; }
  }
  function crunchyMetadata(episodeId) {
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const data = JSON.parse(script.textContent);
        if (data?.['@type'] === 'TVEpisode' && crunchyId(data.url ?? data['@id'], 'watch') === episodeId) return data;
      } catch { /* A page can include unrelated or malformed JSON-LD. */ }
    }
    return null;
  }
  function crunchyControl(type, canClick = isVisible) {
    const player = document.querySelector('.video-player-wrapper') ?? document;
    for (const el of player.querySelectorAll('button, [role="button"], a[data-testid="next-episode-button"]')) {
      const labelIds = el.getAttribute('aria-labelledby')?.trim().split(/\s+/) ?? [];
      const label = labelIds.map(id => document.getElementById(id)?.textContent).join(' ');
      const labels = [el.getAttribute('aria-label'), el.getAttribute('title'), label, el.textContent];
      if ((el.getAttribute('data-testid') === crunchyTestIds[type] || labels.some(text => crunchyLabels[type].test(C.normalize(text)))) && canClick(el)) return el;
    }
    return null;
  }
  function canClickCrunchyNext(el) {
    // Crunchyroll fades the permanent Next control when the cursor leaves.
    const autohide = el?.getAttribute('data-testid') === crunchyTestIds.next ? el.closest('[data-testid="bottom-controls-autohide"]') : null;
    return isVisible(el, autohide) && !el.matches(':disabled') && !el.closest('[aria-disabled="true"]');
  }
  const crunchyroll = {
    id: 'crunchyroll',
    read() {
      const episodeId = crunchyId(location.href, 'watch');
      if (!episodeId) return null;
      const metadata = crunchyMetadata(episodeId);
      const info = document.querySelector('.erc-current-media-info');
      const parentTitle = info?.querySelector('[data-t="show-title-link"]') ?? document.querySelector('[data-testid="current-media-parent-title"]');
      const seriesRef = metadata?.partOfSeries;
      const seriesId = crunchyId(seriesRef?.['@id'] ?? seriesRef?.url ?? parentTitle?.closest('a[href]')?.getAttribute('href'), 'series');
      const knownSeries = crunchySeriesIds[seriesId];
      const series = knownSeries ?? C.identifySeries(seriesRef?.name ?? parentTitle?.textContent);
      if (!series) return null;
      // Crunchyroll may store a season-relative episodeNumber (8 for Shippuden E303).
      const name = typeof metadata?.name === 'string' ? metadata.name : '';
      const displayedName = knownSeries && name.includes(' | ') ? name.slice(name.indexOf(' | ') + 3) : name;
      const episodeTitle = info?.querySelector('h1.title') ?? document.querySelector('[data-testid="current-media-episode-number"]');
      const structuredPosition = C.parsePosition(displayedName);
      const pagePosition = C.parsePosition(episodeTitle?.textContent);
      // Keep existing mappings when both sources identify the same episode.
      const displayed = !structuredPosition || pagePosition?.episode === structuredPosition.episode ? pagePosition : structuredPosition;
      const season = Number(metadata?.partOfSeason?.seasonNumber);
      const episode = Number(metadata?.episodeNumber);
      const position = displayed ?? (Number.isInteger(season) && season > 0 && Number.isInteger(episode) && episode > 0 ? { season, episode } : null);
      const absolute = knownSeries && displayed?.season === null && C.classify(globalThis.NarutoData, series, displayed.episode) ? displayed.episode : null;
      return { series, position, route: location.pathname, absolute };
    },
    intro: () => crunchyControl('intro'),
    recap: () => crunchyControl('recap'),
    canClickEndNext: canClickCrunchyNext,
    endNext() {
      if (!crunchyControl('credits') && !document.querySelector('video')?.ended) return null;
      return crunchyControl('next') ?? crunchyControl('next', canClickCrunchyNext);
    },
    fillerNext(state, target) {
      if (state.episode + 1 > target) return null;
      const container = document.querySelector('[data-t="next-episode"], [data-testid="next-episode"]');
      const current = crunchyId(location.href, 'watch');
      const links = Array.from(container?.querySelectorAll('a[href]') ?? [], link => ({ link, id: crunchyId(link.getAttribute('href'), 'watch') }));
      const valid = links.filter(({ id }) => id && id !== current);
      const verified = valid.filter(({ link }) => {
        const position = C.parsePosition(link.getAttribute('aria-label')) ?? C.parsePosition(link.textContent);
        return position?.episode === state.position?.episode + 1;
      });
      const ids = new Set(verified.map(({ id }) => id));
      if (ids.size !== 1) return null;
      // Multiple links can share one card. Prefer its visible heading when it has the same destination.
      const matches = valid.filter(({ id }) => ids.has(id));
      return matches.find(({ link }) => link.matches('a.title') && isVisible(link))?.link ?? matches.find(({ link }) => isVisible(link))?.link ?? null;
    }
  };
  globalThis.NarutoAdapters = { netflix, crunchyroll, isVisible };
})();
