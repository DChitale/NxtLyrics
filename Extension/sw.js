"use strict";
(() => {
  // src/utils/misc.ts
  function pad(num, size) {
    return num.toString().padStart(size, "0");
  }
  function timeInSecondsToString(time) {
    if (isNaN(time)) return "0:00";
    const minutes = Math.floor(time / 60);
    const seconds = Math.floor(time % 60);
    if (minutes < 60) {
      return `${minutes}:${pad(seconds, 2)}`;
    } else {
      const hours = Math.floor(minutes / 60);
      const remainingMinutes = minutes % 60;
      return `${hours}:${pad(remainingMinutes, 2)}:${pad(seconds, 2)}`;
    }
  }
  function isVersionOutdated(currentVersion, latestVersion) {
    const [major, minor, patch] = latestVersion.split(".").map((v) => parseInt(v));
    const [major2, minor2, patch2] = currentVersion.split(".").map((v) => parseInt(v));
    if (major2 < major || major2 === major && minor2 < minor || major2 === major && minor2 === minor && patch2 < patch) return true;
    else return false;
  }
  async function getVersionFromGithub(gh) {
    try {
      const releaseApiLink = `https://api.github.com/repos/${gh}/releases`;
      const response = await fetch(releaseApiLink);
      if (response.ok) {
        const json = await response.json();
        let tag = "Error";
        for (let i = 0; i < json.length; i++) {
          if (json[i].prerelease === false && json[i].tag_name) {
            tag = json[i].tag_name;
            break;
          }
        }
        if (tag.startsWith("v")) tag = tag.slice(1);
        return tag;
      }
      return "Error";
    } catch {
      return "Error";
    }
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
  var BuiltInAdapters = [
    {
      official: true,
      name: "Rainmeter Adapter",
      displayName: "Rainmeter",
      port: 8974,
      gh: "keifufu/WebNowPlaying-Rainmeter",
      authors: [
        {
          name: "keifufu",
          link: "https://github.com/keifufu"
        },
        {
          name: "tjhrulz",
          link: "https://github.com/tjhrulz"
        }
      ]
    },
    {
      official: true,
      name: "OBS Adapter",
      displayName: "OBS",
      port: 6534,
      gh: "keifufu/WebNowPlaying-OBS",
      authors: [
        {
          name: "keifufu",
          link: "https://github.com/keifufu"
        }
      ]
    },
    {
      official: true,
      name: "CLI Adapter",
      displayName: "CLI",
      port: 5468,
      gh: "keifufu/WebNowPlaying-CLI",
      authors: [
        {
          name: "keifufu",
          link: "https://github.com/keifufu"
        }
      ]
    },
    {
      official: false,
      name: "Macro Deck Adapter",
      displayName: "Macro Deck 2",
      port: 8698,
      gh: "jbcarreon123/WebNowPlaying-Redux-Macro-Deck",
      authors: [
        {
          name: "jbcarreon123",
          link: "https://github.com/jbcarreon123"
        }
      ]
    }
  ];
  var defaultSocketInfoState = {
    version: "0.0.0",
    isConnected: false,
    isConnecting: false,
    reconnectAttempts: 0,
    _isPlaceholder: true
  };

  // src/extension/types.ts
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

  // src/extension/sw/shared.ts
  var settingsMap = {
    // updateFrequencyMs: 'updateFrequencyMs2',
    customAdapters: "customAdapters2"
  };
  var replaceKeys = (_settings) => {
    const settings2 = { ..._settings };
    for (const [_key, _newKey] of Object.entries(settingsMap)) {
      const key = _key;
      const newKey = _newKey;
      settings2[newKey] = settings2[key];
      delete settings2[key];
    }
    return settings2;
  };
  var undoReplaceKeys = (_settings) => {
    const settings2 = { ..._settings };
    for (const [_newKey, _key] of Object.entries(settingsMap)) {
      const key = _key;
      const newKey = _newKey;
      settings2[newKey] = settings2[key];
      delete settings2[key];
    }
    return settings2;
  };
  var readSettings = () => {
    return new Promise((resolve) => {
      if (typeof browser === "undefined") {
        chrome.storage.local.get(
          {
            ...replaceKeys(defaultSettings)
          },
          (items) => {
            resolve(undoReplaceKeys(items));
          }
        );
      } else {
        browser.storage.local.get({
          ...replaceKeys(defaultSettings)
        }).then((items) => {
          resolve(undoReplaceKeys(items));
        }).catch(() => {
          resolve(defaultSettings);
        });
      }
    });
  };
  var saveSettings = (settings2) => {
    chrome.storage.local.set({ ...replaceKeys(settings2) });
  };
  var ghCache = /* @__PURE__ */ new Map();
  var getGithubVersion = async (gh) => {
    const cachedResult = ghCache.get(gh);
    if (cachedResult) {
      return cachedResult;
    } else {
      const version = await getVersionFromGithub(gh);
      if (version !== "Error") ghCache.set(gh, version);
      return version;
    }
  };
  var setBadge = (badgeText, title) => {
    chrome.action.setBadgeText({ text: badgeText });
    chrome.action.setBadgeBackgroundColor({ color: [255, 0, 0, 255] });
    chrome.action.setTitle({
      title
    });
  };
  var setOutdated = () => {
    setBadge("!", "One of your adapters is oudated. Click to check.");
  };

  // src/extension/sw/socket.ts
  var WNPSocket = class {
    ws = null;
    adapter;
    cache = /* @__PURE__ */ new Map();
    reconnectAttempts = 0;
    version = "0.0.0";
    communicationRevision = null;
    versionConnectionTimeout = null;
    isClosed = false;
    executeEvent;
    constructor(adapter, executeEvent2) {
      this.adapter = adapter;
      this.executeEvent = executeEvent2;
      this.init();
    }
    init() {
      if (this.isClosed) return;
      this.ws = new WebSocket(`ws://127.0.0.1:${this.adapter.port}`);
      this.ws.onopen = this.onOpen.bind(this);
      this.ws.onclose = this.onClose.bind(this);
      this.ws.onerror = this.onError.bind(this);
      this.ws.onmessage = this.onMessage.bind(this);
    }
    get isConnected() {
      return this.ws?.readyState === WebSocket.OPEN;
    }
    get isConnecting() {
      return !this.isClosed && this.ws?.readyState !== WebSocket.OPEN;
    }
    close() {
      this.isClosed = true;
      this.cleanup();
    }
    cleanup() {
      this.cache = /* @__PURE__ */ new Map();
      this.communicationRevision = null;
      this.version = "0.0.0";
      if (this.versionConnectionTimeout) clearTimeout(this.versionConnectionTimeout);
      if (this.ws) {
        this.ws.onclose = null;
        this.ws.close();
      }
    }
    retry() {
      if (this.isClosed) return;
      this.cleanup();
      this.reconnectAttempts++;
      this.init();
    }
    send(data) {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      this.ws.send(data);
    }
    onOpen() {
      this.reconnectAttempts = 0;
      this.versionConnectionTimeout = setTimeout(() => {
        if (this.communicationRevision === null) {
          this.communicationRevision = "legacy";
          this.version = "0.5.0";
        }
      }, 1e3);
    }
    onClose() {
      this.retry();
    }
    onError() {
      this.retry();
    }
    async onMessage(event) {
      if (this.communicationRevision) {
        this.executeEvent(this.adapter.port, this.communicationRevision, event.data);
      } else {
        if (event.data.startsWith("Version:")) {
          this.communicationRevision = "legacy";
          this.version = "0.5.0";
          setOutdated();
        } else if (event.data.startsWith("ADAPTER_VERSION ")) {
          this.communicationRevision = event.data.split(";")[1].split(" ")[1];
          const adapterVersion = event.data.split(" ")[1].split(";")[0];
          this.version = adapterVersion;
          if (this.adapter.gh) {
            const githubVersion = await getGithubVersion(this.adapter.gh);
            if (githubVersion === "Error") return;
            if (isVersionOutdated(adapterVersion, githubVersion)) setOutdated();
          }
          this.sendSettings();
        } else {
          this.communicationRevision = "legacy";
          this.version = "0.5.0";
          setOutdated();
        }
      }
    }
    async sendSettings(_settings) {
      let settings2 = _settings;
      if (!settings2) settings2 = await readSettings();
      switch (this.communicationRevision) {
        case "legacy":
        case "1":
          break;
        case "2":
          this.send(`USE_NATIVE_APIS ${settings2.useDesktopPlayers}`);
          break;
        case "3":
          this.send(`${4 /* USE_DESKTOP_PLAYERS */} ${settings2.useDesktopPlayers ? 1 : 0}`);
          break;
      }
    }
    sendUpdate(player, playerDictionary2, oldPlayer, partialPlayer) {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      switch (this.communicationRevision) {
        case "legacy":
          SendPlayerLegacy(this, player);
          break;
        case "1":
          SendPlayerRev1(this, player);
          break;
        case "2":
          SendPlayerRev2(this, player);
          break;
        case "3":
          SendPlayerRev3(this, playerDictionary2, oldPlayer, partialPlayer);
          break;
        default:
          break;
      }
    }
  };
  function SendPlayerLegacy(self, player) {
    for (let key in player) {
      if ([
        "id",
        "availableRepeat",
        "canSetState",
        "canSkipPrevious",
        "canSkipNext",
        "canSetPosition",
        "canSetVolume",
        "canSetRating",
        "canSetRepeat",
        "canSetShuffle",
        "ratingSystem",
        "createdAt",
        "updatedAt",
        "activeAt"
      ].includes(key))
        continue;
      let value = player[key];
      if (key === "name") key = "player";
      if (key === "state") value = value === 0 /* PLAYING */ ? 1 : value === 1 /* PAUSED */ ? 2 : 0;
      else if (key === "duration") value = timeInSecondsToString(value);
      else if (key === "position") value = timeInSecondsToString(value);
      else if (key === "repeat") value = value === 2 /* ALL */ ? 2 : value === 4 /* ONE */ ? 1 : 0;
      else if (key === "shuffle") value = value ? 1 : 0;
      if (value !== null && value !== self.cache.get(key)) {
        self.send(`${key.toUpperCase()}:${value}`);
        self.cache.set(key, value);
      }
    }
  }
  function SendPlayerRev1(self, player) {
    for (let key in player) {
      if ([
        "id",
        "ratingSystem",
        "availableRepeat",
        "canSetState",
        "canSkipPrevious",
        "canSkipNext",
        "canSetPosition",
        "canSetVolume",
        "canSetRating",
        "canSetRepeat",
        "canSetShuffle",
        "createdAt",
        "updatedAt",
        "activeAt"
      ].includes(key))
        continue;
      let value = player[key];
      if (key === "name") key = "player";
      if (key === "duration") value = timeInSecondsToString(value);
      else if (key === "position") value = timeInSecondsToString(value);
      else if (key === "state") value = value === 1 /* PAUSED */ ? "PAUSED" : value === 0 /* PLAYING */ ? "PLAYING" : "STOPPED";
      else if (key === "repeat") value = value === 1 /* NONE */ ? "NONE" : value === 2 /* ALL */ ? "ALL" : "ONE";
      if (value !== null && value !== self.cache.get(key)) {
        self.send(`${key.toUpperCase()} ${value}`);
        self.cache.set(key, value);
      }
    }
  }
  function SendPlayerRev2(self, player) {
    const formatKey = (key) => key.replace(/([a-z])([A-Z])/g, "$1_$2").toUpperCase();
    for (let key in player) {
      if ([
        "id",
        "ratingSystem",
        "availableRepeat",
        "canSkipPrevious",
        "canSkipNext",
        "canSetPosition",
        "canSetVolume",
        "canSetRepeat",
        "canSetShuffle",
        "canSetRating",
        "createdAt",
        "updatedAt",
        "activeAt"
      ].includes(key))
        continue;
      let value = player[key];
      if (key === "name") key = "playerName";
      else if (key === "cover") key = "coverUrl";
      else if (key === "position") key = "positionSeconds";
      else if (key === "duration") key = "durationSeconds";
      else if (key === "repeat") key = "repeatMode";
      else if (key === "shuffle") key = "shuffleActive";
      if (key === "state") value = value === 1 /* PAUSED */ ? "PAUSED" : value === 0 /* PLAYING */ ? "PLAYING" : "STOPPED";
      else if (key === "repeatMode") value = value === 1 /* NONE */ ? "NONE" : value === 2 /* ALL */ ? "ALL" : "ONE";
      if (key === "canSetState") {
        key = "playerControls";
        const val = {
          supports_play_pause: player.canSetState,
          supports_skip_previous: player.canSkipPrevious,
          supports_skip_next: player.canSkipNext,
          supports_set_position: player.canSetPosition,
          supports_set_volume: player.canSetVolume,
          supports_toggle_repeat_mode: player.canSetRepeat,
          supports_toggle_shuffle_active: player.canSetShuffle,
          supports_set_rating: player.canSetRating,
          rating_system: player.ratingSystem === 0 /* NONE */ ? "NONE" : player.ratingSystem === 1 /* LIKE */ ? "LIKE" : player.ratingSystem === 2 /* LIKE_DISLIKE */ ? "LIKE_DISLIKE" : "SCALE"
        };
        value = JSON.stringify(val);
      }
      if (value !== null && value !== self.cache.get(key)) {
        self.send(`${formatKey(key)} ${value}`);
        self.cache.set(key, value);
      }
    }
  }
  function makePlayerData(player) {
    return [
      player.id,
      player.name,
      player.title,
      player.artist,
      player.album,
      player.cover,
      player.state,
      player.position,
      player.duration,
      player.volume,
      player.rating,
      player.repeat,
      player.shuffle,
      player.ratingSystem,
      player.availableRepeat,
      player.canSetState,
      player.canSkipPrevious,
      player.canSkipNext,
      player.canSetPosition,
      player.canSetVolume,
      player.canSetRating,
      player.canSetRepeat,
      player.canSetShuffle,
      player.createdAt,
      player.updatedAt,
      player.activeAt
    ].map(
      (val) => typeof val === "string" ? val.length == 0 ? String.fromCharCode(1) : val.replaceAll("|", "\\|") : typeof val === "boolean" ? val ? 1 : 0 : val
    ).join("|") + "|";
  }
  var failedCoverBlob = {
    failed: true,
    blob: new Blob()
  };
  async function convertToPng(blob) {
    const data = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(data.width, data.height);
    const ctx = canvas.getContext("2d");
    canvas.width = data.width;
    canvas.height = data.height;
    ctx?.drawImage(data, 0, 0);
    return await canvas.convertToBlob({ type: "image/png" });
  }
  async function requestCoverBlob(cover) {
    return new Promise(async (resolve) => {
      try {
        const response = await fetch(cover);
        const contentType = response.headers.get("content-type");
        let blob = void 0;
        if (contentType) {
          if (contentType.includes("image/png")) {
            blob = await response.blob();
          } else if (contentType.includes("image/jpeg")) {
            blob = await convertToPng(await response.blob());
          } else if (contentType.includes("image/webp")) {
            blob = await convertToPng(await response.blob());
          } else {
            console.error(`File extension not supported for cover: ${cover}`);
            return resolve(failedCoverBlob);
          }
        }
        if (blob != void 0) {
          resolve({
            failed: false,
            blob
          });
        } else {
          resolve(failedCoverBlob);
        }
      } catch (error) {
        console.error(`Failed to download cover from ${cover}: ${error}`);
        resolve(failedCoverBlob);
      }
    });
  }
  async function sendCoverRev3(self, id, cover) {
    return new Promise(async (resolve) => {
      try {
        const cover_blob = await requestCoverBlob(cover);
        if (cover_blob.failed) {
          return resolve(false);
        }
        const reader = new FileReader();
        reader.onload = () => {
          const fileArrayBuffer = reader.result;
          const totalLength = 4 + fileArrayBuffer.byteLength;
          const combinedArrayBuffer = new ArrayBuffer(totalLength);
          const dataView = new DataView(combinedArrayBuffer);
          dataView.setUint32(0, id, true);
          const fileData = new Uint8Array(fileArrayBuffer);
          const combinedData = new Uint8Array(combinedArrayBuffer, 4);
          combinedData.set(fileData);
          self.send(combinedArrayBuffer);
          resolve(true);
        };
        reader.readAsArrayBuffer(cover_blob.blob);
      } catch (error) {
        console.error(`Failed to download cover from ${cover}: ${error}`);
        resolve(false);
      }
    });
  }
  function SendPlayerRev3(self, playerDictionary2, oldPlayer, partialPlayer) {
    playerDictionary2.forEach(async (player, key) => {
      if (!self.cache.has(key)) {
        self.cache.set(key, player);
        if (player.cover) {
          const success = await sendCoverRev3(self, player.id, player.cover);
          if (!success) {
            player.cover = "";
          }
        }
        const playerData = makePlayerData(player);
        self.send(`${0 /* PLAYER_ADDED */} ${player.id} ${playerData}`);
      } else {
        if (oldPlayer && player.id === oldPlayer.id) {
          if (Object.keys(partialPlayer).length === 0) return;
          if (partialPlayer.cover) {
            const success = await sendCoverRev3(self, player.id, partialPlayer.cover);
            if (!success) {
              partialPlayer.cover = "";
            }
          }
          const playerData = makePlayerData(partialPlayer);
          self.send(`${1 /* PLAYER_UPDATED */} ${player.id} ${playerData}`);
        }
      }
    });
    self.cache.forEach((player, key) => {
      if (!playerDictionary2.has(key)) {
        self.send(`${2 /* PLAYER_REMOVED */} ${player.id}`);
        self.cache.delete(key);
      }
    });
  }

  // src/extension/sw/port.ts
  var disconnectTimeouts = /* @__PURE__ */ new Map();
  var playerDictionary = /* @__PURE__ */ new Map();
  var ports = /* @__PURE__ */ new Map();
  var sockets = /* @__PURE__ */ new Map();
  var activePlayerId = null;
  function sendEventResult(eventSocketPort, eventId, eventStatus) {
    const socket = sockets.get(eventSocketPort);
    if (socket) {
      switch (socket.communicationRevision) {
        case "legacy":
        case "1":
        case "2":
          break;
        case "3":
          socket.send(`${3 /* EVENT_RESULT */} ${eventId} ${eventStatus}`);
          break;
      }
    }
  }
  function sendUpdateToAll(oldPlayer, partialPlayer) {
    for (const socket of sockets.values()) {
      socket.sendUpdate(playerDictionary.get(activePlayerId ?? "") ?? defaultPlayer, playerDictionary, oldPlayer, partialPlayer);
    }
    for (const port of infoPorts.values()) {
      port.postMessage({ player: playerDictionary.get(activePlayerId ?? "") ?? defaultPlayer });
    }
  }
  function executeEvent(eventSocketPort, communicationRevision, eventData) {
    switch (communicationRevision) {
      case "legacy":
      case "1":
      case "2": {
        const port = ports.get(activePlayerId ?? "");
        if (!port) return;
        port.postMessage({
          event: "executeEvent",
          communicationRevision,
          eventData
        });
        port.postMessage({ event: "getPlayer" });
        break;
      }
      case "3": {
        const [id, eventId, ...data] = eventData.split(" ");
        const port = ports.get(id);
        if (!port) {
          return sendEventResult(eventSocketPort, eventId, 2 /* FAILED */);
        }
        port.postMessage({
          event: "executeEvent",
          communicationRevision,
          eventId,
          eventData: data.join(" "),
          eventSocketPort
        });
        port.postMessage({ event: "getPlayer" });
        break;
      }
    }
  }
  function recalculateActivePlayer() {
    let _activePlayerId = null;
    let maxActiveAt = 0;
    let foundActive = false;
    for (const [id, player] of playerDictionary) {
      if (player.state === 0 /* PLAYING */ && player.volume > 0 && player.activeAt > maxActiveAt) {
        _activePlayerId = id;
        maxActiveAt = player.activeAt;
        foundActive = true;
      } else if (player.state === 0 /* PLAYING */ && !foundActive) {
        _activePlayerId = id;
        maxActiveAt = player.activeAt;
      } else if (player.state !== 0 /* PLAYING */ && player.activeAt > maxActiveAt && !foundActive) {
        const isActivePlaying = _activePlayerId === null ? false : playerDictionary.get(_activePlayerId)?.state === 0 /* PLAYING */;
        if (!isActivePlaying) {
          _activePlayerId = id;
          maxActiveAt = player.activeAt;
        }
      }
    }
    activePlayerId = _activePlayerId;
  }
  var infoPorts = /* @__PURE__ */ new Map();
  var infoPortsId = 0;
  function onPortConnect(port) {
    if (port.name === "info") {
      const id = infoPortsId++;
      infoPorts.set(id, port);
      port.onDisconnect.addListener(() => {
        infoPorts.delete(id);
      });
      port.onMessage.addListener((msg) => {
        executeEvent(0, "3", `${activePlayerId} 0 ${msg}`);
      });
      return;
    }
    clearTimeout(disconnectTimeouts.get(port.name));
    disconnectTimeouts.delete(port.name);
    ports.set(port.name, port);
    const timer = setTimeout(() => {
      ports.delete(port.name);
      port.disconnect();
    }, 25e4);
    port.onMessage.addListener(onPortMessage);
    port.onDisconnect.addListener(() => {
      clearTimeout(timer);
      ports.delete(port.name);
      disconnectTimeouts.set(
        port.name,
        setTimeout(() => {
          playerDictionary.delete(port.name);
          recalculateActivePlayer();
          sendUpdateToAll(null, {});
        }, 500)
      );
    });
  }
  function onPortMessage(message, port) {
    switch (message.event) {
      case "player": {
        if (Object.keys(message.player).length == 0) break;
        const currentPlayer = playerDictionary.get(port.name);
        let activeAtChanged = false;
        let activeAt = message.player.activeAt ?? currentPlayer?.activeAt ?? 0;
        if ((message.player.title ?? currentPlayer?.title ?? "").length == 0) {
          activeAt = 0;
          activeAtChanged = true;
        }
        playerDictionary.set(port.name, {
          ...currentPlayer || defaultPlayer,
          ...message.player,
          id: currentPlayer?.id ?? parseInt(port.name),
          activeAt
        });
        if (message.player.activeAt || activeAtChanged) {
          recalculateActivePlayer();
        }
        if (activeAtChanged) {
          message.player.activeAt = activeAt;
        }
        sendUpdateToAll(currentPlayer ?? null, message.player);
        break;
      }
    }
  }
  var settings;
  async function updateSettings() {
    settings = await readSettings();
    sockets.forEach((socket) => socket.sendSettings(settings));
  }
  var updateInterval = null;
  async function reloadSockets() {
    settings = await readSettings();
    if (updateInterval) clearInterval(updateInterval);
    for (const [key, socket] of sockets.entries()) {
      socket.close();
      sockets.delete(key);
    }
    for (const adapter of BuiltInAdapters) {
      if (settings.enabledBuiltInAdapters.includes(adapter.name)) sockets.set(adapter.port, new WNPSocket(adapter, executeEvent));
    }
    for (const adapter of settings.customAdapters) {
      if (adapter.enabled && adapter.port !== 0) sockets.set(adapter.port, new WNPSocket(adapter, executeEvent));
    }
    updateInterval = setInterval(() => {
      for (const port of ports.values()) {
        port.postMessage({ event: "getPlayerOptimized" });
      }
    }, 250);
  }
  async function connectSocket(port) {
    settings = await readSettings();
    let adapter = BuiltInAdapters.find((a) => a.port === port);
    if (!adapter) adapter = settings.customAdapters.find((a) => a.port === port);
    if (!adapter || sockets.has(port)) return;
    sockets.set(adapter.port, new WNPSocket(adapter, executeEvent));
  }
  function disconnectSocket(port) {
    const socket = sockets.get(port);
    if (!socket) return;
    socket.close();
    sockets.delete(port);
  }
  function getSocketInfo() {
    const info = {
      states: /* @__PURE__ */ new Map()
    };
    for (const [key, socket] of sockets.entries()) {
      info.states.set(key, {
        version: socket.version,
        isConnected: socket.isConnected,
        isConnecting: socket.isConnecting,
        reconnectAttempts: socket.reconnectAttempts
      });
    }
    for (const adapter of BuiltInAdapters) {
      if (info.states.has(adapter.port)) continue;
      info.states.set(adapter.port, {
        ...defaultSocketInfoState,
        _isPlaceholder: false
      });
    }
    for (const adapter of settings.customAdapters) {
      if (info.states.has(adapter.port)) continue;
      info.states.set(adapter.port, {
        ...defaultSocketInfoState,
        _isPlaceholder: false
      });
    }
    return info;
  }

  // src/extension/sw/messaging.ts
  var ghCache2 = /* @__PURE__ */ new Map();
  var onMessage = async (request, sender, sendResponse) => {
    switch (request.event) {
      case "resetOutdated":
        chrome.action.setBadgeText({ text: "" });
        chrome.action.setTitle({ title: "" });
        break;
      case "getSettings":
        sendResponse(await readSettings());
        break;
      case "saveSettings":
        if (!request.settings) return;
        saveSettings(request.settings);
        updateSettings();
        break;
      case "setColorScheme":
        if (!request.colorScheme) return;
        chrome.action.setIcon({
          path: request.colorScheme === "light" ? {
            128: "icons/icon-lightmode-128.png",
            256: "icons/icon-lightmode-256.png"
          } : {
            128: "icons/icon-darkmode-128.png",
            256: "icons/icon-darkmode-256.png"
          }
        });
        break;
      case "reloadSockets":
        await reloadSockets();
        break;
      case "getSocketInfo": {
        const socketInfo = getSocketInfo();
        const jsonString = JSON.stringify({
          ...socketInfo,
          states: Array.from(socketInfo.states.entries())
        });
        sendResponse(jsonString);
        break;
      }
      case "connectSocket":
        await connectSocket(request.port ?? 0);
        break;
      case "disconnectSocket":
        disconnectSocket(request.port ?? 0);
        break;
      case "getGithubVersion": {
        if (ghCache2.has(request.gh ?? "")) {
          return sendResponse(ghCache2.get(request.gh ?? ""));
        }
        const version = await getVersionFromGithub(request.gh ?? "");
        if (version) {
          ghCache2.set(request.gh ?? "", version);
          sendResponse(version);
        } else {
          sendResponse("Error");
        }
        break;
      }
      case "sendEventResult":
        sendEventResult(request.eventSocketPort, request.eventId, request.eventResult);
        break;
      case "getPortId": {
        const tabId = sender.tab?.id;
        if (tabId) {
          const portId = parseInt(`${tabId}${Math.floor(Math.random() * 9999)}`);
          sendResponse(portId);
        } else {
          sendResponse(null);
        }
        break;
      }
    }
  };

  // src/extension/sw/sw.ts
  chrome.permissions.contains(
    {
      origins: ["*://*/*"]
    },
    (hasPermissions) => {
      if (!hasPermissions) {
        setBadge("!", "Missing permissions. Click to check.");
      }
    }
  );
  chrome.runtime.onConnect.addListener(onPortConnect);
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    onMessage(message, sender, sendResponse);
    return true;
  });
  reloadSockets();
})();
