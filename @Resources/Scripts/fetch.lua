-- One asynchronous request at a time. Curl writes the raw response so
-- RunCommand's text output cannot rewrite the HTTP header line endings.
local Fetch = {}
Fetch.__index = Fetch
local months = {jan = 1, feb = 2, mar = 3, apr = 4, may = 5, jun = 6,
    jul = 7, aug = 8, sep = 9, oct = 10, nov = 11, dec = 12}
local agent = 'NxtLyrics/1.0 (https://github.com/DChitale/NxtLyrics)'

local function encode(text)
    return (text:gsub('[^A-Za-z0-9_.~-]', function(c)
        return ('%%%02X'):format(c:byte())
    end))
end

function Fetch.url(provider, track, search)
    local title, artist, seconds = encode(track.title), encode(track.artist), math.floor(track.duration + 0.5)
    if provider == 'clash' then
        return ('https://clashgram.org/v1/lyrics?title=%s&artist=%s&duration=%d'):format(title, artist, seconds)
    end
    if search then return 'https://lrclib.net/api/search?track_name=' .. title end
    return ('https://lrclib.net/api/get?track_name=%s&artist_name=%s&album_name=%s&duration=%d')
        :format(title, artist, encode(track.album), seconds)
end

local function normalized(text)
    if type(text) ~= 'string' then return '' end
    return (text:lower():gsub('%s+', ' '):gsub('^ ', ''):gsub(' $', ''))
end

local function artistInCredits(artist, credits)
    for name in credits:gmatch('[^,]+') do
        if normalized(name) == artist then return true end
    end
    return false
end

local function normalizedCredits(text)
    return (normalized(text):gsub('%s+feat%.?%s+', ', '):gsub('%s+ft%.?%s+', ', '))
end

function Fetch:searchResult(results, track)
    local title, artist, album = normalized(track.title), normalizedCredits(track.artist), normalized(track.album)
    if artist == '' then return nil end
    local best, bestScore
    local tolerance = 5
    for _, candidate in ipairs(results) do
        if type(candidate) == 'table' and normalized(candidate.trackName) == title
            and type(candidate.duration) == 'number'
            and (candidate.instrumental == true or type(candidate.syncedLyrics) == 'string') then
            local credit = normalizedCredits(candidate.artistName)
            local delta = math.abs(candidate.duration - track.duration)
            if delta <= tolerance and (artist == credit or artistInCredits(artist, credit)
                or artistInCredits(credit, artist)) then
                -- Prefer exact credits before duration, and use album to break a tie.
                local score = delta + (artist == credit and 0 or tolerance + 1)
                if album ~= '' and normalized(candidate.albumName) == album then score = score - 0.001 end
                if not bestScore or score < bestScore then
                    local parsed = self.sync.fromLrc(candidate, track.duration * 1000)
                    if parsed then best, bestScore = parsed, score end
                end
            end
        end
    end
    return best
end

-- HTTP-date is UTC. A civil-date conversion avoids the workstation time zone
-- and daylight saving settings used by Lua 5.1's os.time(table).
function Fetch.retryAfter(value, now)
    value = (value or ''):match('^%s*(.-)%s*$')
    if value:match('^%d+$') then return math.max(1, tonumber(value)) end
    local day, month, year, h, m, s = value:match('^%a+, (%d%d?) (%a+) (%d%d%d%d) (%d%d):(%d%d):(%d%d) GMT$')
    month = month and months[month:lower()]
    if not month then return 60 end
    year = tonumber(year) - (month <= 2 and 1 or 0)
    local era = math.floor(year / 400)
    local y = year - era * 400
    local shifted = month + (month > 2 and -3 or 9)
    local days = era * 146097 + y * 365 + math.floor(y / 4) - math.floor(y / 100)
        + math.floor((153 * shifted + 2) / 5) + tonumber(day) - 1 - 719468
    local target = days * 86400 + tonumber(h) * 3600 + tonumber(m) * 60 + tonumber(s)
    return math.max(1, target - now)
end

function Fetch.response(raw)
    raw = (raw or ''):gsub('^\239\187\191', '', 1)
    local status, headers
    -- Curl can include a proxy CONNECT or an informational response ahead of
    -- the final HTTP response. Parse each header block before the JSON body.
    while raw:match('^HTTP/%d') do
        local first, last = raw:find('\r?\n\r?\n')
        if not first then break end
        local block = raw:sub(1, first - 1)
        status = tonumber(block:match('^HTTP/%S+ (%d%d%d)'))
        headers = {}
        for name, value in block:gmatch('\n([%w-]+):[ \t]*([^\r\n]*)') do
            headers[name:lower()] = value
        end
        raw = raw:sub(last + 1)
    end
    return status, headers or {}, raw
end

function Fetch.new(skin, json, sync, romanize)
    return setmetatable({
        skin = skin, json = json, sync = sync, romanize = romanize, cache = {}, stamp = 0,
        cooldown = {clash = 0, lrc = 0}, nextRequest = 0, generation = 0,
        file = skin:GetVariable('SETTINGSPATH') .. 'NxtLyrics-response.tmp'
    }, Fetch)
