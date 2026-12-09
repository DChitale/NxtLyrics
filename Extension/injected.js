"use strict";
(() => {
  // src/extension/types.ts
  var EventError = class extends Error {
    constructor() {
      super();
      this.name = "EventError";
    }
  };
  var defaultPlayer = {
    id: 0,
    name: "",
    title: "",
    artist: "",
    album: "",
    cover: "",
    state: 2 /* STOPPED */,
    duration: 0,
    position: 0,
    volume: 100,
    rating: 0,
    repeat: 1 /* NONE */,
    shuffle: false,
    ratingSystem: 0 /* NONE */,
    availableRepeat: 1 /* NONE */,
    canSetState: false,
    canSkipPrevious: false,
    canSkipNext: false,
    canSetPosition: false,
    canSetVolume: false,
    canSetRating: false,
    canSetRepeat: false,
    canSetShuffle: false,
    createdAt: 0,
    updatedAt: 0,
    activeAt: 0
  };

  // src/utils/misc.ts
  function getMediaSessionCover() {
    if (!navigator.mediaSession.metadata?.artwork || !navigator.mediaSession.metadata?.artwork.length) return "";
    const biggestImage = navigator.mediaSession.metadata.artwork.reduce((a, b) => {
      const aSize = parseInt(a.sizes?.split("x")[1] || "0");
      const bSize = parseInt(b.sizes?.split("x")[1] || "0");
      return bSize - aSize > 0 ? b : a;
    }, navigator.mediaSession.metadata.artwork[0]);
    return biggestImage.src;
  }
  function capitalize(str) {
    return str.toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());
  }
  var convertTimeToSeconds = (time) => {
    const arr = time.split(":");
    if (arr.length >= 2) {
      const seconds = parseInt(arr[arr.length - 1]) ?? 0;
      const minutes = (parseInt(arr[arr.length - 2]) ?? 0) * 60;
      const hours = (arr.length > 2 ? parseInt(arr[0]) ?? 0 : 0) * 3600;
      return hours + minutes + seconds;
    }
    return 0;
  };

  // src/utils/settings.ts
  var defaultSettings = {
    useGeneric: false,
    useGenericList: false,
    isListBlocked: false,
    genericList: ["streamable.com", "www.adultswim.com"],
    customAdapters: [],
    enabledBuiltInAdapters: ["Rainmeter Adapter"],
    disabledSites: [],
    useTelemetry: false,
    useDesktopPlayers: true,
    enabledSanitizationId: ["sanitizeArtist"],
    rejectedPermissions: false,
    /* Site Settings */
    YouTubeSkipChapters: false
  };

  // src/utils/sw.ts
  function _sendSwMessage(message, defaultValue) {
    return new Promise((resolve) => {
      if (typeof chrome === "undefined" || !chrome.runtime?.id) {
        resolve(defaultValue);
        return;
      }
      chrome.runtime.sendMessage(message, (response) => {
        resolve(response);
      });
    });
  }
  var ServiceWorkerUtils = {
    resetOutdated: () => _sendSwMessage({ event: "resetOutdated" }),
    getSettings: () => _sendSwMessage({ event: "getSettings" }, defaultSettings),
    saveSettings: (settings) => _sendSwMessage({ event: "saveSettings", settings }),
    setColorScheme: (colorScheme) => _sendSwMessage({ event: "setColorScheme", colorScheme }),
    reloadSockets: () => _sendSwMessage({ event: "reloadSockets" }),
    getSocketInfo: () => _sendSwMessage({ event: "getSocketInfo" }),
    connectSocket: (port) => _sendSwMessage({ event: "connectSocket", port }),
    disconnectSocket: (port) => _sendSwMessage({ event: "disconnectSocket", port }),
    getGithubVersion: (gh) => _sendSwMessage({ event: "getGithubVersion", gh }, "Error"),
    sendEventResult: (eventSocketPort, eventId, eventResult) => _sendSwMessage({ event: "sendEventResult", eventSocketPort, eventId, eventResult }),
    getPortId: () => _sendSwMessage({ event: "getPortId" })
  };

  // src/extension/content/injected/utils.ts
  function _throw(_var) {
    if (_var) return _var;
    throw new EventError();
  }
  function createSiteInfo(info) {
    const handler = {
      get: function(target, prop) {
        const originalFunction = target[prop];
        if (typeof originalFunction === "function") {
          return function(...args) {
            let result = originalFunction.apply(target, args);
            if (originalFunction.name === "name" && result == "Generic") {
              result = capitalize(window.location.hostname.split(".").slice(-2).join("."));
            }
            if (typeof result === "number") {
              if (isNaN(result)) {
                if (originalFunction.name === "volume") result = 100;
                else result = 0;
              } else {
                result = Math.round(result);
              }
            } else if (typeof result === "string") {
              result = result.trim();
              result = result.replaceAll("\n", "");
            }
            return result;
          };
        }
        return originalFunction;
      }
    };
    const proxiedInfo = new Proxy(info, handler);
    return proxiedInfo;
  }
  var ratingUtils = {
    like: (site, rating, { toggleLike }) => {
      const currentRating = site.info.rating();
      if (rating >= 3 && currentRating !== 5) toggleLike();
      else if (rating < 3 && currentRating === 5) toggleLike();
    },
    likeDislike: (site, rating, { toggleLike, toggleDislike }) => {
      const currentRating = site.info.rating();
      if (rating === 0 && currentRating === 5) return toggleLike();
      else if (rating === 0 && currentRating === 1) return toggleDislike();
      if (rating >= 3 && currentRating !== 5) toggleLike();
      else if (rating < 3 && currentRating !== 1) toggleDislike();
    }
  };
  function setRepeat(button, repeatModeMap, currentRepeat, targetRepeat) {
    const currentModeIndex = repeatModeMap[currentRepeat];
    const targetModeIndex = repeatModeMap[targetRepeat];
    const clickCount = (targetModeIndex - currentModeIndex + 3) % 3;
    let i = 0;
    const clickWithDelay = () => {
      if (i < clickCount) {
        button.click();
        i++;
        setTimeout(clickWithDelay, 100);
      }
    };
    clickWithDelay();
  }
  function setStatePlayPauseButton(button, currentState, targetState) {
    const paused = currentState === 1 /* PAUSED */;
    if (paused && targetState === 2 /* STOPPED */) return;
    if (!paused && targetState === 0 /* PLAYING */) return;
    button.click();
  }
  function notDisabled(el) {
    if (!el) return false;
    return !el.disabled;
  }
  var _settings = defaultSettings;
  var InjectedUtils = {
    init: async () => {
      _settings = await ServiceWorkerUtils.getSettings();
    },
    getSettings: () => _settings
  };
  function createDefaultControls(site, overwrite) {
    return {
      ratingSystem: 0 /* NONE */,
      availableRepeat: 1 /* NONE */,
      canSetState: !!site.events.setState,
      canSkipPrevious: !!site.events.skipPrevious,
      canSkipNext: !!site.events.skipNext,
      canSetPosition: !!site.events.setPosition,
      canSetVolume: !!site.events.setVolume,
      canSetRating: !!site.events.setRating,
      canSetRepeat: !!site.events.setRepeat,
      canSetShuffle: !!site.events.setShuffle,
      ...overwrite
    };
  }
  function positionSecondsToPercent(site, seconds) {
    const duration = site.info.duration();
    if (duration === 0) return 0;
    return seconds / site.info.duration();
  }

  // src/extension/content/injected/sites/AppleMusic.ts
  var getMusicKit = () => window.MusicKit;
  var getInstance = () => getMusicKit()?.getInstance();
  var AppleMusic = {
    debug: {
      getMusicKit,
      getInstance
    },
    init: null,
    ready: () => !!getInstance(),
    info: createSiteInfo({
      name: () => "Apple Music",
      title: () => getInstance()?.nowPlayingItem?.attributes.name ?? "",
      artist: () => getInstance()?.nowPlayingItem?.attributes.artistName ?? "",
      album: () => getInstance()?.nowPlayingItem?.attributes.albumName ?? "",
      cover: () => {
        const artwork = getInstance()?.nowPlayingItem?.attributes.artwork;
        if (!artwork) return "";
        const url = getMusicKit()?.formatArtworkURL?.(artwork, 512, 512);
        if (url) return url;
        return "";
      },
      state: () => {
        const playbackState = getInstance()?.playbackState;
        switch (playbackState) {
          default:
          case 0:
          case 1:
            return 2 /* STOPPED */;
          case 2:
            return 0 /* PLAYING */;
          case 3:
            return 1 /* PAUSED */;
        }
      },
      position: () => getInstance()?.currentPlaybackTime ?? 0,
      duration: () => getInstance()?.currentPlaybackDuration ?? 0,
      volume: () => getInstance()?.volume * 100,
      rating: () => 0,
      repeat: () => {
        const mode = getInstance()?.repeatMode;
        switch (mode) {
          default:
          case 0:
            return 1 /* NONE */;
          case 1:
            return 4 /* ONE */;
          case 2:
            return 2 /* ALL */;
        }
      },
      shuffle: () => getInstance()?.shuffleMode == 1
    }),
    events: {
      setState: (state) => {
        switch (state) {
          case 2 /* STOPPED */:
            _throw(getInstance().play)();
            break;
          case 1 /* PAUSED */:
            _throw(getInstance().pause)();
            break;
          case 0 /* PLAYING */:
            _throw(getInstance().play)();
            break;
        }
      },
      skipPrevious: () => _throw(getInstance()?.skipToPreviousItem)(),
      skipNext: () => _throw(getInstance()?.skipToNextItem)(),
      setPosition: (seconds) => _throw(getInstance()?.seekToTime)(seconds),
      setVolume: (volume) => _throw(getInstance()).volume = volume / 100,
      setRating: null,
      setRepeat: (repeat) => {
        switch (repeat) {
          case 1 /* NONE */:
            _throw(getInstance()).repeatMode = 0;
            break;
          case 4 /* ONE */:
            _throw(getInstance()).repeatMode = 1;
            break;
          case 2 /* ALL */:
            _throw(getInstance()).repeatMode = 2;
            break;
        }
      },
      setShuffle: (shuffle) => _throw(getInstance()).shuffleMode = shuffle ? 1 : 0
    },
    controls: () => createDefaultControls(AppleMusic, {
      availableRepeat: 1 /* NONE */ | 2 /* ALL */ | 4 /* ONE */,
      ratingSystem: 0 /* NONE */,
      canSetState: getInstance()?.capabilities?.canPause ?? false,
      canSkipPrevious: getInstance()?.capabilities?.canSkipToPreviousItem ?? false,
      canSkipNext: getInstance()?.capabilities?.canSkipToNextItem ?? false,
      canSetPosition: getInstance()?.capabilities?.canSeek ?? false,
      canSetVolume: getInstance()?.capabilities?.canSetVolume ?? false,
      canSetRating: false,
      canSetRepeat: getInstance()?.capabilities?.canSetRepeatMode ?? false,
      canSetShuffle: getInstance()?.capabilities?.canSetShuffleMode ?? false
    })
  };
  var AppleMusic_default = AppleMusic;

  // src/extension/content/injected/sites/Bandcamp.ts
  var getPlayer = () => window.collectionPlayer.player2;
  var Bandcamp = {
    debug: {
      getPlayer
    },
    init: null,
    ready: () => !!document.querySelector("audio")?.src,
    info: createSiteInfo({
      name: () => "Bandcamp",
      title: () => getPlayer()?.currentTrack().trackData.title ?? "",
      artist: () => getPlayer()?.currentTrack().trackData.artist ?? "",
      album: () => getPlayer()?.currentTrack().title ?? "",
      cover: () => getPlayer()?.currentTrack().artURL ?? "",
      state: () => getPlayer()?.currentState() === "playing" ? 0 /* PLAYING */ : getPlayer()?.currentState() === "paused" ? 1 /* PAUSED */ : 2 /* STOPPED */,
      position: () => getPlayer()?.position() ?? 0,
      duration: () => getPlayer()?.duration() ?? 0,
      volume: () => getPlayer()?.volume() * 100,
      rating: () => 0,
      repeat: () => 1 /* NONE */,
      shuffle: () => false
    }),
    events: {
      setState: (state) => {
        if (state === 2 /* STOPPED */) return _throw(getPlayer()?.stop)();
        if (Bandcamp.info.state() === state) return;
        _throw(getPlayer()?.playPause)();
      },
      skipPrevious: () => _throw(getPlayer()?.prev)(),
      skipNext: () => _throw(getPlayer()?.next)(),
      setPosition: (seconds) => {
        _throw(getPlayer()?.seeking)(true);
        _throw(getPlayer()?.position)(seconds);
        _throw(getPlayer()?.seeking)(false);
      },
      setVolume: (volume) => _throw(getPlayer()?.volume)(volume / 100),
      setRating: null,
      setRepeat: null,
      setShuffle: null
    },
    controls: () => createDefaultControls(Bandcamp, {
      canSkipPrevious: getPlayer()?.hasPrev(),
      canSkipNext: getPlayer()?.hasNext()
    })
  };
  var Bandcamp_default = Bandcamp;

  // src/extension/content/injected/sites/Deezer.ts
  var getPlayer2 = () => window.dzPlayer;
  var Deezer = {
    debug: {
      getPlayer: getPlayer2
    },
    init: null,
    ready: () => !!navigator.mediaSession.metadata && !!document.querySelector(".track-link"),
    info: createSiteInfo({
      name: () => "Deezer",
      title: () => getPlayer2()?.getSongTitle() ?? "",
      artist: () => getPlayer2()?.getArtistName() ?? "",
      album: () => getPlayer2()?.getAlbumTitle() ?? "",
      cover: () => {
        const id = getPlayer2()?.getCover();
        if (id) return `https://e-cdns-images.dzcdn.net/images/cover/${id}/512x512-000000-80-0-0.jpg`;
        return "";
      },
      state: () => getPlayer2()?.playing ? 0 /* PLAYING */ : getPlayer2()?.paused ? 1 /* PAUSED */ : 2 /* STOPPED */,
      position: () => getPlayer2()?.position ?? 0,
      duration: () => getPlayer2()?.duration ?? 0,
      volume: () => getPlayer2()?.muted ? 0 : getPlayer2()?.volume * 100,
      rating: () => {
        const svg = document.querySelectorAll(".track-actions svg")[2];
        if (svg && svg.getAttribute("data-testid") === "HeartIcon") return 5;
        return 0;
      },
      repeat: () => getPlayer2()?.repeat === 2 ? 4 /* ONE */ : getPlayer2()?.repeat === 1 ? 2 /* ALL */ : 1 /* NONE */,
      shuffle: () => getPlayer2()?.shuffle ?? false
    }),
    events: {
      setState: (state) => {
        switch (state) {
          case 2 /* STOPPED */:
            _throw(getPlayer2()?.control?.stop)();
            break;
          case 1 /* PAUSED */:
            _throw(getPlayer2()?.control?.pause)();
            break;
          case 0 /* PLAYING */:
            _throw(getPlayer2()?.control?.play)();
            break;
        }
      },
      skipPrevious: () => _throw(getPlayer2()?.control?.prevSong)(),
      skipNext: () => _throw(getPlayer2()?.control?.nextSong)(),
      setPosition: (seconds) => {
        const percent = positionSecondsToPercent(Deezer, seconds);
        if (!_throw(getPlayer2()?.control?.canSeek)()) throw new EventError();
        _throw(getPlayer2()?.control?.seek)(percent);
      },
      setVolume: (volume) => _throw(getPlayer2()?.control?.setVolume)(volume / 100),
      setRating: (rating) => {
        ratingUtils.like(Deezer, rating, {
          toggleLike: () => {
            const button = document.querySelectorAll(".track-actions button")[2];
            if (!button) throw new EventError();
            button.click();
          }
        });
      },
      setRepeat: (repeat) => {
        const repeatMap = {
          [1 /* NONE */]: 0,
          [2 /* ALL */]: 1,
          [4 /* ONE */]: 2
        };
        _throw(getPlayer2()?.control?.setRepeat)(repeatMap[repeat]);
      },
      setShuffle: (shuffle) => _throw(getPlayer2()?.control?.setShuffle)(shuffle)
    },
    controls: () => createDefaultControls(Deezer, {
      ratingSystem: 1 /* LIKE */,
      availableRepeat: 1 /* NONE */ | 2 /* ALL */ | 4 /* ONE */,
      canSkipPrevious: !document.querySelectorAll(".player-controls button")[0]?.disabled,
      canSkipNext: !document.querySelectorAll(".player-controls button")[2]?.disabled
    })
  };
  var Deezer_default = Deezer;

  // src/extension/content/injected/sites/Generic.ts
  var updateInterval;
  var element;
  var artistFromTitle = "";
  var sanitizeTitle = (title) => title.replace(/[\u25A0\u2759\u275A\u25AE\u25AE\u25B6\u25BA\u25B7\u2758\u25FC]/g, "").trim().replace(/\s+/g, " ");
  var initialized = false;
  window.addEventListener("beforeunload", () => {
    clearInterval(updateInterval);
  });
  var elements = [];
  function updateCurrentElement() {
    if (elements.length > 0) {
      if (elements.indexOf(element) < 0) {
        const filtered = elements.filter((e) => !e.muted && e.volume > 0);
        if (filtered.length > 0) element = filtered[filtered.length - 1];
      }
    } else if (!element) {
      const audios = Array.from(document.getElementsByTagName("audio"));
      for (const audio of audios) {
        if (audio.duration > 0) {
          element = audio;
          break;
        }
      }
      if (!element) {
        const videos = Array.from(document.getElementsByTagName("video"));
        for (const video of videos) {
          if (video.duration > 0) {
            element = video;
            break;
          }
        }
      }
      elements = [];
    }
  }
  function setupElementEvents() {
    for (let i = 0; i < document.getElementsByTagName("audio").length; i++) {
      if (document.getElementsByTagName("audio")[i].ontimeupdate === null) {
        document.getElementsByTagName("audio")[i].ontimeupdate = function() {
          elements.push(this);
        };
      }
    }
    for (let i = 0; i < document.getElementsByTagName("video").length; i++) {
      if (document.getElementsByTagName("video")[i].ontimeupdate === null) {
        document.getElementsByTagName("video")[i].ontimeupdate = function() {
          elements.push(this);
        };
      }
    }
  }
  var Generic = {
    debug: {},
    init: () => {
      if (!initialized) {
        initialized = true;
        console.log(`Initializing generic site: ${location.hostname}`);
        updateInterval = setInterval(() => {
          setupElementEvents();
          updateCurrentElement();
        }, 1e3);
      }
    },
    ready: () => !!element,
    info: createSiteInfo({
      name: () => "Generic",
      title: () => {
        if (navigator.mediaSession.metadata?.title) return navigator.mediaSession.metadata.title;
        let title = "";
        const ogTitle = document.querySelector('meta[property="og:title"]');
        const metaTitle = document.querySelector('meta[name="title"]');
        if (ogTitle !== null && ogTitle.getAttribute("content")) title = ogTitle.getAttribute("content");
        else if (metaTitle !== null && metaTitle.getAttribute("content")) title = metaTitle.getAttribute("content");
        else title = document.title;
        title = sanitizeTitle(title);
        if (title.includes(", by")) {
          const parts = title.split(", by");
          title = parts[0].trim();
          artistFromTitle = parts[1].trim();
        } else if (title.includes("by:")) {
          const parts = title.split("by:");
          title = parts[0].trim();
          artistFromTitle = parts[1].trim();
        }
        return title;
      },
      artist: () => {
        if (navigator.mediaSession.metadata?.artist) return navigator.mediaSession.metadata.artist;
        if (artistFromTitle !== "") return artistFromTitle;
        return capitalize(window.location.hostname.split(".").slice(-2)[0]);
      },
      album: () => {
        if (navigator.mediaSession.metadata?.album) return navigator.mediaSession.metadata.album;
        return "";
      },
      cover: () => {
        const mediaSessionCover = getMediaSessionCover();
        if (mediaSessionCover) return mediaSessionCover;
        const poster = element?.getAttribute("poster");
        if (poster) {
          if (poster.startsWith("http")) return poster;
          else return window.location.origin + poster;
        }
        const ogImageContent = document.querySelector('meta[property="og:image"]')?.getAttribute("content");
        if (ogImageContent) {
          if (ogImageContent.startsWith("http")) return ogImageContent;
          else return window.location.origin + ogImageContent;
        }
        return "";
      },
      state: () => {
        switch (navigator.mediaSession.playbackState) {
          case "playing":
            return 0 /* PLAYING */;
          case "paused":
            return 1 /* PAUSED */;
          default:
            return element ? element.paused ? 1 /* PAUSED */ : 0 /* PLAYING */ : 2 /* STOPPED */;
        }
      },
      // Sometimes, the duration and position returned can seem weird
      // I noticed that on adultswim, it's because the video is buffering
      // and the duration keeps increasing? Either way, it doesn't seem
      // to be an issue with timeInSecondsToString, and not with
      // element.duration/element.currentTime.
      position: () => element?.currentTime ?? 0,
      duration: () => element?.duration ?? 0,
      volume: () => element?.muted ? 0 : (element?.volume ?? 1) * 100,
      rating: () => 0,
      repeat: () => element?.loop ? 4 /* ONE */ : 1 /* NONE */,
      shuffle: () => false
    }),
    events: {
      setState: (state) => {
        if (!element) throw new EventError();
        switch (state) {
          case 2 /* STOPPED */:
          case 1 /* PAUSED */:
            element.pause();
            break;
          case 0 /* PLAYING */:
            element.play();
            break;
        }
      },
      skipPrevious: () => {
        if (!element) throw new EventError();
        element.currentTime = 0;
      },
      skipNext: () => {
        if (!element) throw new EventError();
        element.currentTime = element.duration;
      },
      setPosition: (seconds) => {
        if (!element) throw new EventError();
        element.currentTime = seconds;
      },
      setVolume: (volume) => {
        if (!element) throw new EventError();
        element.muted = false;
        element.volume = volume / 100;
      },
      setRating: null,
      setRepeat: (repeat) => {
        if (!element) throw new EventError();
        element.loop = repeat === 4 /* ONE */;
      },
      setShuffle: null
    },
    controls: () => createDefaultControls(Generic, {
      availableRepeat: 1 /* NONE */ | 4 /* ONE */,
      canSkipPrevious: !!element,
      canSkipNext: !!element
    })
  };
  var Generic_default = Generic;

  // src/extension/content/injected/sites/Invidious.ts
  var getPlayer3 = () => window.player;
  var getPlayerData = () => window.player_data;
  var Invidious = {
    debug: {
      getPlayer: getPlayer3,
      getPlayerData
    },
    init: null,
    ready: () => !!document.querySelector("video"),
    info: createSiteInfo({
      name: () => "Invidious",
      title: () => getPlayerData()?.title ?? "",
      artist: () => document.querySelector("#channel-name")?.innerText ?? "",
      album: () => document.querySelector("#playlist a")?.innerText ?? "",
      cover: () => {
        const poster = getPlayer3()?.poster?.();
        if (poster) return document.location.origin + poster;
        return "";
      },
      state: () => getPlayer3()?.paused?.() === true ? 1 /* PAUSED */ : getPlayer3()?.paused?.() === false ? 0 /* PLAYING */ : 2 /* STOPPED */,
      position: () => getPlayer3()?.currentTime?.() ?? 0,
      duration: () => getPlayer3()?.duration?.() ?? 0,
      volume: () => (getPlayer3()?.volume?.() ?? 1) * 100,
      rating: () => 0,
      repeat: () => getPlayer3()?.loop?.() ? 4 /* ONE */ : 1 /* NONE */,
      shuffle: () => false
    }),
    events: {
      setState: (state) => {
        switch (state) {
          case 2 /* STOPPED */:
            _throw(getPlayer3()?.stop)();
            break;
          case 1 /* PAUSED */:
            _throw(getPlayer3()?.pause)();
            break;
          case 0 /* PLAYING */:
            _throw(getPlayer3()?.play)();
            break;
        }
      },
      skipPrevious: () => {
        if (document.referrer.includes(window.location.host)) window.history.back();
      },
      skipNext: () => {
        const thumbnail = document.querySelector(".thumbnail");
        if (!thumbnail) throw new EventError();
        thumbnail.click();
      },
      setPosition: (seconds) => _throw(getPlayer3()?.currentTime)(seconds),
      setVolume: (volume) => _throw(getPlayer3()?.volume)(volume),
      setRating: null,
      setRepeat: (repeat) => _throw(getPlayer3()?.loop)(repeat === 4 /* ONE */),
      setShuffle: null
    },
    controls: () => createDefaultControls(Invidious, {
      availableRepeat: 1 /* NONE */ | 4 /* ONE */,
      canSkipPrevious: document.referrer.includes("window.location.host"),
      canSkipNext: !!document.querySelector(".thumbnail")
    })
  };
  var Invidious_default = Invidious;

  // src/extension/content/injected/sites/Jellyfin.ts
  var getPlayer4 = () => document.querySelector("video") ?? document.querySelector("audio[src]");
  var Jellyfin = {
    debug: {
      getPlayer: getPlayer4
    },
    init: null,
    ready: () => !!(document.querySelector("video") || document.querySelector("audio[src]")),
    info: createSiteInfo({
      name: () => "Jellyfin",
      title: () => navigator.mediaSession.metadata?.title ?? document.querySelector(".pageTitle")?.innerText ?? "",
      artist: () => navigator.mediaSession.metadata?.artist ?? "",
      album: () => navigator.mediaSession.metadata?.album ?? "",
      cover: () => {
        if (getPlayer4()?.src?.includes("/Videos/")) {
          const itemId = getPlayer4()?.src?.split("/Videos/")[1].split("/")[0].split("?")[0];
          if (itemId) return `${window.location.origin}/Items/${itemId}/Images/Primary`;
        }
        const mediaSessionCover = getMediaSessionCover();
        if (mediaSessionCover) return mediaSessionCover;
        const poster = getPlayer4()?.getAttribute("poster");
        if (poster) {
          if (poster.startsWith("http")) return poster;
          else return window.location.origin + poster;
        }
        return "";
      },
      state: () => {
        const player = getPlayer4();
        if (!player) return 2 /* STOPPED */;
        return player.paused ? 1 /* PAUSED */ : 0 /* PLAYING */;
      },
      position: () => getPlayer4()?.currentTime ?? 0,
      duration: () => getPlayer4()?.duration ?? 0,
      volume: () => {
        const player = getPlayer4();
        if (!player) return 0;
        if (player.muted) return 0;
        return Math.round(player.volume ** (1 / 3) * 100);
      },
      rating: () => document.querySelector(".nowPlayingBarUserDataButtons > button[data-isfavorite]")?.getAttribute("data-isfavorite") === "true" ? 5 : 0,
      repeat: () => {
        const button = document.querySelector(".toggleRepeatButton");
        const span = button?.querySelector("span");
        if (!span) return 1 /* NONE */;
        if (span.classList.contains("repeat_one")) return 4 /* ONE */;
        if (button?.classList.contains("buttonActive")) return 2 /* ALL */;
        return 1 /* NONE */;
      },
      shuffle: () => document.querySelector(".btnShuffleQueue")?.classList.contains("buttonActive") ?? false
    }),
    events: {
      setState: (state) => {
        switch (state) {
          case 2 /* STOPPED */:
          case 1 /* PAUSED */:
            _throw(getPlayer4()?.pause)();
            break;
          case 0 /* PLAYING */:
            _throw(getPlayer4()?.play)();
            break;
        }
      },
      skipPrevious: () => {
        const button = document.querySelector(".btnPreviousTrack");
        if (!button) throw new EventError();
        button.click();
      },
      skipNext: () => {
        const button = document.querySelector(".btnNextTrack");
        if (!button) throw new EventError();
        button.click();
      },
      setPosition: (seconds) => _throw(getPlayer4()).currentTime = seconds,
      setVolume: (volume) => {
        const player = _throw(getPlayer4());
        player.muted = false;
        player.volume = (volume / 100) ** 3;
      },
      setRating: (rating) => {
        ratingUtils.like(Jellyfin, rating, {
          toggleLike: () => {
            const button = document.querySelector(".nowPlayingBarUserDataButtons > button[data-isfavorite]");
            if (!button) throw new EventError();
            button.click();
          }
        });
      },
      setRepeat: (repeat) => {
        const currentRepeat = Jellyfin.info.repeat();
        if (currentRepeat === repeat) return;
        const button = document.querySelector(".toggleRepeatButton");
        if (!button) throw new EventError();
        const repeatMap = {
          [1 /* NONE */]: 0,
          [2 /* ALL */]: 1,
          [4 /* ONE */]: 2
        };
        setRepeat(button, repeatMap, currentRepeat, repeat);
      },
      setShuffle: (shuffle) => {
        if (Jellyfin.info.shuffle() === shuffle) return;
        const button = document.querySelector(".");
        if (!button) throw new EventError();
        button.click();
      }
    },
    controls: () => createDefaultControls(Jellyfin, {
      ratingSystem: 1 /* LIKE */,
      availableRepeat: 1 /* NONE */ | 2 /* ALL */ | 4 /* ONE */
    })
  };
  var Jellyfin_default = Jellyfin;

  // src/extension/content/injected/sites/Kick.ts
  var getPlayer5 = () => document.querySelector("#video-holder video");
  var Kick = {
    debug: {
      getPlayer: getPlayer5
    },
    init: null,
    ready: () => !!document.querySelector("#video-holder video"),
    info: createSiteInfo({
      name: () => "Kick",
      title: () => document.querySelector(".stream-title")?.innerText ?? "",
      artist: () => document.querySelector(".stream-username > span")?.innerText ?? "",
      album: () => "",
      cover: () => document.querySelector("#main-view .profile-picture > img")?.src ?? "",
      state: () => {
        const player = getPlayer5();
        if (!player) return 2 /* STOPPED */;
        return player.paused ? 1 /* PAUSED */ : 0 /* PLAYING */;
      },
      position: () => {
        const player = getPlayer5();
        if (!player) return 0;
        if (player.duration !== 1073741824) return player.currentTime;
        return convertTimeToSeconds(document.querySelector(".vjs-remaining-time")?.innerText ?? "0");
      },
      duration: () => {
        const player = getPlayer5();
        if (!player) return 0;
        if (player.duration !== 1073741824) return player.duration;
        return convertTimeToSeconds(document.querySelector(".vjs-remaining-time")?.innerText ?? "0");
      },
      volume: () => getPlayer5()?.muted ? 0 : (getPlayer5()?.volume ?? 1) * 100,
      rating: () => 0,
      repeat: () => getPlayer5()?.loop ? 4 /* ONE */ : 1 /* NONE */,
      shuffle: () => false
    }),
    events: {
      setState: (state) => {
        switch (state) {
          case 2 /* STOPPED */:
          case 1 /* PAUSED */:
            _throw(getPlayer5()?.pause)();
            break;
          case 0 /* PLAYING */:
            _throw(getPlayer5()?.play)();
            break;
        }
      },
      skipPrevious: null,
      skipNext: null,
      setPosition: (seconds) => _throw(getPlayer5()).currentTime = seconds,
      setVolume: (volume) => {
        const player = _throw(getPlayer5());
        player.muted = false;
        player.volume = volume / 100;
      },
      setRating: null,
      setRepeat: (repeat) => _throw(getPlayer5()).loop = repeat === 4 /* ONE */,
      setShuffle: null
    },
    controls: () => createDefaultControls(Kick, {
      availableRepeat: 1 /* NONE */ | 4 /* ONE */
    })
  };
  var Kick_default = Kick;

  // src/extension/content/injected/sites/Navidrome.ts
  var getPlayer6 = () => document.querySelector("audio");
  function setMode(button, map, currentState, targetState) {
    const currentModeIndex = map[currentState];
    const targetModeIndex = map[targetState];
    const len = Object.entries(map).length;
    const clickCount = (targetModeIndex - currentModeIndex + len) % len;
    let i = 0;
    const clickWithDelay = () => {
      if (i < clickCount) {
        button.click();
        i++;
        setTimeout(clickWithDelay, 100);
      }
    };
    clickWithDelay();
  }
  var Navidrome = {
    debug: {
      getPlayer: getPlayer6,
      setMode
    },
    init: null,
    ready: () => !!navigator.mediaSession.metadata && !!document.querySelector("audio"),
    info: createSiteInfo({
      name: () => "Navidrome",
      title: () => navigator.mediaSession.metadata?.title ?? "",
      artist: () => navigator.mediaSession.metadata?.artist ?? "",
      album: () => navigator.mediaSession.metadata?.album ?? "",
      cover: () => getMediaSessionCover(),
      state: () => {
        const player = getPlayer6();
        if (!player) return 2 /* STOPPED */;
        return player.paused ? 1 /* PAUSED */ : 0 /* PLAYING */;
      },
      position: () => getPlayer6()?.currentTime ?? 0,
      duration: () => getPlayer6()?.duration ?? 0,
      volume: () => (getPlayer6()?.volume ?? 1) * 100,
      rating: () => {
        const el = document.querySelector(".player-content > button path");
        const favPath = "M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z";
        if (el?.getAttribute("d") === favPath) return 5;
        return 0;
      },
      repeat: () => {
        const el = document.querySelector(".group.loop-btn svg path");
        const repeatNonePath = "M4 15h16v-2H4v2zm0 4h16v-2H4v2zm0-8h16V9H4v2zm0-6v2h16V5H4z";
        const repeatAllPath = "M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z";
        const repeatOnePath = "M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4zm-4-2V9h-1l-2 1v1h1.5v4H13z";
        if (el?.getAttribute("d") === repeatNonePath) return 1 /* NONE */;
        if (el?.getAttribute("d") === repeatAllPath) return 2 /* ALL */;
        if (el?.getAttribute("d") === repeatOnePath) return 4 /* ONE */;
        return 1 /* NONE */;
      },
      shuffle: () => {
        const el = document.querySelector(".group.loop-btn svg path");
        const shufflePath = "M4 9h3.5c.736 0 1.393.391 1.851 1.001.325-.604.729-1.163 1.191-1.662-.803-.823-1.866-1.339-3.042-1.339h-3.5c-.553 0-1 .448-1 1s.447 1 1 1zM11.685 12.111c.551-1.657 2.256-3.111 3.649-3.111h1.838l-1.293 1.293c-.391.391-.391 1.023 0 1.414.195.195.451.293.707.293s.512-.098.707-.293l3.707-3.707-3.707-3.707c-.391-.391-1.023-.391-1.414 0s-.391 1.023 0 1.414l1.293 1.293h-1.838c-2.274 0-4.711 1.967-5.547 4.479l-.472 1.411c-.641 1.926-2.072 3.11-2.815 3.11h-2.5c-.553 0-1 .448-1 1s.447 1 1 1h2.5c1.837 0 3.863-1.925 4.713-4.479l.472-1.41zM15.879 13.293c-.391.391-.391 1.023 0 1.414l1.293 1.293h-2.338c-1.268 0-2.33-.891-2.691-2.108-.256.75-.627 1.499-1.09 2.185.886 1.162 2.243 1.923 3.781 1.923h2.338l-1.293 1.293c-.391.391-.391 1.023 0 1.414.195.195.451.293.707.293s.512-.098.707-.293l3.707-3.707-3.707-3.707c-.391-.391-1.023-.391-1.414 0z";
        if (el?.getAttribute("d") === shufflePath) return true;
        return false;
      }
    }),
    events: {
      setState: (state) => {
        switch (state) {
          case 2 /* STOPPED */:
          case 1 /* PAUSED */:
            _throw(getPlayer6()?.pause)();
            break;
          case 0 /* PLAYING */:
            _throw(getPlayer6()?.play)();
            break;
        }
      },
      skipPrevious: () => {
        const button = document.querySelector(".group.prev-audio");
        if (!button) throw new EventError();
        button.click();
      },
      skipNext: () => {
        const button = document.querySelector(".group.next-audio");
        if (!button) throw new EventError();
        button.click();
      },
      setPosition: (seconds) => _throw(getPlayer6()).currentTime = seconds,
      setVolume: (volume) => {
        const player = _throw(getPlayer6());
        player.muted = false;
        player.volume = volume / 100;
      },
      setRating: (rating) => {
        ratingUtils.like(Navidrome, rating, {
          toggleLike: () => {
            const button = document.querySelector(".player-content > button");
            if (!button) throw new EventError();
            button.click();
          }
        });
      },
      setRepeat: (repeat) => {
        const button = document.querySelector(".group.loop-btn");
        if (!button) throw new EventError();
        const currentRepeat = Navidrome.info.repeat();
        const currentShuffle = Navidrome.info.shuffle();
        const currentState = currentShuffle ? 3 : currentRepeat === 4 /* ONE */ ? 2 : currentRepeat === 2 /* ALL */ ? 1 : 0;
        const map = {
          0: 0,
          // In order (shuffle off, repeat off)
          1: 1,
          // Repeat All
          2: 2,
          // Repeat One
          3: 3
          // Shuffle
        };
        setMode(button, map, currentState, repeat === 4 /* ONE */ ? 2 : repeat === 2 /* ALL */ ? 1 : 0);
      },
      setShuffle: (shuffle) => {
        const button = document.querySelector(".group.loop-btn");
        if (!button) throw new EventError();
        const currentRepeat = Navidrome.info.repeat();
        const currentShuffle = Navidrome.info.shuffle();
        const currentState = currentShuffle ? 3 : currentRepeat === 4 /* ONE */ ? 2 : currentRepeat === 2 /* ALL */ ? 1 : 0;
        const map = {
          0: 0,
          // In order (shuffle off, repeat off)
          1: 1,
          // Repeat All
          2: 2,
          // Repeat One
          3: 3
          // Shuffle
        };
        setMode(button, map, currentState, shuffle ? 3 : 0);
      }
    },
    controls: () => createDefaultControls(Navidrome, {
      ratingSystem: 1 /* LIKE */,
      availableRepeat: 1 /* NONE */ | 2 /* ALL */ | 4 /* ONE */
    })
  };
  var Navidrome_default = Navidrome;

  // src/extension/content/injected/sites/Netflix.ts
  var Utils = {
    getContext: () => window?.netflix?.appContext,
    getAPI: () => Utils.getContext().getState?.()?.playerApp?.getAPI?.(),
    getSessionId: () => {
      let sessionId = null;
      for (const id of Utils.getAPI()?.videoPlayer?.getAllPlayerSessionIds?.() ?? []) {
        if (id.startsWith("watch-")) {
          sessionId = id;
          break;
        }
      }
      return sessionId;
    },
    getPlayer: () => Utils.getAPI()?.videoPlayer?.getVideoPlayerBySessionId?.(Utils.getSessionId()),
    getMetadata: () => {
      try {
        return Object.values(Utils.getContext()?.getPlayerApp?.()?.getState?.()?.videoPlayer?.videoMetadata).find((data) => "_video" in data);
      } catch {
        return null;
      }
    },
    getSeasonData: () => {
      const metadata = Utils.getMetadata()?._metadata?.video;
      if (metadata?.seasons) {
        const getEpisode = (season2) => [...season2?.episodes].find((episode) => episode?.id === metadata?.currentEpisode);
        const season = [...metadata?.seasons].find(getEpisode);
        return {
          type: metadata?.type,
          title: metadata?.title,
          episode: getEpisode(season),
          season,
          seasons: metadata?.seasons
        };
      } else {
        return {
          type: metadata?.type,
          title: metadata?.title,
          episode: null,
          season: null,
          seasons: []
        };
      }
    },
    getNavData: () => {
      const data = Utils.getSeasonData();
      if (data?.season) {
        const { episodes, seq } = data.season;
        const seasons = [...data.seasons];
        const eIndex = [...episodes].findIndex((episode) => episode.id === data.episode.id);
        const currId = [...episodes][eIndex].id;
        let prevId;
        let nextId;
        if (eIndex > 0) {
          prevId = [...episodes][eIndex - 1]?.id;
        } else if (seq > 1) {
          const prevEpisodes = [...seasons[seq - 2].episodes];
          prevId = prevEpisodes[prevEpisodes.length - 1]?.id;
        }
        if (eIndex === episodes.length - 1 && seq < seasons.length) nextId = [...seasons[seq].episodes][0]?.id;
        else nextId = [...episodes][eIndex + 1]?.id;
        return { prevId, currId, nextId };
      }
      return {};
    },
    getInfo: () => ({
      seasonData: Utils.getSeasonData(),
      navData: Utils.getNavData(),
      metadata: Utils.getMetadata(),
      isPlayerReady: Utils.getPlayer()?.isReady?.() || false
    })
  };
  var Netflix = {
    debug: {
      Utils
    },
    init: null,
    ready: () => !!document.querySelector("video")?.duration,
    info: createSiteInfo({
      name: () => "Netflix",
      title: () => {
        const data = Utils.getInfo()?.seasonData;
        if (data) {
          if (data.type === "show" && data.episode.title) {
            let { title } = data.episode;
            if (data.season && [...data.season.episodes].length > 1 && data.season.shortName)
              title += ` (${data.season.shortName}E${data.episode.seq})`;
            return String(title);
          }
          return String(data.title);
        }
        return "";
      },
      artist: () => {
        const data = Utils.getInfo()?.seasonData;
        if (data && data.type === "show" && data.episode.title) return String(data.title);
        return "Netflix";
      },
      album: () => {
        const data = Utils.getInfo()?.seasonData;
        if (data && data.type === "show" && data.episode.title && data.season.longName) return String(data.season.longName);
        return "Netflix";
      },
      cover: () => {
        if (Utils.getInfo()?.metadata._metadata.video) {
          const { artwork, boxart, storyart } = Utils.getInfo().metadata._metadata.video;
          let art;
          if (artwork.length > 0) art = artwork;
          else if (storyart.length > 0) art = storyart;
          else art = boxart;
          art = [...art].reduce((prev, cur) => prev.w * prev.h > cur.w * cur.h ? prev : cur);
          return String(art.url) || "";
        }
        return "";
      },
      state: () => {
        const video = document.querySelector("video");
        if (!video) return 2 /* STOPPED */;
        return video.paused ? 1 /* PAUSED */ : 0 /* PLAYING */;
      },
      position: () => document.querySelector("video")?.currentTime ?? 0,
      duration: () => document.querySelector("video")?.duration ?? 0,
      volume: () => {
        const video = document.querySelector("video");
        if (!video) return 100;
        return video.muted ? 0 : video.volume * 100;
      },
      rating: () => 0,
      repeat: () => 1 /* NONE */,
      shuffle: () => false
    }),
    events: {
      setState: (state) => {
        const video = document.querySelector("video");
        if (!video) throw new EventError();
        switch (state) {
          case 2 /* STOPPED */:
          case 1 /* PAUSED */:
            video.pause();
            break;
          case 0 /* PLAYING */:
            video.play();
            break;
        }
      },
      skipPrevious: () => {
        const data = Utils.getInfo()?.navData;
        if (data?.prevId && data?.currId) {
          window.location.href = window.location.href.replace(data.currId, data.prevId);
        } else {
          throw new EventError();
        }
      },
      skipNext: () => {
        const data = Utils.getInfo()?.navData;
        if (data?.nextId && data?.currId) {
          window.location.href = window.location.href.replace(data.currId, data.nextId);
        } else {
          throw new EventError();
        }
      },
      setPosition: (seconds) => {
        const seek = Utils.getPlayer()?.seek;
        if (typeof seek === "function") seek(seconds * 1e3);
        else throw new EventError();
      },
      setVolume: (volume) => {
        const video = document.querySelector("video");
        if (!video) throw new EventError();
        video.muted = false;
        video.volume = volume / 100;
      },
      setRating: null,
      setRepeat: null,
      setShuffle: null
    },
    controls: () => createDefaultControls(Netflix, {
      canSkipPrevious: (() => {
        const data = Utils.getInfo()?.navData;
        return !!data?.prevId && !!data?.currId;
      })(),
      canSkipNext: (() => {
        const data = Utils.getInfo()?.navData;
        return !!data?.nextId && !!data?.currId;
      })()
    })
  };
  var Netflix_default = Netflix;

  // src/extension/content/injected/sites/Pandora.ts
  var Pandora = {
    debug: {},
    init: null,
    ready: () => !!document.querySelector(".Tuner__Audio__TrackDetail__title") && !!document.querySelectorAll(".VolumeDurationControl__Duration span")[2],
    info: createSiteInfo({
      name: () => "Pandora",
      title: () => document.querySelector(".Tuner__Audio__TrackDetail__title")?.innerText ?? "",
      artist: () => document.querySelector(".Tuner__Audio__TrackDetail__artist")?.innerText ?? "",
      album: () => {
        const albumName = document.querySelector(".nowPlayingTopInfo__current__albumName")?.innerText;
        if (albumName) return albumName;
        const href = document.querySelector("Tuner__Audio__TrackDetail__title")?.href;
        if (href) return capitalize(href.replace("://www.pandora.com/artist/", "").split("/")[1].replaceAll("-", " "));
        return "";
      },
      cover: () => {
        const cover = document.querySelector(".nowPlayingTopInfo__artContainer__art img")?.src;
        if (cover) return cover;
        const el = document.querySelector(".ImageLoader img, .nowPlayingTopInfo__artContainer img");
        if (el) return `${el.src.split("/").slice(0, -1).join("/")}/500W_500H.jpg`;
        return "";
      },
      state: () => {
        if (document.querySelector(".StillListeningBody")) return 2 /* STOPPED */;
        const el = document.querySelector(".PlayButton__Icon path");
        if (!el) return 2 /* STOPPED */;
        return el.getAttribute("d")?.includes("22.5v-21l16.5") ? 1 /* PAUSED */ : 0 /* PLAYING */;
      },
      position: () => convertTimeToSeconds(document.querySelector("VolumeDurationControl__Duration span")?.innerText ?? "0"),
      duration: () => convertTimeToSeconds(document.querySelectorAll("VolumeDurationControl__Duration span")[2]?.innerText ?? "0"),
      volume: () => 100,
      rating: () => {
        const thumbsUp = document.querySelector(".ThumbsUpButton")?.getAttribute("aria-checked") === "true";
        if (thumbsUp) return 5;
        const thumbsDown = document.querySelector(".ThumbsDownButton")?.getAttribute("aria-checked") === "true";
        if (thumbsDown) return 1;
        return 0;
      },
      repeat: () => {
        const state = document.querySelector(".RepeatButton")?.getAttribute("aria-checked");
        if (state === "true") return 2 /* ALL */;
        if (state === "mixed") return 4 /* ONE */;
        return 1 /* NONE */;
      },
      shuffle: () => document.querySelector(".ShuffleButton")?.getAttribute("aria-checked") === "true"
    }),
    events: {
      setState: (state) => {
        const button = document.querySelector(".PlayButton");
        if (!button) throw new Event("Failed to find button");
        const currentState = Pandora.info.state();
        setStatePlayPauseButton(button, currentState, state);
      },
      skipPrevious: () => {
        const button = document.querySelector(".ReplayButton, .Tuner__Control__SkipBack__Button");
        if (!button) throw new EventError();
        button.click();
      },
      skipNext: () => {
        const button = document.querySelector(".SkipButton, .Tuner__Control__SkipForward__Button");
        if (!button) throw new EventError();
        button.click();
      },
      setPosition: (seconds) => {
        const percent = positionSecondsToPercent(Pandora, seconds);
        const el = document.querySelector(".TunerProgress__HitBox");
        if (!el) throw new EventError();
        const loc = el.getBoundingClientRect();
        const position = percent * loc.width;
        el.dispatchEvent(
          new MouseEvent("mousedown", {
            view: window,
            bubbles: true,
            cancelable: true,
            clientX: loc.left + position,
            clientY: loc.top + loc.height / 2
          })
        );
        el.dispatchEvent(
          new MouseEvent("mouseup", {
            view: window,
            bubbles: true,
            cancelable: true,
            clientX: loc.left + position,
            clientY: loc.top + loc.height / 2
          })
        );
      },
      setVolume: null,
      setRating: (rating) => {
        ratingUtils.likeDislike(Pandora, rating, {
          toggleLike: () => {
            const button = document.querySelector(".ThumbsUpButton");
            if (!button) throw new EventError();
            button.click();
          },
          toggleDislike: () => {
            const button = document.querySelector(".ThumbsDownButton");
            if (!button) throw new EventError();
            button.click();
          }
        });
      },
      setRepeat: (repeat) => {
        const button = document.querySelector(".RepeatButton");
        if (!button) throw new EventError();
        const repeatMap = {
          [1 /* NONE */]: 0,
          [2 /* ALL */]: 1,
          [4 /* ONE */]: 2
        };
        const currentRepeat = Pandora.info.repeat();
        setRepeat(button, repeatMap, currentRepeat, repeat);
      },
      setShuffle: (shuffle) => {
        if (Pandora.info.shuffle() === shuffle) return;
        const button = document.querySelector(".ShuffleButton");
        if (!button) throw new EventError();
        button.click();
      }
    },
    controls: () => createDefaultControls(Pandora, {
      ratingSystem: 2 /* LIKE_DISLIKE */,
      availableRepeat: 1 /* NONE */ | 2 /* ALL */ | 4 /* ONE */
    })
  };
  var Pandora_default = Pandora;

  // src/extension/content/injected/sites/Plex.ts
  function clickButton(button) {
    button.dispatchEvent(
      new MouseEvent("mousedown", {
        view: window,
        bubbles: true,
        cancelable: true,
        clientX: 0,
        clientY: 0
      })
    );
    button.dispatchEvent(
      new MouseEvent("mouseup", {
        view: window,
        bubbles: true,
        cancelable: true,
        clientX: 0,
        clientY: 0
      })
    );
  }
  var Plex = {
    debug: {
      clickButton
    },
    init: null,
    ready: () => (document.querySelector("video")?.duration || 0) > 0,
    info: createSiteInfo({
      name: () => "Plex",
      title: () => document.querySelector('[class*="MetadataPosterTitle-title"]')?.innerText ?? "",
      artist: () => document.querySelector('[data-testid="metadataYear"]')?.innerText ?? "",
      album: () => "",
      cover: () => getMediaSessionCover(),
      state: () => {
        const video = document.querySelector("video");
        if (!video) return 2 /* STOPPED */;
        return video.paused ? 1 /* PAUSED */ : 0 /* PLAYING */;
      },
      position: () => document.querySelector("video")?.currentTime ?? 0,
      duration: () => document.querySelector("video")?.duration ?? 0,
      volume: () => (document.querySelector("video")?.volume ?? 1) * 100,
      rating: () => 0,
      repeat: () => {
        const el = document.querySelector('button[data-testid="repeatButton"], button[data-testid="repeatOneButton"]');
        if (el?.className.includes("Active")) {
          if (el.getAttribute("data-testid") === "repeatButton") return 2 /* ALL */;
          else return 4 /* ONE */;
        }
        return 1 /* NONE */;
      },
      shuffle: () => document.querySelector('button[data-testid="shuffleButton"]')?.className.includes("Active") ?? false
    }),
    events: {
      setState: (state) => {
        const button = document.querySelector(
          'button[data-testid="pauseButton"], button[data-testid="resumeButton"], button[data-testid="closeButton"]'
        );
        if (!button) throw new EventError();
        const currentState = Plex.info.state();
        setStatePlayPauseButton(button, currentState, state);
      },
      skipPrevious: () => {
        const button = document.querySelector('button[data-testid="previousButton"]');
        if (!button) throw new EventError();
        clickButton(button);
      },
      skipNext: () => {
        const button = document.querySelector('button[data-testid="nextButton"]');
        if (!button) throw new EventError();
        clickButton(button);
      },
      setPosition: (seconds) => {
        const video = document.querySelector("video");
        if (!video) throw new EventError();
        video.currentTime = seconds;
      },
      setVolume: (volume) => {
        const video = document.querySelector("video");
        if (!video) throw new EventError();
        video.muted = false;
        video.volume = volume / 100;
      },
      setRating: null,
      setRepeat: null,
      setShuffle: (shuffle) => {
        if (Plex.info.shuffle() === shuffle) return;
        const button = document.querySelector('button[data-testid="shuffleButton"]');
        if (!button) throw new EventError();
        clickButton(button);
      }
    },
    controls: () => createDefaultControls(Plex, {
      availableRepeat: 1 /* NONE */ | 2 /* ALL */ | 4 /* ONE */,
      canSkipPrevious: notDisabled(document.querySelector('button[data-testid="previousButton"')),
      canSkipNext: notDisabled(document.querySelector('button[data-testid="nextButton"'))
    })
  };
  var Plex_default = Plex;

  // src/extension/content/injected/sites/RadioAddict.ts
  var elapsedSeconds = 0;
  var lastTime = Date.now() / 1e3;
  function getElapsedTime() {
    if (RadioAddict.info.state() !== 0 /* PLAYING */) {
      lastTime = Date.now() / 1e3;
      return elapsedSeconds;
    }
    const timeNow = Date.now() / 1e3;
    const delta = Math.floor(timeNow - lastTime);
    if (delta > 0) {
      elapsedSeconds += delta;
      lastTime = timeNow;
    }
    return elapsedSeconds;
  }
  var RadioAddict = {
    debug: {
      getElapsedTime
    },
    init: null,
    ready: () => !!navigator.mediaSession.metadata,
    info: createSiteInfo({
      name: () => "Radio Addict",
      // this site used to show the title but now it's only the artist
      // the title has to be _something_ otherwise it's deemed inactive.
      title: () => document.querySelector(".player-infos li")?.innerText ?? "",
      artist: () => document.querySelector(".player-infos li")?.innerText ?? "",
      album: () => "",
      cover: () => getMediaSessionCover(),
      state: () => {
        const el = document.querySelector(".player-playpause i");
        if (!el) return 2 /* STOPPED */;
        return el.classList.contains("bi-pause-circle") ? 0 /* PLAYING */ : 1 /* PAUSED */;
      },
      position: () => getElapsedTime(),
      duration: () => getElapsedTime(),
      volume: () => document.querySelector(".player-muted") ? 0 : 100,
      rating: () => document.querySelector(".player-favorite")?.classList.contains("player-favorite-added") ? 5 : 0,
      repeat: () => 1 /* NONE */,
      shuffle: () => false
    }),
    events: {
      setState: (state) => {
        const button = document.querySelector(".player-playpause");
        if (!button) throw new Event("Failed to find button");
        const currentState = RadioAddict.info.state();
        setStatePlayPauseButton(button, currentState, state);
      },
      skipPrevious: () => {
        const button = document.querySelector(".player-radio-previous");
        if (!button) throw new EventError();
        button.click();
      },
      skipNext: () => {
        const button = document.querySelector(".player-radio-previous");
        if (!button) throw new EventError();
        button.click();
      },
      setPosition: null,
      setVolume: (volume) => {
        const currVolume = RadioAddict.info.volume();
        if (currVolume === 0 && volume > 0 || currVolume === 100 && volume < 100) {
          const button = document.querySelector(".player-sound");
          if (!button) throw new EventError();
          button.click();
        }
      },
      setRating: (rating) => {
        ratingUtils.like(RadioAddict, rating, {
          toggleLike: () => {
            const button = document.querySelector(".player-favorite");
            if (!button) throw new EventError();
            button.click();
          }
        });
      },
      setRepeat: null,
      setShuffle: null
    },
    controls: () => createDefaultControls(RadioAddict)
  };
  var RadioAddict_default = RadioAddict;

  // src/extension/content/injected/sites/SoundCloud.ts
  var SoundCloud = {
    debug: {},
    init: null,
    ready: () => !!navigator.mediaSession.metadata,
    info: createSiteInfo({
      name: () => "SoundCloud",
      title: () => navigator.mediaSession.metadata?.title ?? "",
      artist: () => navigator.mediaSession.metadata?.artist ?? "",
      album: () => navigator.mediaSession.metadata?.album ?? "",
      cover: () => getMediaSessionCover(),
      state: () => navigator.mediaSession.playbackState === "playing" ? 0 /* PLAYING */ : 1 /* PAUSED */,
      position: () => convertTimeToSeconds(document.querySelectorAll(".playbackTimeline__timePassed > span")[1]?.innerText ?? "0"),
      duration: () => convertTimeToSeconds(document.querySelectorAll(".playbackTimeline__duration > span")[1]?.innerText ?? "0"),
      volume: () => {
        const p = document.querySelector(".volume__sliderProgress")?.getBoundingClientRect().height;
        const h = document.querySelector(".volume__sliderBackground")?.getBoundingClientRect().height;
        if (!p || !h) return 100;
        return p / h * 100;
      },
      rating: () => document.querySelector(".playbackSoundBadge__like")?.className.includes("selected") ? 5 : 0,
      repeat: () => {
        if (document.querySelector(".m-one")) return 4 /* ONE */;
        if (document.querySelector(".m-all")) return 2 /* ALL */;
        return 1 /* NONE */;
      },
      shuffle: () => !!document.querySelector(".m-shuffling")
    }),
    events: {
      setState: (state) => {
        const button = document.querySelector(".playControl");
        if (!button) throw new Event("Failed to find button");
        const currentState = SoundCloud.info.state();
        setStatePlayPauseButton(button, currentState, state);
      },
      skipPrevious: () => {
        const button = document.querySelector(".skipControl__previous");
        if (!button) throw new EventError();
        button.click();
      },
      skipNext: () => {
        const button = document.querySelector(".skipControl__next");
        if (!button) throw new EventError();
        button.click();
      },
      setPosition: (seconds) => {
        const percent = positionSecondsToPercent(SoundCloud, seconds);
        const el = document.querySelector(".playbackTimeline__progressWrapper");
        if (!el) throw new EventError();
        const loc = el.getBoundingClientRect();
        const position = percent * loc.width;
        el.dispatchEvent(
          new MouseEvent("mousedown", {
            view: window,
            bubbles: true,
            cancelable: true,
            clientX: loc.left + position,
            clientY: loc.top + loc.height / 2
          })
        );
        el.dispatchEvent(
          new MouseEvent("mouseup", {
            view: window,
            bubbles: true,
            cancelable: true,
            clientX: loc.left + position,
            clientY: loc.top + loc.height / 2
          })
        );
      },
      setVolume: (volume) => {
        const el = document.querySelector(".volume");
        if (!el) throw new EventError();
        el.dispatchEvent(
          new MouseEvent("mouseover", {
            view: window,
            bubbles: true,
            cancelable: true,
            clientX: 0,
            clientY: 0
          })
        );
        el.dispatchEvent(
          new MouseEvent("mousemove", {
            view: window,
            bubbles: true,
            cancelable: true,
            clientX: 0,
            clientY: 0
          })
        );
        let counter = 0;
        let vol = volume / 100;
        const volumeReadyTest = setInterval(() => {
          const el2 = document.querySelector(".volume.expanded.hover");
          if (!el2) throw new EventError();
          if (el2) {
            clearInterval(volumeReadyTest);
            const el3 = document.querySelector(".volume__sliderBackground");
            if (!el3) throw new EventError();
            const loc = el3.getBoundingClientRect();
            vol *= loc.height;
            el3.dispatchEvent(
              new MouseEvent("mousedown", {
                view: window,
                bubbles: true,
                cancelable: true,
                clientX: loc.left + loc.width / 2,
                clientY: loc.bottom - vol + 5
              })
            );
            el3.dispatchEvent(
              new MouseEvent("mouseup", {
                view: window,
                bubbles: true,
                cancelable: true,
                clientX: loc.left + loc.width / 2,
                clientY: loc.bottom - vol + 5
              })
            );
            const el4 = document.querySelector(".volume");
            if (!el4) throw new EventError();
            el4.dispatchEvent(
              new MouseEvent("mouseout", {
                view: window,
                bubbles: true,
                cancelable: true,
                clientX: 0,
                clientY: 0
              })
            );
          } else {
            counter += 1;
            if (counter > 10) {
              clearInterval(volumeReadyTest);
              throw new EventError();
            }
          }
        }, 25);
      },
      setRating: (rating) => {
        ratingUtils.like(SoundCloud, rating, {
          toggleLike: () => {
            const button = document.querySelector(".playbackSoundBadge__like");
            if (!button) throw new EventError();
            button.click();
          }
        });
      },
      setRepeat: (repeat) => {
        const currentRepeat = SoundCloud.info.repeat();
        if (currentRepeat === repeat) return;
        const button = document.querySelector(".repeatControl");
        if (!button) throw new EventError();
        const repeatMap = {
          [1 /* NONE */]: 0,
          [2 /* ALL */]: 2,
          [4 /* ONE */]: 1
        };
        setRepeat(button, repeatMap, currentRepeat, repeat);
      },
      setShuffle: (shuffle) => {
        if (SoundCloud.info.shuffle() === shuffle) return;
        const button = document.querySelector(".shuffleControl");
        if (!button) throw new EventError();
        button.click();
      }
    },
    controls: () => createDefaultControls(SoundCloud, {
      ratingSystem: 1 /* LIKE */,
      availableRepeat: 1 /* NONE */ | 2 /* ALL */ | 4 /* ONE */,
      canSkipPrevious: notDisabled(document.querySelector(".skipControl__previous")),
      canSkipNext: notDisabled(document.querySelector(".skipControl__next"))
    })
  };
  var SoundCloud_default = SoundCloud;

  // src/extension/content/injected/sites/Spotify.ts
  var _Spotify = null;
  function getSpotify() {
    if (_Spotify !== null) return _Spotify;
    const Spotify2 = {};
    const main = document.querySelector("#main");
    if (!main) return _Spotify;
    function find(obj) {
      if (obj?.["pendingProps"]?.["platform"]) {
        return obj["pendingProps"]["platform"];
      } else {
        return find(obj["child"]);
      }
    }
    const keys = Object.keys(main);
    let platform = null;
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].startsWith("__reactContainer")) {
        platform = find(main[keys[i]]);
      }
    }
    if (!platform) return _Spotify;
    platform.getRegistry()._map.forEach((value, key) => {
      Spotify2[key.description] = value.instance;
    });
    if (!Spotify2.PlayerAPI || !Spotify2.PlaybackAPI || !Spotify2.LibraryAPI) return Spotify2;
    _Spotify = Spotify2;
    return Spotify2;
  }
  var Spotify = {
    debug: {
      getSpotify
    },
    init: null,
    ready: () => !!getSpotify()?.PlayerAPI?._state,
    info: createSiteInfo({
      name: () => "Spotify",
      title: () => navigator.mediaSession.metadata?.title ?? "",
      artist: () => navigator.mediaSession.metadata?.artist ?? "",
      album: () => navigator.mediaSession.metadata?.album ?? "",
      cover: () => getMediaSessionCover(),
      state: () => getSpotify()?.PlayerAPI?._state?.isPaused === false ? 0 /* PLAYING */ : 1 /* PAUSED */,
      // technically never STOPPED, unless not ready()
      position: () => {
        const PlayerAPI = getSpotify()?.PlayerAPI;
        if (!PlayerAPI?._state) return 0;
        if (PlayerAPI._state.isPaused) {
          return Math.floor(PlayerAPI._state.positionAsOfTimestamp / 1e3);
        } else {
          return Math.floor((Date.now() - PlayerAPI._state.timestamp + PlayerAPI._state.positionAsOfTimestamp) / 1e3);
        }
      },
      duration: () => getSpotify()?.PlayerAPI?._state?.duration ?? 0,
      volume: () => getSpotify()?.PlaybackAPI?._volume ?? 0,
      rating: () => getSpotify()?.PlayerAPI?._state?.item?.metadata?.["collection.in_collection"] === "true" ? 5 : 0,
      repeat: () => {
        switch (getSpotify()?.PlayerAPI?._state?.repeat) {
          default:
            return 1 /* NONE */;
          case 0:
            return 1 /* NONE */;
          case 1:
            return 2 /* ALL */;
          case 2:
            return 4 /* ONE */;
        }
      },
      shuffle: () => getSpotify()?.PlayerAPI?._state?.shuffle ?? false
    }),
    events: {
      setState: (state) => {
        switch (state) {
          case 2 /* STOPPED */:
          case 1 /* PAUSED */:
            _throw(getSpotify()?.PlayerAPI?.pause)();
            break;
          case 0 /* PLAYING */:
            _throw(getSpotify()?.PlayerAPI?.resume)();
            break;
        }
      },
      skipPrevious: () => _throw(getSpotify()?.PlayerAPI?.skipToPrevious)(),
      skipNext: () => _throw(getSpotify()?.PlayerAPI?.skipToNext)(),
      setPosition: (seconds) => _throw(getSpotify()?.PlayerAPI?.seekTo)(seconds * 1e3),
      setVolume: (volume) => _throw(getSpotify()?.PlayerAPI?.setVolume)(volume),
      setRating: (rating) => {
        ratingUtils.like(Spotify, rating, {
          toggleLike: () => {
            const uris = [_throw(getSpotify()?.PlayerAPI?._state?.item?.uri)];
            if (Spotify.info.rating() === 5) _throw(getSpotify()?.LibraryAPI?.add)({ uris });
            else _throw(getSpotify()?.LibraryAPI?.remove)({ uris });
          }
        });
      },
      setRepeat: (repeat) => {
        switch (repeat) {
          case 1 /* NONE */:
            _throw(getSpotify()?.PlayerAPI?.setRepeat)(0);
            break;
          case 4 /* ONE */:
            _throw(getSpotify()?.PlayerAPI?.setRepeat)(2);
            break;
          case 2 /* ALL */:
            _throw(getSpotify()?.PlayerAPI?.setRepeat)(1);
            break;
        }
      },
      setShuffle: (shuffle) => _throw(getSpotify()?.PlayerAPI?.setShuffle)(shuffle)
    },
    controls: () => createDefaultControls(Spotify, {
      ratingSystem: 1 /* LIKE */,
      availableRepeat: 1 /* NONE */ | 2 /* ALL */ | 4 /* ONE */
    })
  };
  var Spotify_default = Spotify;

  // src/extension/content/injected/sites/Tidal.ts
  var lastKnownVolume = 100;
  var Tidal = {
    debug: {},
    init: null,
    ready: () => !!document.querySelector("#footerPlayer"),
    info: createSiteInfo({
      name: () => "Tidal",
      title: () => document.querySelector("#footerPlayer span")?.innerText ?? "",
      artist: () => document.querySelectorAll("#footerPlayer span")[1]?.innerText ?? "",
      // This will sometimes show the playlist instead of the album, doesn't seem like I can do much about it
      // using textContent instead of innerText because innerText is all capitalized
      album: () => document.querySelectorAll("#footerPlayer a")[2]?.textContent ?? "",
      cover: () => {
        const src = document.querySelector("#footerPlayer img")?.src.split("/").slice(0, -1).join("/");
        if (src) return src + "/1280x1280.jpg";
        return "";
      },
      state: () => {
        const button = document.querySelectorAll("#playbackControlBar button")[2];
        const playButtonDataType = button?.getAttribute("data-type");
        if (playButtonDataType === "button__pause") return 1 /* PAUSED */;
        if (playButtonDataType === "button__play") return 0 /* PLAYING */;
        return 2 /* STOPPED */;
      },
      position: () => convertTimeToSeconds(document.querySelector("#footerPlayer time")?.innerText ?? "0"),
      duration: () => convertTimeToSeconds(document.querySelectorAll("#footerPlayer time")[1]?.innerText ?? "0"),
      volume: () => {
        const el = document.querySelector("#nativeRange input");
        if (!el) return lastKnownVolume;
        lastKnownVolume = parseInt(el.value);
        return lastKnownVolume;
      },
      rating: () => document.querySelector("#footerPlayer .favorite-button")?.getAttribute("aria-checked") === "true" ? 5 : 0,
      repeat: () => {
        const button = document.querySelectorAll("#playbackControlBar button")[4];
        const repeatButtonDataType = button?.getAttribute("data-type");
        if (repeatButtonDataType === "button__repeatAll") return 2 /* ALL */;
        if (repeatButtonDataType === "button__repeatSingle") return 4 /* ONE */;
        return 1 /* NONE */;
      },
      shuffle: () => document.querySelector("#playbackControlBar button")?.getAttribute("aria-checked") === "true"
    }),
    events: {
      setState: (state) => {
        const button = document.querySelectorAll("#playbackControlBar button")[2];
        if (!button) throw new Event("Failed to find button");
        const currentState = Tidal.info.state();
        setStatePlayPauseButton(button, currentState, state);
      },
      skipPrevious: () => {
        const button = document.querySelectorAll("#playbackControlBar button")[1];
        if (!button) throw new EventError();
        button.click();
      },
      skipNext: () => {
        const button = document.querySelectorAll("#playbackControlBar button")[3];
        if (!button) throw new EventError();
        button.click();
      },
      setPosition: (seconds) => {
        const percent = positionSecondsToPercent(Tidal, seconds);
        const el = document.querySelector('div[data-test="interaction-layer"]');
        if (!el) throw new EventError();
        const loc = el.getBoundingClientRect();
        const position = percent * loc.width;
        el.dispatchEvent(
          new MouseEvent("mousedown", {
            view: window,
            bubbles: true,
            cancelable: true,
            clientX: loc.left + position,
            clientY: loc.top + loc.height / 2
          })
        );
        el.dispatchEvent(
          new MouseEvent("mouseup", {
            view: window,
            bubbles: true,
            cancelable: true,
            clientX: loc.left + position,
            clientY: loc.top + loc.height / 2
          })
        );
      },
      setVolume: null,
      setRating: (rating) => {
        ratingUtils.like(Tidal, rating, {
          toggleLike: () => {
            const button = document.querySelector("#footerPlayer .favorite-button");
            if (!button) throw new EventError();
            button.click();
          }
        });
      },
      setRepeat: (repeat) => {
        const currentRepeat = Tidal.info.repeat();
        if (currentRepeat === repeat) return;
        const button = document.querySelectorAll("#playbackControlBar button")[4];
        if (!button) throw new EventError();
        const repeatMap = {
          [1 /* NONE */]: 0,
          [2 /* ALL */]: 1,
          [4 /* ONE */]: 2
        };
        setRepeat(button, repeatMap, currentRepeat, repeat);
      },
      setShuffle: (shuffle) => {
        if (Tidal.info.shuffle() === shuffle) return;
        const button = document.querySelector("#playbackControlBar button");
        if (!button) throw new EventError();
        button.click();
      }
    },
    controls: () => createDefaultControls(Tidal, {
      ratingSystem: 1 /* LIKE */,
      availableRepeat: 1 /* NONE */ | 2 /* ALL */ | 4 /* ONE */,
      canSkipPrevious: notDisabled(document.querySelectorAll("#playbackControlBar button")[1]),
      canSkipNext: notDisabled(document.querySelectorAll("#playbackControlBar button")[3])
    })
  };
  var Tidal_default = Tidal;

  // src/extension/content/injected/sites/Twitch.ts
  var Twitch = {
    debug: {},
    init: null,
    ready: () => !!document.querySelector("video"),
    info: createSiteInfo({
      name: () => "Twitch",
      title: () => document.querySelector('h2[data-a-target="stream-title"]')?.innerText ?? "",
      artist: () => document.querySelector("h1.tw-title")?.innerText ?? "",
      album: () => document.querySelector('a[data-a-target="stream-game-link"] > span, [data-a-target="video-info-game-boxart-link"] p')?.innerText ?? "",
      cover: () => document.querySelector(`img[alt="${Twitch.info.artist()}" i]`)?.src.replace("70x70", "600x600") ?? "",
      state: () => {
        const video = document.querySelector("video");
        if (!video) return 2 /* STOPPED */;
        return video.paused ? 1 /* PAUSED */ : 0 /* PLAYING */;
      },
      position: () => {
        const video = document.querySelector("video");
        if (!video) return 0;
        if (video.duration !== 1073741824) return video.currentTime;
        const el = document.querySelector("span.live-time");
        if (!el) return 0;
        const duration_read = el.innerText.split(":");
        duration_read.reverse();
        let duration = 0;
        for (let i = duration_read.length - 1; i >= 0; i--) duration += Number(duration_read[i]) * 60 ** i;
        return duration;
      },
      duration: () => {
        const video = document.querySelector("video");
        if (!video) return 0;
        if (video.duration !== 1073741824) return video.duration;
        const el = document.querySelector("span.live-time");
        if (!el) return 0;
        const duration_read = el.innerText.split(":");
        duration_read.reverse();
        let duration = 0;
        for (let i = duration_read.length - 1; i >= 0; i--) duration += Number(duration_read[i]) * 60 ** i;
        return duration;
      },
      volume: () => {
        const video = document.querySelector("video");
        if (!video || video?.muted) return 0;
        return video.volume * 100;
      },
      // Rating could be following, but extensions like 7tv, ffz, bttv fuck it up so I can't get it consistently
      rating: () => 0,
      repeat: () => 1 /* NONE */,
      shuffle: () => false
    }),
    events: {
      setState: (state) => {
        const video = document.querySelector("video");
        if (!video) throw new EventError();
        switch (state) {
          case 2 /* STOPPED */:
          case 1 /* PAUSED */:
            video.pause();
            break;
          case 0 /* PLAYING */:
            video.play();
            break;
        }
      },
      skipPrevious: () => {
        const video = document.querySelector("video");
        if (!video) throw new EventError();
        if (video.duration !== 1073741824) throw new EventError();
        video.currentTime = 0;
      },
      skipNext: () => {
        const video = document.querySelector("video");
        if (!video) throw new EventError();
        if (video.duration !== 1073741824) throw new EventError();
        video.currentTime = video.duration;
      },
      setPosition: (seconds) => {
        const video = document.querySelector("video");
        if (!video) throw new EventError();
        if (video.duration !== 1073741824) throw new EventError();
        video.currentTime = seconds;
      },
      setVolume: (volume) => {
        const video = document.querySelector("video");
        if (!video) throw new EventError();
        video.muted = false;
        video.volume = volume / 100;
      },
      setRating: null,
      setRepeat: null,
      setShuffle: null
    },
    controls: () => createDefaultControls(Twitch, {
      availableRepeat: 1 /* NONE */ | 4 /* ONE */,
      canSkipPrevious: !document.querySelector("video"),
      canSkipNext: !!document.querySelector("video")
    })
  };
  var Twitch_default = Twitch;

  // src/extension/content/injected/sites/VK.ts
  var getPlayer7 = () => window?.getAudioPlayer?.();
  function unescape(input) {
    return new DOMParser().parseFromString(input, "text/html").querySelector("html").textContent;
  }
  var VK = {
    debug: {
      getPlayer: getPlayer7,
      unescape
    },
    init: null,
    ready: () => !!getPlayer7(),
    info: createSiteInfo({
      name: () => "VK",
      title: () => unescape(getPlayer7()?.stats?.currentAudio?.title ?? ""),
      artist: () => unescape(getPlayer7()?.stats?.currentAudio?.performer ?? ""),
      album: () => "",
      // Apparently no way to get the album
      cover: () => getPlayer7()?.stats?.currentAudio?.coverUrl_p ?? "",
      state: () => !getPlayer7()?.getCurrentPlaylist() ? 2 /* STOPPED */ : getPlayer7().isPlaying() ? 0 /* PLAYING */ : 1 /* PAUSED */,
      position: () => (getPlayer7()?.getCurrentProgress() ?? 0) * VK.info.duration(),
      duration: () => getPlayer7()?.stats?.currentAudio?.duration ?? 0,
      volume: () => (getPlayer7()?.getVolume() ?? 1) ** (1 / 3) * 100,
      rating: () => 0,
      repeat: () => getPlayer7()?.isRepeatAll() ? 2 /* ALL */ : getPlayer7()?.isRepeatCurrentAudio() ? 4 /* ONE */ : 1 /* NONE */,
      shuffle: () => getPlayer7()?.getPlaylistQueue()?.shuffled ?? false
    }),
    events: {
      setState: (state) => {
        switch (state) {
          case 2 /* STOPPED */:
            _throw(getPlayer7()?.stop)();
            break;
          case 1 /* PAUSED */:
            _throw(getPlayer7()?.pause)();
            break;
          case 0 /* PLAYING */:
            _throw(getPlayer7()?.play)();
            break;
        }
      },
      skipPrevious: () => _throw(getPlayer7()?.playPrev)(),
      skipNext: () => _throw(getPlayer7()?.playNext)(),
      setPosition: (seconds) => _throw(getPlayer7()?.seekToTime)(seconds),
      setVolume: (volume) => _throw(getPlayer7()?.setVolume)((volume / 100) ** 3),
      setRating: null,
      setRepeat: (repeat) => {
        const player = _throw(getPlayer7());
        switch (repeat) {
          case 1 /* NONE */:
            if (player.isRepeatCurrentAudio()) player.toggleRepeatCurrentAudio();
            if (player.isRepeatAll()) player.toggleRepeatAll();
            break;
          case 2 /* ALL */:
            if (player.isRepeatCurrentAudio()) player.toggleRepeatCurrentAudio();
            if (!player.isRepeatAll()) player.toggleRepeatAll();
            break;
          case 4 /* ONE */:
            if (player.isRepeatAll()) player.toggleRepeatAll();
            if (!player.isRepeatCurrentAudio()) player.toggleRepeatCurrentAudio();
            break;
        }
      },
      setShuffle: (shuffle) => _throw(getPlayer7()?.getPlaylistQueue()?.shuffle)(shuffle)
    },
    controls: () => createDefaultControls(VK, {
      availableRepeat: 1 /* NONE */ | 2 /* ALL */ | 4 /* ONE */
    })
  };
  var VK_default = VK;

  // src/extension/content/injected/sites/YandexMusic.ts
  var YandexMusic = {
    debug: {},
    init: null,
    ready: () => !!navigator.mediaSession.metadata && (!!document.querySelector(".player-controls__btn_play") || !!document.querySelector('div[class*="SonataControlsDesktop_sonataButtons"] button[aria-label="\u0412\u043E\u0441\u043F\u0440\u043E\u0438\u0437\u0432\u0435\u0434\u0435\u043D\u0438\u0435"]') || !!document.querySelector('div[class*="SonataControlsDesktop_sonataButtons"] button[aria-label="Playback"]') || !!document.querySelector('div[class*="SonataControlsDesktop_sonataButtons"] button[aria-label="\u041F\u0430\u0443\u0437\u0430"]')) || !!document.querySelector('div[class*="SonataControlsDesktop_sonataButtons"] button[aria-label="Pause"]'),
    info: createSiteInfo({
      name: () => "Yandex Music",
      title: () => navigator.mediaSession.metadata?.title ?? "",
      artist: () => navigator.mediaSession.metadata?.artist ?? "",
      album: () => navigator.mediaSession.metadata?.album ?? "",
      cover: () => getMediaSessionCover(),
      state: () => {
        const el = document.querySelector(".player-controls__btn_play") ?? document.querySelector('div[class*="SonataControlsDesktop_sonataButtons"] button[aria-label="\u0412\u043E\u0441\u043F\u0440\u043E\u0438\u0437\u0432\u0435\u0434\u0435\u043D\u0438\u0435"]') ?? document.querySelector('div[class*="SonataControlsDesktop_sonataButtons"] button[aria-label="Playback"]') ?? document.querySelector('div[class*="SonataControlsDesktop_sonataButtons"] button[aria-label="\u041F\u0430\u0443\u0437\u0430"]') ?? document.querySelector('div[class*="SonataControlsDesktop_sonataButtons"] button[aria-label="Pause"]');
        if (!el) return 2 /* STOPPED */;
        return el.classList.contains("d-icon_play") || el.getAttribute("aria-label") === "\u0412\u043E\u0441\u043F\u0440\u043E\u0438\u0437\u0432\u0435\u0434\u0435\u043D\u0438\u0435" || el.getAttribute("aria-label") === "Playback" ? 1 /* PAUSED */ : 0 /* PLAYING */;
      },
      position: () => convertTimeToSeconds((document.querySelector(".progress__bar .progress__left") ?? document.querySelector('span[class*="Timecode_root_start"]'))?.innerText ?? "0"),
      duration: () => convertTimeToSeconds((document.querySelector(".progress__bar .progress__right") ?? document.querySelector('span[class*="Timecode_root_end"]'))?.innerText ?? "0"),
      volume: () => {
        const oldEl = document.querySelector(".volume__icon");
        if (oldEl) return oldEl.classList.contains(".volume__icon_mute") ? 0 : 100;
        const el = document.querySelector('input[aria-label="\u0423\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u0433\u0440\u043E\u043C\u043A\u043E\u0441\u0442\u044C\u044E"]');
        if (el) return el.valueAsNumber * 100;
        const endEl = document.querySelector('input[aria-label="Manage volume"]');
        if (endEl) return endEl.valueAsNumber * 100;
        return 100;
      },
      rating: () => {
        const oldEl = document.querySelector(".player-controls__track-controls .d-icon_heart-full");
        if (oldEl) return 5;
        const el = document.querySelector(`div[class*='PlayerBarDesktopWithBackgroundProgressBar_sonata'] button[aria-label="\u041D\u0440\u0430\u0432\u0438\u0442\u0441\u044F"]`) ?? document.querySelector(`div[class*='PlayerBarDesktopWithBackgroundProgressBar_sonata'] button[aria-label="Like"]`);
        if (el) return el.getAttribute("aria-pressed") === "true" ? 5 : 0;
        return 0;
      },
      repeat: () => {
        const oldEl = document.querySelector(".player-controls__btn_repeat");
        if (oldEl) {
          if (oldEl.classList.contains("player-controls__btn_repeat_state1")) return 2 /* ALL */;
          if (oldEl.classList.contains("player-controls__btn_repeat_state2")) return 4 /* ONE */;
        }
        const el = document.querySelector('div[class*="SonataControlsDesktop_buttonContainer"] button[aria-label*="\u041F\u043E\u0432\u0442\u043E\u0440"]') ?? document.querySelector('div[class*="SonataControlsDesktop_buttonContainer"] button[aria-label*="Repeat"]');
        if (el) {
          if (el.getAttribute("aria-label")?.startsWith("\u041F\u043E\u0432\u0442\u043E\u0440 \u0441\u043F\u0438\u0441\u043A\u0430") || el.getAttribute("aria-label")?.startsWith("Repeat playlist")) return 2 /* ALL */;
          if (el.getAttribute("aria-label") === "\u041F\u043E\u0432\u0442\u043E\u0440 \u0442\u0440\u0435\u043A\u0430" || el.getAttribute("aria-label") === "Repeat track") return 4 /* ONE */;
        }
        return 1 /* NONE */;
      },
      shuffle: () => {
        const oldEl = document.querySelector(".player-controls__btn_shuffle");
        if (oldEl) return oldEl.classList.contains("player-controls__btn_on") ?? false;
        const el = document.querySelector('div[class*="SonataControlsDesktop_buttonContainer"] button[aria-label*="\u043F\u043E\u0440\u044F\u0434"]') ?? document.querySelector('div[class*="SonataControlsDesktop_buttonContainer"] button[aria-label="Shuffle"]');
        if (el) return el.getAttribute("aria-pressed") === "true";
        return false;
      }
    }),
    events: {
      setState: (state) => {
        let button = document.querySelector(".player-controls__btn_play");
        if (!button) button = document.querySelector('div[class*="SonataControlsDesktop_sonataButtons"] button[aria-label="\u0412\u043E\u0441\u043F\u0440\u043E\u0438\u0437\u0432\u0435\u0434\u0435\u043D\u0438\u0435"]');
        if (!button) button = document.querySelector('div[class*="SonataControlsDesktop_sonataButtons"] button[aria-label="Playback"]');
        if (!button) button = document.querySelector('div[class*="SonataControlsDesktop_sonataButtons"] button[aria-label="\u041F\u0430\u0443\u0437\u0430"]');
        if (!button) button = document.querySelector('div[class*="SonataControlsDesktop_sonataButtons"] button[aria-label="Pause"]');
        if (!button) throw new Event("Failed to find button");
        const currentState = YandexMusic.info.state();
        setStatePlayPauseButton(button, currentState, state);
      },
      skipPrevious: () => {
        let button = document.querySelector(".d-icon_track-prev");
        if (!button) button = document.querySelector('div[class*="SonataControlsDesktop_sonataButtons"] button[aria-label*="\u041F\u0440\u0435\u0434\u044B\u0434\u0443\u0449"]');
        if (!button) button = document.querySelector('div[class*="SonataControlsDesktop_sonataButtons"] button[aria-label*="Prev"]');
        if (!button) throw new EventError();
        button.click();
      },
      skipNext: () => {
        let button = document.querySelector(".d-icon_track-next");
        if (!button) button = document.querySelector('div[class*="SonataControlsDesktop_sonataButtons"] button[aria-label*="\u0421\u043B\u0435\u0434\u0443\u044E\u0449"]');
        if (!button) button = document.querySelector('div[class*="SonataControlsDesktop_sonataButtons"] button[aria-label*="Next"]');
        if (!button) throw new EventError();
        button.click();
      },
      setPosition: (seconds) => {
        const percent = positionSecondsToPercent(YandexMusic, seconds);
        const el = document.querySelector(".progress__progress");
        if (!el) throw new EventError();
        const loc = el.getBoundingClientRect();
        const position = percent * loc.width;
        el.dispatchEvent(
          new MouseEvent("mousedown", {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: loc.left + position,
            clientY: loc.top + loc.height / 2
          })
        );
        el.dispatchEvent(
          new MouseEvent("mouseup", {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: loc.left + position,
            clientY: loc.top + loc.height / 2
          })
        );
      },
      setVolume: (volume) => {
        const currVolume = YandexMusic.info.volume();
        if (currVolume === 0 && volume > 0 || currVolume === 100 && volume < 100) {
          const button = document.querySelector(".volume__btn") ?? document.querySelector('div[class*="ChangeVolume_root"] button');
          if (!button) throw new EventError();
          button.click();
        }
      },
      setRating: (rating) => {
        ratingUtils.likeDislike(YandexMusic, rating, {
          toggleLike: () => {
            let button = document.querySelector(".player-controls__btn .d-icon_heart") ?? document.querySelector(`div[class*='PlayerBarDesktopWithBackgroundProgressBar_sonata'] button[aria-label="\u041D\u0440\u0430\u0432\u0438\u0442\u0441\u044F"]`);
            if (!button) button = document.querySelector(`div[class*='PlayerBarDesktopWithBackgroundProgressBar_sonata'] button[aria-label="Like"]`);
            if (!button) throw new EventError();
            button.click();
          },
          toggleDislike: () => {
            let button = document.querySelector(".player-controls__btn .d-icon_heart-full") ?? document.querySelector(`div[class*='PlayerBarDesktopWithBackgroundProgressBar_sonata'] button[aria-label="\u041D\u0440\u0430\u0432\u0438\u0442\u0441\u044F"]`);
            if (!button) button = document.querySelector(`div[class*='PlayerBarDesktopWithBackgroundProgressBar_sonata'] button[aria-label="Like"]`);
            if (!button) throw new EventError();
            button.click();
          }
        });
      },
      setRepeat: (repeat) => {
        const currentRepeat = YandexMusic.info.repeat();
        if (currentRepeat === repeat) return;
        const button = document.querySelector(".player-controls__btn_repeat") ?? document.querySelector('div[class*="SonataControlsDesktop_buttonContainer"] button[aria-label*="\u041F\u043E\u0432\u0442\u043E\u0440"]') ?? document.querySelector('div[class*="SonataControlsDesktop_buttonContainer"] button[aria-label*="Repeat"]');
        if (!button) throw new EventError();
        const repeatMap = {
          [1 /* NONE */]: 0,
          [2 /* ALL */]: 1,
          [4 /* ONE */]: 2
        };
        setRepeat(button, repeatMap, currentRepeat, repeat);
      },
      setShuffle: (shuffle) => {
        if (YandexMusic.info.shuffle() === shuffle) return;
        let button = document.querySelector(".player-controls__btn_shuffle");
        if (!button) button = document.querySelector('div[class*="SonataControlsDesktop_buttonContainer"] button[aria-label*="\u043F\u043E\u0440\u044F\u0434"]');
        if (!button) button = document.querySelector('div[class*="SonataControlsDesktop_buttonContainer"] button[aria-label="Shuffle"]');
        if (!button) throw new EventError();
        button.click();
      }
    },
    controls: () => createDefaultControls(YandexMusic, {
      ratingSystem: 2 /* LIKE_DISLIKE */,
      availableRepeat: 1 /* NONE */ | 2 /* ALL */ | 4 /* ONE */,
      canSkipPrevious: notDisabled(document.querySelector(".d-icon_track-prev") ?? document.querySelector('div[class*="SonataControlsDesktop_sonataButtons"] button[aria-label*="\u041F\u0440\u0435\u0434\u044B\u0434\u0443\u0449"]') ?? document.querySelector('div[class*="SonataControlsDesktop_sonataButtons"] button[aria-label*="Prev"]')),
      canSkipNext: notDisabled(document.querySelector(".d-icon_track-next") ?? document.querySelector('div[class*="SonataControlsDesktop_sonataButtons"] button[aria-label*="\u0421\u043B\u0435\u0434\u0443\u044E\u0449"]') ?? document.querySelector('div[class*="SonataControlsDesktop_sonataButtons"] button[aria-label*="Next"]'))
    })
  };
  var YandexMusic_default = YandexMusic;

  // src/extension/content/injected/sites/YouTube.ts
  var getContainer = () => Utils2.getContainer();
  var Utils2 = {
    getContainer: () => {
      const previewPlayer = document.querySelector("ytd-video-preview");
      if (previewPlayer?.active) return previewPlayer;
      const shortsPlayer = document.querySelector("ytd-shorts");
      if (shortsPlayer?.active) return shortsPlayer;
      const miniPlayer = document.querySelector("ytd-miniplayer");
      if (miniPlayer?.active) return miniPlayer;
      const flexyPlayer = document.querySelector("ytd-watch-flexy");
      if (flexyPlayer?.active) return flexyPlayer;
      return null;
    },
    getRatingButtons: () => {
      let likeButton = null;
      let dislikeButton = null;
      const container = getContainer();
      if (!container) return { likeButton, dislikeButton };
      if (container.nodeName === "YTD-SHORTS") {
        likeButton = container.querySelector("ytd-reel-video-renderer[is-active]")?.querySelector("#like-button button") ?? null;
      } else {
        likeButton = container.querySelector("like-button-view-model button");
      }
      if (container.nodeName === "YTD-SHORTS") {
        dislikeButton = container.querySelector("ytd-reel-video-renderer[is-active]")?.querySelector("#dislike-button button") ?? null;
      } else {
        dislikeButton = container.querySelector("dislike-button-view-model button");
      }
      return {
        likeButton,
        dislikeButton
      };
    },
    getVideoDetails: () => {
      let details;
      const container = Utils2.getContainer();
      if (!container) return {};
      switch (container.localName) {
        case "ytd-video-preview":
          details = container?.videoPreviewFetchRequest?.result_?.videoDetails;
          break;
        case "ytd-miniplayer":
          details = container?.watchResponse?.playerResponse?.videoDetails;
          break;
        case "ytd-shorts":
        case "ytd-watch-flexy":
          details = container?.playerData?.videoDetails;
          break;
        default:
          details = document.querySelector("ytd-app")?.data?.playerResponse?.videoDetails;
      }
      return details ?? {};
    },
    getPlaylistDetails: () => {
      return Utils2.getContainer()?.querySelector("#playlist")?.data ?? {};
    },
    findChapterListInComments: () => {
      const currentURL = new URL(window.location.href);
      function getSeconds(el) {
        if (!el.href) return null;
        const linkURL = new URL(el.href);
        if (linkURL.pathname === currentURL.pathname && linkURL.searchParams.get("v") === currentURL.searchParams.get("v")) {
          const timeString = linkURL.searchParams.get("t");
          if (timeString !== null) {
            const time = parseInt(timeString);
            if (!isNaN(time)) return time;
          }
        }
        return null;
      }
      const lists = Array.from(document.querySelectorAll("ytd-comment-thread-renderer > ytd-comment-renderer#comment")).map(
        (comment) => Array.from(comment.querySelector("#content-text")?.children || []).map((el) => getSeconds(el)).filter((t) => t !== null)
      ).filter((list) => list.length > 2).sort((a, b) => a.length - b.length);
      return lists[0] || null;
    },
    findMarkerList: (panel) => {
      if (!panel) return null;
      const links = Array.from(panel.querySelectorAll("ytd-macro-markers-list-item-renderer > a"));
      const times = links.map((el) => {
        if (!el.href) return null;
        const linkURL = new URL(el.href);
        const timeString = linkURL.searchParams.get("t");
        if (timeString !== null) {
          const time = parseInt(timeString);
          if (!isNaN(time)) return time;
        }
        return null;
      }).filter((t) => t !== null);
      if (times.length > 2) return times;
      return null;
    },
    findChapterList: () => {
      const container = getContainer();
      if (container?.localName !== "ytd-watch-flexy" && container?.id !== "content") return null;
      const descriptionChapters = document.querySelector(
        'ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-macro-markers-description-chapters"]'
      );
      const descriptionChaptersList = Utils2.findMarkerList(descriptionChapters);
      if (descriptionChaptersList) return descriptionChaptersList;
      const commentList = Utils2.findChapterListInComments();
      if (commentList) return commentList;
      const autoChapters = document.querySelector(
        'ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-macro-markers-auto-chapters"]'
      );
      const autoChaptersList = Utils2.findMarkerList(autoChapters);
      if (autoChaptersList) return autoChaptersList;
      return null;
    },
    findNearestChapters: () => {
      if (!InjectedUtils.getSettings().YouTubeSkipChapters) return null;
      const timeList = Utils2.findChapterList()?.sort((a, b) => a - b);
      if (!timeList) return null;
      const current = getContainer()?.querySelector(".html5-main-video[src]")?.currentTime || 0;
      let next = null;
      let previous = null;
      for (let i = 0; i < timeList.length; i++) {
        if (timeList[i] > current) {
          next = timeList[i];
          break;
        }
        previous = current - timeList[i] <= 3 ? previous : timeList[i];
      }
      return { next, previous };
    },
    findBiggestImage: (images) => {
      if (images.length === 0) return null;
      const biggestImage = images.reduce((a, b) => {
        const aSize = a.width * a.height;
        const bSize = b.width * b.height;
        return bSize - aSize > 0 ? b : a;
      }, images[0]);
      return biggestImage.url;
    }
  };
  var YouTube = {
    debug: {
      getContainer,
      Utils: Utils2
    },
    init: null,
    ready: () => true,
    info: createSiteInfo({
      name: () => "YouTube",
      title: () => {
        const details = Utils2.getVideoDetails();
        if (details?.title) return details.title;
        return "";
      },
      artist: () => {
        const details = Utils2.getVideoDetails();
        if (details?.author) return details.author;
        return "";
      },
      album: () => {
        const details = Utils2.getPlaylistDetails();
        if (details?.title) return details.title;
        return "";
      },
      cover: () => {
        const details = Utils2.getVideoDetails();
        if (details.thumbnail?.thumbnails) {
          const url = Utils2.findBiggestImage(details.thumbnail.thumbnails);
          if (url) return url.split("?")[0];
        }
        return "";
      },
      state: () => {
        const video = getContainer()?.querySelector(".html5-main-video[src]");
        if (!video) return 2 /* STOPPED */;
        return video.paused ? 1 /* PAUSED */ : 0 /* PLAYING */;
      },
      position: () => getContainer()?.player?.getCurrentTime() ?? 0,
      duration: () => getContainer()?.player?.getDuration() ?? 0,
      volume: () => getContainer()?.player?.isMuted() ? 0 : getContainer()?.player?.getVolume() ?? 100,
      rating: () => {
        const buttons = Utils2.getRatingButtons();
        if (buttons.likeButton && buttons.likeButton.getAttribute("aria-pressed") == "true") return 5;
        else if (buttons.dislikeButton && buttons.dislikeButton.getAttribute("aria-pressed") == "true") return 1;
        else return 0;
      },
      repeat: () => {
        if (getContainer()?.querySelector(".html5-main-video[src]")?.loop) return 4 /* ONE */;
        const playlistRepeatButtonSvgPath = getContainer()?.querySelector("#playlist-action-menu path")?.getAttribute("d");
        const svgPathLoopPlaylist = "M20 14h2v5l-16.16.02 1.77 1.77L6.2 22.2 1.99 18l4.21-4.21 1.41 1.41-1.82 1.82L20 17v-3zM4 7l14.21-.02-1.82 1.82 1.41 1.41L22.01 6 17.8 1.79 16.39 3.2l1.77 1.77L2 5v6h2V7z";
        if (playlistRepeatButtonSvgPath === svgPathLoopPlaylist) return 2 /* ALL */;
        return 1 /* NONE */;
      },
      shuffle: () => getContainer()?.querySelectorAll("#playlist-action-menu button")[1]?.getAttribute("aria-pressed") === "true"
    }),
    events: {
      setState: (state) => {
        switch (state) {
          case 2 /* STOPPED */:
            _throw(getContainer()?.player?.stopVideo)();
            break;
          case 1 /* PAUSED */:
            _throw(getContainer()?.player?.pauseVideo)();
            break;
          case 0 /* PLAYING */:
            _throw(getContainer()?.player?.playVideo)();
            break;
        }
      },
      skipPrevious: () => {
        const chapters = Utils2.findNearestChapters();
        if (chapters?.previous) return YouTube.events.setPosition?.(chapters.previous);
        _throw(getContainer()?.player?.previousVideo)();
      },
      skipNext: () => {
        const chapters = Utils2.findNearestChapters();
        if (chapters?.next) return YouTube.events.setPosition?.(chapters.next);
        _throw(getContainer()?.player?.nextVideo)();
      },
      setPosition: (seconds) => _throw(getContainer()?.player?.seekTo)(seconds),
      setVolume: (volume) => _throw(getContainer()?.player?.setVolume)(volume),
      setRating: (rating) => {
        ratingUtils.likeDislike(YouTube, rating, {
          toggleLike: () => {
            const buttons = Utils2.getRatingButtons();
            if (!buttons.likeButton) {
              throw new EventError();
            }
            buttons.likeButton.click();
          },
          toggleDislike: () => {
            const buttons = Utils2.getRatingButtons();
            if (!buttons.dislikeButton) {
              throw new EventError();
            }
            buttons.dislikeButton.click();
          }
        });
      },
      setRepeat: (repeat) => {
        const playlistRepeatButton = _throw(getContainer()).querySelector("#playlist-action-menu button");
        if (playlistRepeatButton) {
          const currentRepeat = YouTube.info.repeat();
          if (currentRepeat === repeat) return;
          const repeatMap = {
            [1 /* NONE */]: 0,
            [2 /* ALL */]: 1,
            [4 /* ONE */]: 2
          };
          setRepeat(playlistRepeatButton, repeatMap, currentRepeat, repeat);
        } else {
          const video = _throw(getContainer()).querySelector(".html5-main-video[src]");
          if (!video) throw new EventError();
          video.loop = repeat === 4 /* ONE */;
        }
      },
      setShuffle: (shuffle) => {
        if (YouTube.info.shuffle() === shuffle) return;
        const button = _throw(getContainer()).querySelectorAll("#playlist-action-menu button")[1];
        if (!button) throw new EventError();
        button.click();
      }
    },
    controls: () => createDefaultControls(YouTube, {
      ratingSystem: 2 /* LIKE_DISLIKE */,
      availableRepeat: (() => {
        const playlistRepeatButton = document.querySelector("#playlist-action-menu button");
        if (playlistRepeatButton) return 1 /* NONE */ | 2 /* ALL */ | 4 /* ONE */;
        return 1 /* NONE */ | 4 /* ONE */;
      })(),
      canSkipPrevious: notDisabled(getContainer()?.querySelector(".ytp-prev-button, #navigation-button-up button")),
      canSkipNext: notDisabled(getContainer()?.querySelector(".ytp-next-button, #navigation-button-down button"))
    })
  };
  var YouTube_default = YouTube;

  // src/extension/content/injected/sites/YouTubeEmbeds.ts
  var getPlayer8 = () => document.querySelector("#movie_player");
  var _shuffle = false;
  var YouTubeEmbeds = {
    debug: {
      getPlayer: getPlayer8
    },
    init: null,
    ready: () => !!document.querySelector(".ytp-title-text")?.innerText.length && !document.querySelector(".html5-video-player")?.classList.contains("unstarted-mode"),
    info: createSiteInfo({
      name: () => "YouTube Embeds",
      title: () => navigator.mediaSession.metadata?.title ?? "",
      artist: () => navigator.mediaSession.metadata?.artist ?? "",
      album: () => navigator.mediaSession.metadata?.album ?? "",
      cover: () => getMediaSessionCover(),
      state: () => {
        const state = getPlayer8()?.getPlayerState();
        switch (state) {
          case 1:
            return 0 /* PLAYING */;
          case 2:
            return 1 /* PAUSED */;
          default:
            return 2 /* STOPPED */;
        }
      },
      position: () => getPlayer8()?.getCurrentTime() ?? 0,
      duration: () => getPlayer8()?.getDuration() ?? 0,
      volume: () => getPlayer8()?.getVolume() ?? 100,
      rating: () => 0,
      repeat: () => {
        const video = document.querySelector("video");
        if (!video || !video.loop) return 1 /* NONE */;
        return 4 /* ONE */;
      },
      shuffle: () => _shuffle
    }),
    events: {
      setState: (state) => {
        switch (state) {
          case 2 /* STOPPED */:
            _throw(getPlayer8()?.stopVideo)();
            break;
          case 1 /* PAUSED */:
            _throw(getPlayer8()?.pauseVideo)();
            break;
          case 0 /* PLAYING */:
            _throw(getPlayer8()?.playVideo)();
            break;
        }
      },
      skipPrevious: () => _throw(getPlayer8()?.previousVideo)(),
      skipNext: () => _throw(getPlayer8()?.nextVideo)(),
      setPosition: (seconds) => _throw(getPlayer8()?.seekTo)(seconds),
      setVolume: (volume) => _throw(getPlayer8()?.setVolume)(volume),
      setRating: null,
      setRepeat: (repeat) => {
        const video = document.querySelector("video");
        if (!video) throw new EventError();
        video.loop = repeat === 4 /* ONE */;
      },
      setShuffle: (shuffle) => {
        _shuffle = shuffle;
        _throw(getPlayer8()?.setShuffle)(shuffle);
      }
    },
    controls: () => createDefaultControls(YouTubeEmbeds, {
      availableRepeat: 1 /* NONE */ | 4 /* ONE */
    })
  };
  var YouTubeEmbeds_default = YouTubeEmbeds;

  // src/extension/content/injected/sites/YouTubeMusic.ts
  var getPlayer9 = () => {
    const bar = document.querySelector("ytmusic-player-bar");
    if (bar?.playerApi) return bar.playerApi;
    const video = document.querySelector("video");
    if (!bar || !video) return void 0;
    const skip = (label) => {
      const button = bar.querySelector(`button[aria-label="${label}"]`);
      if (!button || button.disabled) throw new EventError();
      button.click();
    };
    return {
      isReady: () => video.readyState >= HTMLMediaElement.HAVE_METADATA,
      getPlayerState: () => video.ended ? 0 : video.paused ? 2 : 1,
      getCurrentTime: () => video.currentTime,
      getVolume: () => video.muted ? 0 : video.volume * 100,
      playVideo: () => video.play(),
      pauseVideo: () => video.pause(),
      stopVideo: () => {
        video.pause();
        video.currentTime = 0;
      },
      seekTo: (seconds) => {
        if (!Number.isFinite(seconds) || !Number.isFinite(video.duration) || video.duration <= 0) throw new EventError();
        video.currentTime = Math.max(0, Math.min(seconds, video.duration));
      },
      setVolume: (volume) => {
        if (!Number.isFinite(volume)) throw new EventError();
        video.volume = Math.max(0, Math.min(volume / 100, 1));
      },
      previousVideo: () => skip("Previous"),
      nextVideo: () => skip("Next")
    };
  };
  var YouTubeMusic = {
    debug: {
      getPlayer: getPlayer9
    },
    init: null,
    ready: () => getPlayer9()?.isReady(),
    info: createSiteInfo({
      name: () => "YouTube Music",
      title: () => navigator.mediaSession.metadata?.title ?? "",
      artist: () => navigator.mediaSession.metadata?.artist ?? "",
      album: () => navigator.mediaSession.metadata?.album ?? "",
      cover: () => (
        // This won't return the highest quality cover, but it's good enough for now.
        // Check the git history for how we used to do it. I changed it back to this
        // because the cover would flicker and I couldn't be bothered to fix it :3
        getMediaSessionCover().split("?")[0]
      ),
      state: () => {
        const state = getPlayer9()?.getPlayerState();
        switch (state) {
          case 1:
            return 0 /* PLAYING */;
          case 2:
            return 1 /* PAUSED */;
          default:
            return 2 /* STOPPED */;
        }
      },
      position: () => getPlayer9()?.getCurrentTime() ?? 0,
      // `getPlayer()?.getDuration()` and `getPlayer()?.getProgressState().duration`
      // report incorrectly for premium users.
      // see https://github.com/keifufu/WebNowPlaying/issues/29
      duration: () => {
        const timeInfo = document.querySelector(".time-info")?.innerText ?? "0:00 / 0:00";
        const duration = timeInfo.trim().split(" / ")[1];
        return convertTimeToSeconds(duration);
      },
      volume: () => getPlayer9()?.getVolume() ?? 100,
      rating: () => {
        const likeButtonPressed = document.querySelectorAll(".middle-controls-buttons yt-button-shape")[1]?.getAttribute("aria-pressed") === "true";
        if (likeButtonPressed) return 5;
        const dislikeButtonPressed = document.querySelector(".middle-controls-buttons yt-button-shape")?.getAttribute("aria-pressed") === "true";
        if (dislikeButtonPressed) return 1;
        return 0;
      },
      repeat: () => {
        const state = document.querySelector("ytmusic-player-bar")?.getAttribute("repeat-mode");
        switch (state) {
          case "ONE":
            return 4 /* ONE */;
          case "ALL":
            return 2 /* ALL */;
          default:
            return 1 /* NONE */;
        }
      },
      // There is no shuffle state
      shuffle: () => false
    }),
    events: {
      setState: (state) => {
        switch (state) {
          case 2 /* STOPPED */:
            _throw(getPlayer9()?.stopVideo)();
            break;
          case 1 /* PAUSED */:
            _throw(getPlayer9()?.pauseVideo)();
            break;
          case 0 /* PLAYING */:
            _throw(getPlayer9()?.playVideo)();
            break;
        }
      },
      skipPrevious: () => _throw(getPlayer9()?.previousVideo)(),
      skipNext: () => _throw(getPlayer9()?.nextVideo)(),
      setPosition: (seconds) => _throw(getPlayer9()?.seekTo)(seconds),
      setVolume: (volume) => _throw(getPlayer9()?.setVolume)(volume),
      setRating: (rating) => {
        ratingUtils.likeDislike(YouTubeMusic, rating, {
          toggleLike: () => {
            const button = document.querySelectorAll(".middle-controls-buttons button")[1];
            if (!button) throw new EventError();
            button.click();
          },
          toggleDislike: () => {
            const button = document.querySelector(".middle-controls-buttons button");
            if (!button) throw new EventError();
            button.click();
          }
        });
      },
      setRepeat: (repeat) => {
        const currentRepeat = YouTubeMusic.info.repeat();
        if (currentRepeat === repeat) return;
        const button = document.querySelector(".repeat");
        if (!button) throw new EventError();
        const repeatMap = {
          [1 /* NONE */]: 0,
          [2 /* ALL */]: 1,
          [4 /* ONE */]: 2
        };
        setRepeat(button, repeatMap, currentRepeat, repeat);
      },
      setShuffle: () => {
        const button = document.querySelector(".shuffle");
        if (!button) throw new EventError();
        button.click();
      }
    },
    controls: () => createDefaultControls(YouTubeMusic, {
      ratingSystem: 2 /* LIKE_DISLIKE */,
      availableRepeat: 1 /* NONE */ | 2 /* ALL */ | 4 /* ONE */
    })
  };
  var YouTubeMusic_default = YouTubeMusic;

  // src/extension/content/injected/injected.ts
  var reqCount = 0;
  var lastState = 2 /* STOPPED */;
  var firstRequest = false;
  var sites = [
    AppleMusic_default,
    Bandcamp_default,
    Deezer_default,
    Generic_default,
    Invidious_default,
    Jellyfin_default,
    Kick_default,
    Navidrome_default,
    Netflix_default,
    Pandora_default,
    Plex_default,
    RadioAddict_default,
    SoundCloud_default,
    Spotify_default,
    Tidal_default,
    Twitch_default,
    VK_default,
    YandexMusic_default,
    YouTube_default,
    YouTubeEmbeds_default,
    YouTubeMusic_default
  ];
  window._wnp = {};
  sites.forEach((site) => {
    window._wnp[site.info.name().replace(" ", "")] = site;
  });
  InjectedUtils.init();
  window.addEventListener("message", (msg) => {
    if (msg.data.type !== "wnp-message") return;
    const { messageId, siteName, func, args } = msg.data;
    const site = sites.find((site2) => site2.info.name() == siteName);
    if (!site) return sendResponse(messageId, 2 /* FAILED */);
    try {
      switch (func) {
        case "init":
          if (site.init) {
            site.init();
          }
          break;
        case "getPlayerOptimized": {
          if (!site.ready()) return sendResponse(messageId, defaultPlayer);
          const state = site.info.state();
          if (state != lastState || state == 0 /* PLAYING */ || firstRequest) {
            lastState = state;
            firstRequest = false;
            return sendResponse(messageId, getPlayer10(site));
          } else {
            reqCount++;
            if (reqCount < 4) return sendResponse(messageId, null);
            reqCount = 0;
            sendResponse(messageId, getPlayer10(site));
          }
          break;
        }
        case "getPlayer":
          sendResponse(messageId, getPlayer10(site));
          break;
        default:
          site.events[func](args);
          sendResponse(messageId, 1 /* SUCCEEDED */);
          break;
      }
    } catch (err) {
      if (err instanceof EventError) {
        sendResponse(messageId, 2 /* FAILED */);
      } else {
        console.error("[WebNowPlaying] Failed to handle event error (2)", err);
        sendResponse(messageId, 2 /* FAILED */);
      }
    }
  });
  function getPlayer10(site) {
    const player = {
      ...defaultPlayer,
      name: site.info.name(),
      title: site.info.title(),
      artist: site.info.artist(),
      album: site.info.album(),
      cover: site.info.cover(),
      state: site.info.state(),
      position: site.info.position(),
      duration: site.info.duration(),
      volume: site.info.volume(),
      rating: site.info.rating(),
      repeat: site.info.repeat(),
      shuffle: site.info.shuffle(),
      ratingSystem: site.controls().ratingSystem,
      availableRepeat: site.controls().availableRepeat,
      canSetState: site.controls().canSetState,
      canSkipPrevious: site.controls().canSkipPrevious,
      canSkipNext: site.controls().canSkipNext,
      canSetPosition: site.controls().canSetPosition,
      canSetVolume: site.controls().canSetVolume,
      canSetRating: site.controls().canSetRating,
      canSetRepeat: site.controls().canSetRepeat,
      canSetShuffle: site.controls().canSetShuffle
    };
    return player;
  }
  function sendResponse(messageId, returnValue) {
    window.postMessage({
      type: "wnp-response",
      messageId,
      returnValue
    });
  }
})();
