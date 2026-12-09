"use strict";
(() => {
  // src/utils/misc.ts
  function randomToken(length = 24) {
    const characters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    const randomChars = Array.from({ length }, () => characters.charAt(Math.floor(Math.random() * characters.length)));
    return randomChars.join("");
  }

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
    connectSocket: (port2) => _sendSwMessage({ event: "connectSocket", port: port2 }),
    disconnectSocket: (port2) => _sendSwMessage({ event: "disconnectSocket", port: port2 }),
    getGithubVersion: (gh) => _sendSwMessage({ event: "getGithubVersion", gh }, "Error"),
    sendEventResult: (eventSocketPort, eventId, eventResult) => _sendSwMessage({ event: "sendEventResult", eventSocketPort, eventId, eventResult }),
    getPortId: () => _sendSwMessage({ event: "getPortId" })
  };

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

  // src/extension/content/content.ts
  var exec = async function(func, args, shouldThrow = true) {
    const res = await ContentUtils.execFunc(this.name, func, args);
    if (shouldThrow && res === 2 /* FAILED */) {
      throw new EventError();
    }
    return res;
  };
  var siteIndex = [
    {
      match: () => window.location.hostname === "music.apple.com",
      name: "Apple Music",
      exec
    },
    {
      match: () => window.location.hostname.endsWith("bandcamp.com") || !!document.querySelector('[content="@bandcamp"]'),
      name: "Bandcamp",
      exec
    },
    {
      match: () => window.location.hostname === "www.deezer.com",
      name: "Deezer",
      exec
    },
    {
      match: () => !!document.querySelector('link[title="Invidious"]'),
      name: "Invidious",
      exec
    },
    {
      match: () => !!document.querySelector('[content="Jellyfin"]'),
      name: "Jellyfin",
      exec
    },
    {
      match: () => window.location.hostname === "kick.com",
      name: "Kick",
      exec
    },
    {
      match: () => !!document.querySelector('[content="Navidrome"]'),
      name: "Navidrome",
      exec
    },
    {
      match: () => window.location.hostname === "www.netflix.com",
      name: "Netflix",
      exec
    },
    {
      match: () => window.location.hostname === "www.pandora.com",
      name: "Pandora",
      exec
    },
    {
      match: () => !!document.querySelector("#plex"),
      name: "Plex",
      exec
    },
    {
      match: () => window.location.hostname === "www.radio-addict.com",
      name: "Radio Addict",
      exec
    },
    {
      match: () => window.location.hostname === "soundcloud.com",
      name: "SoundCloud",
      exec
    },
    {
      match: () => window.location.hostname === "open.spotify.com",
      name: "Spotify",
      exec
    },
    {
      match: () => window.location.hostname === "listen.tidal.com",
      name: "Tidal",
      exec
    },
    {
      match: () => window.location.hostname === "www.twitch.tv",
      name: "Twitch",
      exec
    },
    {
      match: () => window.location.hostname === "vk.com" && !window.location.pathname.startsWith("/q_frame"),
      name: "VK",
      exec
    },
    {
      match: () => window.location.hostname === "music.yandex.ru" || window.location.hostname === "music.yandex.com",
      name: "Yandex Music",
      exec
    },
    {
      match: () => window.location.hostname === "www.youtube.com" && !window.location.pathname.startsWith("/embed"),
      name: "YouTube",
      exec
    },
    {
      match: () => window.location.hostname === "www.youtube.com" && window.location.pathname.startsWith("/embed"),
      name: "YouTube Embeds",
      exec
    },
    {
      match: () => window.location.hostname === "music.youtube.com",
      name: "YouTube Music",
      exec
    }
  ];
  var GenericSite = {
    match: () => {
      const settings = ContentUtils.getSettings();
      if (settings.useGeneric) {
        if (settings.useGenericList) {
          if (settings.isListBlocked && settings.genericList.includes(location.hostname)) return false;
          if (!settings.isListBlocked && !settings.genericList.includes(location.hostname)) return false;
        }
        return true;
      }
      return false;
    },
    name: "Generic",
    exec
  };
  var port;
  var infoPort = null;
  var _currentSite = null;
  var _lastLocation = "";
  var _settings = defaultSettings;
  var ContentUtils = {
    getSettings: () => _settings,
    init: async () => {
      _settings = await ServiceWorkerUtils.getSettings();
      const onChange = (e) => {
        if (e.matches) ServiceWorkerUtils.setColorScheme("light");
        else ServiceWorkerUtils.setColorScheme("dark");
      };
      onChange(matchMedia("(prefers-color-scheme: light)"));
      matchMedia("(prefers-color-scheme: light)").addEventListener("change", onChange);
      if (ContentUtils.getCurrentSite() !== null) {
        document.querySelector("#wnp-injected")?.remove();
        const script = document.createElement("script");
        script.id = "wnp-injected";
        script.src = chrome.runtime.getURL("injected.js");
        document.documentElement.appendChild(script);
      }
      if (ContentUtils.getCurrentSite() !== null) {
        const portId = await ServiceWorkerUtils.getPortId();
        if (portId == null) {
          console.error("[WebNowPlaying] Failed to get a port id, why?");
          return;
        }
        ContentUtils.connectPort(portId);
      }
      window.addEventListener("message", (msg) => {
        if (msg.data.type !== "wnp-info") return;
        if (msg.data.subscribe === true) {
          ContentUtils.connectInfoPort();
        } else if (msg.data.subscribe === false) {
          if (!infoPort) return;
          infoPort.disconnect();
          infoPort = null;
          window.postMessage(
            {
              type: "wnp-info",
              player: defaultPlayer
            },
            "*"
          );
        } else if (msg.data.command) {
          if (!infoPort) return;
          infoPort.postMessage(msg.data.command);
        }
      });
    },
    connectInfoPort() {
      infoPort = chrome.runtime.connect({ name: "info" });
      infoPort.onDisconnect.addListener(() => ContentUtils.connectInfoPort());
      infoPort.onMessage.addListener((message) => {
        if (message.player) {
          window.postMessage(
            {
              type: "wnp-info",
              player: message.player
            },
            "*"
          );
        }
      });
    },
    connectPort(id) {
      port = chrome.runtime.connect({ name: id.toString() });
      port.onDisconnect.addListener(() => ContentUtils.connectPort(id));
      port.onMessage.addListener(ContentUtils.onMessage);
    },
    async onMessage(message, port2) {
      switch (message.event) {
        case "getPlayer":
        case "getPlayerOptimized": {
          const player = await getPlayer(message.event === "getPlayerOptimized");
          port2.postMessage({
            event: "player",
            player
          });
          break;
        }
        case "executeEvent":
          if (!message.communicationRevision || !message.eventData) break;
          switch (message.communicationRevision) {
            case "legacy":
              OnEventLegacy(message.eventData);
              break;
            case "1":
              OnEventRev1(message.eventData);
              break;
            case "2":
              OnEventRev2(message.eventData);
              break;
            case "3":
              OnEventRev3(message.eventData, message.eventId, message.eventSocketPort);
              break;
            default:
              break;
          }
          break;
      }
    },
    execFunc: (siteName, func, args) => {
      return new Promise((resolve) => {
        const messageId = randomToken();
        const listener = (msg) => {
          if (msg.data.type === "wnp-response" && msg.data.messageId === messageId) {
            resolve(msg.data.returnValue);
            window.removeEventListener("message", listener);
          }
        };
        window.addEventListener("message", listener);
        window.postMessage({ type: "wnp-message", messageId, siteName, func, args }, "*");
      });
    },
    getCurrentSite() {
      if (_lastLocation == document.location.href) return _currentSite;
      const settings = ContentUtils.getSettings();
      let match = false;
      let currentSite = null;
      for (const site of siteIndex) {
        if (site.match()) {
          match = true;
          if (!settings.disabledSites.includes(site.name)) currentSite = site;
        }
      }
      if (!match && GenericSite.match()) {
        currentSite = GenericSite;
        GenericSite.exec("init", void 0);
      }
      _currentSite = currentSite;
      _lastLocation = document.location.href;
      return currentSite;
    }
  };
  ContentUtils.init();
  var playerCache = /* @__PURE__ */ new Map();
  async function getPlayer(optimized = false) {
    const site = ContentUtils.getCurrentSite();
    if (!site) return {};
    const player = await site.exec(optimized ? "getPlayerOptimized" : "getPlayer", void 0);
    if (!player) return {};
    const result = {};
    if (!playerCache.get("createdAt")) {
      result.createdAt = Date.now();
      playerCache.set("createdAt", result.createdAt);
    }
    for (const key in player) {
      if (key === "updatedAt" || key === "createdAt" || key === "activeAt" || key === "id") continue;
      const value = player[key];
      if (playerCache.get(key) !== value) {
        playerCache.set(key, value);
        result[key] = value;
        result.updatedAt = Date.now();
        if (key === "artist" || key == "title") {
          result.artist = sanitizeArtist(player.artist);
          result.title = sanitizeTitle(player.title, result.artist);
        }
        if (key === "state" || key === "title" || key === "volume" && player.state === 0 /* PLAYING */) {
          result.activeAt = Date.now();
        }
      }
    }
    return result;
  }
  function sanitizeArtist(artist) {
    const settings = ContentUtils.getSettings();
    if (settings.enabledSanitizationId.includes("sanitizeArtist")) {
      artist = artist.replace(/\s?-\s?topic/i, "").trim();
      artist = artist.replace(/\s?VEVO/i, "").trim();
    }
    return artist;
  }
  function sanitizeTitle(title, sanitizedArtist) {
    const settings = ContentUtils.getSettings();
    if (settings.enabledSanitizationId.includes("sanitizeTitle")) {
      const junk = [
        /\b(official video)\b/gi,
        /\(official video\)/gi,
        /\b(music video)\b/gi,
        /\(music video\)/gi,
        /\b(official lyric video)\b/gi,
        /\(official lyric video\)/gi,
        /\b(official audio)\b/gi,
        /\(official audio\)/gi,
        /\b(lyrics)\b/gi,
        /\(lyrics\)/gi
      ];
      junk.forEach((pattern) => {
        title = title.replace(pattern, "").trim();
      });
    }
    if (settings.enabledSanitizationId.includes("removeDuplicateArtists")) {
      title = title.replace(new RegExp(`${sanitizedArtist}\\s?-\\s?`, "i"), "").trim();
    }
    if (settings.enabledSanitizationId.includes("standardizeFeaturing")) {
      const featuringPattern = /\b(feat\.?|featuring|ft\.?)\b/gi;
      title = title.replace(featuringPattern, "ft.").trim();
      if (settings.enabledSanitizationId.includes("moveFeaturingToEnd")) {
        let featuringText = "";
        title = title.replace(/\(ft\. ([^)]+)\)/g, (match, group1) => {
          featuringText = group1;
          return "";
        }).trim();
        if (featuringText.length > 0) {
          title = title.replace(featuringPattern, "").trim() + " ft. " + featuringText;
        }
      } else {
        title = title.replace(/\(ft\. ([^)]+)\)/g, "ft. $1").trim();
      }
    }
    return title.replaceAll("  ", " ");
  }
  async function OnEventLegacy(message) {
    try {
      let Events;
      ((Events2) => {
        Events2[Events2["PLAYPAUSE"] = 0] = "PLAYPAUSE";
        Events2[Events2["PREVIOUS"] = 1] = "PREVIOUS";
        Events2[Events2["NEXT"] = 2] = "NEXT";
        Events2[Events2["SETPOSITION"] = 3] = "SETPOSITION";
        Events2[Events2["SETVOLUME"] = 4] = "SETVOLUME";
        Events2[Events2["REPEAT"] = 5] = "REPEAT";
        Events2[Events2["SHUFFLE"] = 6] = "SHUFFLE";
        Events2[Events2["TOGGLETHUMBSUP"] = 7] = "TOGGLETHUMBSUP";
        Events2[Events2["TOGGLETHUMBSDOWN"] = 8] = "TOGGLETHUMBSDOWN";
        Events2[Events2["RATING"] = 9] = "RATING";
      })(Events || (Events = {}));
      const site = ContentUtils.getCurrentSite();
      if (!site) return null;
      const [type, data] = message.toUpperCase().split(" ");
      const player = await site.exec("getPlayer", void 0);
      switch (Events[type]) {
        case 0 /* PLAYPAUSE */:
          if (!player.canSetState) throw new EventError();
          await site.exec("setState", player.state === 0 /* PLAYING */ ? 1 /* PAUSED */ : 0 /* PLAYING */);
          break;
        case 1 /* PREVIOUS */:
          if (!player.canSkipPrevious) throw new EventError();
          await site.exec("setPosition", 0, false);
          await site.exec("skipPrevious", void 0);
          break;
        case 2 /* NEXT */:
          if (!player.canSkipNext) throw new EventError();
          await site.exec("skipNext", void 0);
          break;
        case 3 /* SETPOSITION */: {
          if (!player.canSetPosition) throw new EventError();
          const [
            positionInSeconds
            /* , positionPercentStr */
          ] = data.split(":");
          const res1 = await site.exec("setPosition", parseInt(positionInSeconds), false);
          if (res1 === 2 /* FAILED */) throw new EventError();
          break;
        }
        case 4 /* SETVOLUME */:
          if (!player.canSetVolume) throw new EventError();
          await site.exec("setVolume", parseInt(data));
          break;
        case 5 /* REPEAT */: {
          if (!player.canSetRepeat) throw new EventError();
          let nextRepeat = player.repeat;
          const supportsNone = player.availableRepeat & 1 /* NONE */;
          const supportsAll = player.availableRepeat & 2 /* ALL */;
          const supportsOne = player.availableRepeat & 4 /* ONE */;
          switch (player.repeat) {
            case 1 /* NONE */:
              nextRepeat = supportsAll ? 2 /* ALL */ : supportsOne ? 4 /* ONE */ : player.repeat;
              break;
            case 2 /* ALL */:
              nextRepeat = supportsOne ? 4 /* ONE */ : supportsNone ? 1 /* NONE */ : player.repeat;
              break;
            case 4 /* ONE */:
              nextRepeat = supportsNone ? 1 /* NONE */ : supportsAll ? 2 /* ALL */ : player.repeat;
              break;
          }
          if (nextRepeat == player.repeat) throw new EventError();
          await site.exec("setRepeat", nextRepeat);
          break;
        }
        case 6 /* SHUFFLE */:
          if (!player.canSetShuffle) throw new EventError();
          await site.exec("setShuffle", !player.shuffle);
          break;
        case 7 /* TOGGLETHUMBSUP */:
          if (!player.canSetRating) throw new EventError();
          await site.exec("setRating", player.rating === 5 ? 0 : 5);
          break;
        case 8 /* TOGGLETHUMBSDOWN */:
          if (!player.canSetRating) throw new EventError();
          await site.exec("setRating", player.rating === 1 ? 0 : 1);
          break;
        case 9 /* RATING */:
          if (!player.canSetRating) throw new EventError();
          await site.exec("setRating", parseInt(data));
          break;
        default:
          break;
      }
    } catch (err) {
    }
  }
  async function OnEventRev1(message) {
    try {
      let Events;
      ((Events2) => {
        Events2[Events2["TOGGLE_PLAYING"] = 0] = "TOGGLE_PLAYING";
        Events2[Events2["PREVIOUS"] = 1] = "PREVIOUS";
        Events2[Events2["NEXT"] = 2] = "NEXT";
        Events2[Events2["SET_POSITION"] = 3] = "SET_POSITION";
        Events2[Events2["SET_VOLUME"] = 4] = "SET_VOLUME";
        Events2[Events2["TOGGLE_REPEAT"] = 5] = "TOGGLE_REPEAT";
        Events2[Events2["TOGGLE_SHUFFLE"] = 6] = "TOGGLE_SHUFFLE";
        Events2[Events2["TOGGLE_THUMBS_UP"] = 7] = "TOGGLE_THUMBS_UP";
        Events2[Events2["TOGGLE_THUMBS_DOWN"] = 8] = "TOGGLE_THUMBS_DOWN";
        Events2[Events2["SET_RATING"] = 9] = "SET_RATING";
      })(Events || (Events = {}));
      const site = ContentUtils.getCurrentSite();
      if (!site) return null;
      const [type, data] = message.toUpperCase().split(" ");
      const player = await site.exec("getPlayer", void 0);
      switch (Events[type]) {
        case 0 /* TOGGLE_PLAYING */:
          if (!player.canSetState) throw new EventError();
          await site.exec("setState", player.state === 0 /* PLAYING */ ? 1 /* PAUSED */ : 0 /* PLAYING */);
          break;
        case 1 /* PREVIOUS */:
          if (!player.canSkipPrevious) throw new EventError();
          await site.exec("setPosition", 0, false);
          await site.exec("skipPrevious", void 0);
          break;
        case 2 /* NEXT */:
          if (!player.canSkipNext) throw new EventError();
          await site.exec("skipNext", void 0);
          break;
        case 3 /* SET_POSITION */: {
          if (!player.canSetPosition) throw new EventError();
          const [
            positionInSeconds
            /* , positionPercent */
          ] = data.split(":");
          const res1 = await site.exec("setPosition", parseInt(positionInSeconds), false);
          if (res1 === 2 /* FAILED */) throw new EventError();
          break;
        }
        case 4 /* SET_VOLUME */:
          if (!player.canSetVolume) throw new EventError();
          await site.exec("setVolume", parseInt(data));
          break;
        case 5 /* TOGGLE_REPEAT */: {
          if (!player.canSetRepeat) throw new EventError();
          let nextRepeat = player.repeat;
          const supportsNone = player.availableRepeat & 1 /* NONE */;
          const supportsAll = player.availableRepeat & 2 /* ALL */;
          const supportsOne = player.availableRepeat & 4 /* ONE */;
          switch (player.repeat) {
            case 1 /* NONE */:
              nextRepeat = supportsAll ? 2 /* ALL */ : supportsOne ? 4 /* ONE */ : player.repeat;
              break;
            case 2 /* ALL */:
              nextRepeat = supportsOne ? 4 /* ONE */ : supportsNone ? 1 /* NONE */ : player.repeat;
              break;
            case 4 /* ONE */:
              nextRepeat = supportsNone ? 1 /* NONE */ : supportsAll ? 2 /* ALL */ : player.repeat;
              break;
          }
          if (nextRepeat == player.repeat) throw new EventError();
          await site.exec("setRepeat", nextRepeat);
          break;
        }
        case 6 /* TOGGLE_SHUFFLE */:
          if (!player.canSetShuffle) throw new EventError();
          await site.exec("setShuffle", !player.shuffle);
          break;
        case 7 /* TOGGLE_THUMBS_UP */:
          if (!player.canSetRating) throw new EventError();
          await site.exec("setRating", player.rating === 5 ? 0 : 5);
          break;
        case 8 /* TOGGLE_THUMBS_DOWN */:
          if (!player.canSetRating) throw new EventError();
          await site.exec("setRating", player.rating === 1 ? 0 : 1);
          break;
        case 9 /* SET_RATING */:
          if (!player.canSetRating) throw new EventError();
          await site.exec("setRating", parseInt(data));
          break;
        default:
          break;
      }
    } catch (err) {
    }
  }
  async function OnEventRev2(message) {
    try {
      let Events;
      ((Events2) => {
        Events2[Events2["TRY_SET_STATE"] = 0] = "TRY_SET_STATE";
        Events2[Events2["TRY_SKIP_PREVIOUS"] = 1] = "TRY_SKIP_PREVIOUS";
        Events2[Events2["TRY_SKIP_NEXT"] = 2] = "TRY_SKIP_NEXT";
        Events2[Events2["TRY_SET_POSITION"] = 3] = "TRY_SET_POSITION";
        Events2[Events2["TRY_SET_VOLUME"] = 4] = "TRY_SET_VOLUME";
        Events2[Events2["TRY_TOGGLE_REPEAT_MODE"] = 5] = "TRY_TOGGLE_REPEAT_MODE";
        Events2[Events2["TRY_TOGGLE_SHUFFLE_ACTIVE"] = 6] = "TRY_TOGGLE_SHUFFLE_ACTIVE";
        Events2[Events2["TRY_SET_RATING"] = 7] = "TRY_SET_RATING";
      })(Events || (Events = {}));
      const site = ContentUtils.getCurrentSite();
      if (!site) return null;
      const [type, data] = message.toUpperCase().split(" ");
      const player = await site.exec("getPlayer", void 0);
      switch (Events[type]) {
        case 0 /* TRY_SET_STATE */:
          if (!player.canSetState) throw new EventError();
          await site.exec("setState", data === "STOPPED" ? 2 /* STOPPED */ : data === "PLAYING" ? 0 /* PLAYING */ : 1 /* PAUSED */);
          break;
        case 1 /* TRY_SKIP_PREVIOUS */:
          if (!player.canSkipPrevious) throw new EventError();
          await site.exec("setPosition", 0, false);
          await site.exec("skipPrevious", void 0);
          break;
        case 2 /* TRY_SKIP_NEXT */:
          if (!player.canSkipNext) throw new EventError();
          await site.exec("skipNext", void 0);
          break;
        case 3 /* TRY_SET_POSITION */: {
          if (!player.canSetPosition) throw new EventError();
          const [
            positionInSeconds
            /* , positionPercent */
          ] = data.split(":");
          const res1 = await site.exec("setPosition", parseInt(positionInSeconds), false);
          if (res1 === 2 /* FAILED */) throw new EventError();
          break;
        }
        case 4 /* TRY_SET_VOLUME */:
          if (!player.canSetVolume) throw new EventError();
          await site.exec("setVolume", parseInt(data));
          break;
        case 5 /* TRY_TOGGLE_REPEAT_MODE */: {
          if (!player.canSetRepeat) throw new EventError();
          let nextRepeat = player.repeat;
          const supportsNone = player.availableRepeat & 1 /* NONE */;
          const supportsAll = player.availableRepeat & 2 /* ALL */;
          const supportsOne = player.availableRepeat & 4 /* ONE */;
          switch (player.repeat) {
            case 1 /* NONE */:
              nextRepeat = supportsAll ? 2 /* ALL */ : supportsOne ? 4 /* ONE */ : player.repeat;
              break;
            case 2 /* ALL */:
              nextRepeat = supportsOne ? 4 /* ONE */ : supportsNone ? 1 /* NONE */ : player.repeat;
              break;
            case 4 /* ONE */:
              nextRepeat = supportsNone ? 1 /* NONE */ : supportsAll ? 2 /* ALL */ : player.repeat;
              break;
          }
          if (nextRepeat == player.repeat) throw new EventError();
          await site.exec("setRepeat", nextRepeat);
          break;
        }
        case 6 /* TRY_TOGGLE_SHUFFLE_ACTIVE */:
          if (!player.canSetShuffle) throw new EventError();
          await site.exec("setShuffle", !player.shuffle);
          break;
        case 7 /* TRY_SET_RATING */:
          if (!player.canSetRating) throw new EventError();
          await site.exec("setRating", parseInt(data));
          break;
        default:
          break;
      }
    } catch (err) {
    }
  }
  async function OnEventRev3(message, eventId, eventSocketPort) {
    try {
      let Events;
      ((Events2) => {
        Events2[Events2["TRY_SET_STATE"] = 0] = "TRY_SET_STATE";
        Events2[Events2["TRY_SKIP_PREVIOUS"] = 1] = "TRY_SKIP_PREVIOUS";
        Events2[Events2["TRY_SKIP_NEXT"] = 2] = "TRY_SKIP_NEXT";
        Events2[Events2["TRY_SET_POSITION"] = 3] = "TRY_SET_POSITION";
        Events2[Events2["TRY_SET_VOLUME"] = 4] = "TRY_SET_VOLUME";
        Events2[Events2["TRY_SET_RATING"] = 5] = "TRY_SET_RATING";
        Events2[Events2["TRY_SET_REPEAT"] = 6] = "TRY_SET_REPEAT";
        Events2[Events2["TRY_SET_SHUFFLE"] = 7] = "TRY_SET_SHUFFLE";
      })(Events || (Events = {}));
      const site = ContentUtils.getCurrentSite();
      if (!site) return null;
      const [type, data] = message.split(" ");
      const player = await site.exec("getPlayer", void 0);
      switch (parseInt(type)) {
        case 0 /* TRY_SET_STATE */:
          if (!player.canSetState) throw new EventError();
          await site.exec("setState", parseInt(data));
          break;
        case 1 /* TRY_SKIP_PREVIOUS */:
          if (!player.canSkipPrevious) throw new EventError();
          await site.exec("setPosition", 0, false);
          await site.exec("skipPrevious", void 0);
          break;
        case 2 /* TRY_SKIP_NEXT */:
          if (!player.canSkipNext) throw new EventError();
          await site.exec("skipNext", void 0);
          break;
        case 3 /* TRY_SET_POSITION */:
          if (!player.canSetPosition) throw new EventError();
          await site.exec("setPosition", parseInt(data));
          break;
        case 4 /* TRY_SET_VOLUME */:
          if (!player.canSetVolume) throw new EventError();
          await site.exec("setVolume", parseInt(data));
          break;
        case 5 /* TRY_SET_RATING */:
          if (!player.canSetRating) throw new EventError();
          await site.exec("setRating", parseInt(data));
          break;
        case 6 /* TRY_SET_REPEAT */: {
          if (!player.canSetRating) throw new EventError();
          const repeat = data === "ALL" ? 2 /* ALL */ : data === "ONE" ? 4 /* ONE */ : 1 /* NONE */;
          if (!(player.availableRepeat & repeat)) throw new EventError();
          await site.exec("setRepeat", repeat);
          break;
        }
        case 7 /* TRY_SET_SHUFFLE */:
          if (!player.canSetShuffle) throw new EventError();
          await site.exec("setShuffle", !!parseInt(data));
          break;
      }
      ServiceWorkerUtils.sendEventResult(eventSocketPort, eventId, 1 /* SUCCEEDED */);
    } catch (err) {
      if (err instanceof EventError) {
        ServiceWorkerUtils.sendEventResult(eventSocketPort, eventId, 2 /* FAILED */);
      } else {
        console.error("[WebNowPlaying] Failed to handle event error (1)", err);
        ServiceWorkerUtils.sendEventResult(eventSocketPort, eventId, 2 /* FAILED */);
      }
    }
  }
})();