end

-- Retry a temporary failure even when the listener stays on the same song.
local function retryPlan(cached)
    if cached.transient then return {provider = 'clash', ready = cached.expires} end
end

function Fetch:change(track, now)
    self.generation = self.generation + 1
    self.track, self.result, self.plan = track, nil, nil
    self.romanTrack = nil
    self.lookupFailed = false
    if not track or track.duration <= 0 then return end
    self.key = table.concat({track.title:lower(), track.artist:lower(), track.album:lower(),
        tostring(math.floor(track.duration + 0.5))}, '\0')
    local cached = self.cache[self.key]
    if cached and now < cached.expires then
        self.stamp = self.stamp + 1
        cached.used = self.stamp
        self.result = cached.result
        self.plan = retryPlan(cached)
        return
    end
    self.plan = {provider = 'clash', ready = now + 0.22}
end

function Fetch:remember(result, now, lifetime, transient)
    self.stamp = self.stamp + 1
    local cached = {result = result, expires = now + lifetime, used = self.stamp, transient = transient}
    self.cache[self.key] = cached
    self.result, self.plan = result, retryPlan(cached)
    self.lookupFailed = false
    local size, oldest, oldestKey = 0, self.stamp
    for key, cached in pairs(self.cache) do
        size = size + 1
        if cached.used < oldest then oldest, oldestKey = cached.used, key end
    end
    if size > 48 then self.cache[oldestKey] = nil end
end

function Fetch:tick(now)
    local plan = self.plan
    if self.request or not plan or now < math.max(plan.ready, self.nextRequest) then return end
    local provider = plan.provider
    local search = plan.search
    if provider == 'clash' and now < self.cooldown.clash and not plan.retry then
        if now < self.cooldown.lrc then return end
        provider = 'lrc'
        search = plan.roman
    end
    if now < self.cooldown[provider] then return end
    self.plan = nil
    self.request = {provider = provider, generation = self.generation, search = search, roman = plan.roman}
    local url = Fetch.url(provider, plan.roman and self.romanTrack or self.track, search)
    os.remove(self.file)
    local args = '--disable --silent --include --compressed --max-filesize 1048576'
        .. ' --connect-timeout 5 --max-time 15 --proto =https --output "' .. self.file .. '"'
        .. ' --user-agent "' .. agent .. '" "' .. url .. '"'
    self.skin:Bang('!SetOption', 'MeasureFetch', 'Parameter', args)
    self.skin:Bang('!UpdateMeasure', 'MeasureFetch')
    self.skin:Bang('!CommandMeasure', 'MeasureFetch', 'Run')
end

function Fetch:curlDone(now)
    local request = self.request
    if not request then return end
    self.request, self.nextRequest = nil, now + 0.30
    local file = io.open(self.file, 'rb')
    local raw
    if file then
        raw = file:read('*a')
        file:close()
    end
    os.remove(self.file)
    local status, headers, body = Fetch.response(raw)
    local provider = request.provider
    if status == 429 then
        self.cooldown[provider] = now + Fetch.retryAfter(headers['retry-after'], os.time())
    end
    -- A stale response may teach us about rate limiting, but is never rendered.
    if request.generation ~= self.generation then return end
    local result, missed = nil, status == 404
    if status == 200 then
        local ok, data = pcall(self.json.decode, body)
        if ok and type(data) == 'table' and data ~= self.json.null then
            if request.search then
                result = self:searchResult(data, request.roman and self.romanTrack or self.track)
            else
                local parse = provider == 'clash' and self.sync.fromClashgram or self.sync.fromLrc
                result = parse(data, self.track.duration * 1000)
            end
            missed = not result
        end
    end
    if not result and not missed then self.lookupFailed = true end
    if result then
        self:remember(result, now, math.huge)
    elseif provider == 'clash' then
        self.plan = {provider = 'lrc', ready = now, search = request.roman, roman = request.roman}
    elseif status == 429 then
        self.plan = {provider = 'lrc', ready = self.cooldown.lrc, search = request.search, roman = request.roman}
    elseif missed and not request.search and self.track.artist ~= '' then
        self.plan = {provider = 'lrc', ready = now, search = true}
    else
        local romanTitle = missed and not request.roman and self.romanize(self.track.title)
        if romanTitle then
            local track = self.track
            self.romanTrack = {
                title = romanTitle, artist = self.romanize(track.artist) or track.artist,
                album = track.album, duration = track.duration
            }
            self.plan = {provider = 'clash', ready = now, roman = true}
            return
        end
        if now < self.cooldown.clash then
            self.plan = {provider = 'clash', ready = self.cooldown.clash, retry = true, roman = request.roman}
            return
        end
        local message = self.lookupFailed and 'Lyrics unavailable' or 'No synced lyrics'
        self:remember(message, now, self.lookupFailed and 20 or 240, self.lookupFailed)
    end
end

return Fetch
