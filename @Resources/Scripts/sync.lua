local Sync = {}

-- WebNowPlaying rounds to the nearest second. A new sample of 12 can arrive
-- at 11.5 seconds, and it can remain 12 until just before 12.5 seconds.
local halfSecond = 500

local function project(clock, now)
    if not clock.playing then return clock.base end
    return math.min(clock.raw + halfSecond - 1, clock.base + math.max(0, now - clock.at) * 1000)
end

function Sync.position(clock, seconds, state, now, duration)
    local raw = math.max(0, math.floor(seconds or 0)) * 1000
    local playing = state == 1
    local sought = false
    if raw ~= clock.raw then
        if clock.raw then
            local elapsed = (now - clock.changedAt) * 1000
            local delta = raw - clock.raw
            sought = delta < 0 or delta > math.max(1000, elapsed + 450) or not clock.playing
        end
        clock.raw, clock.base, clock.at = raw, math.max(0, raw - halfSecond), now
        clock.changedAt = now
    elseif clock.playing ~= playing then
        clock.base, clock.at = project(clock, now), now
    end
    clock.playing = playing
    local position = project(clock, now)
    if duration and duration > 0 then position = math.min(position, duration * 1000) end
    return position, sought
end

function Sync.cleanText(text)
    return (text:gsub('%c', ' '):gsub('^%s+', ''):gsub('%s+$', ''))
end

local function milliseconds(value)
    if type(value) == 'number' and value >= 0 and value < 86400000 then return value end
end

local function normalize(lines, duration)
    table.sort(lines, function(a, b)
        if a.start == b.start then return a.order < b.order end
        return a.start < b.start
    end)
    for i, line in ipairs(lines) do
        local nextStart = lines[i + 1] and lines[i + 1].start
        local lastWord = line.words and line.words[#line.words]
        local wordEnd = lastWord and lastWord.finish
        local finish = line.finish or wordEnd or nextStart
        if not finish then
            finish = math.min(duration > line.start and duration or math.huge, line.start + 8000)
        end
        if wordEnd then finish = math.max(finish, wordEnd) end
        line.finish = math.max(line.start, nextStart and math.min(finish, nextStart) or finish)
    end
    return lines
end

local function wordSpans(line, entries)
    if type(entries) ~= 'table' then return nil end
    local spans, cursor, lastStart = {}, 1, -1
    for _, word in ipairs(entries) do
        if type(word) ~= 'table' or type(word.text) ~= 'string' then return nil end
        local token = Sync.cleanText(word.text)
        if token ~= '' then
            local start, finish = milliseconds(word.start), milliseconds(word['end'])
            local first, last = line.text:find(token, cursor, true)
            if not start or start < lastStart or not first or (finish and finish < start) then return nil end
            spans[#spans + 1] = {start = start, finish = finish, first = first, last = last}
            lastStart, cursor = start, last + 1
        end
    end
    if #spans > 0 then return spans end
end

function Sync.fromClashgram(value, duration)
    if type(value) ~= 'table' then return nil end
    if value.instrumental == true then return {lines = {}, instrumental = true} end
    if type(value.lines) ~= 'table' then return nil end
    local declared = type(value.syncType) == 'string' and value.syncType:lower() or ''
    if declared == 'unsynced' or declared == 'none' or declared == 'plain' then return nil end
    local allowWords = not declared:find('line', 1, true)
    local mode = 'line'
    local lines = {}
    for i, entry in ipairs(value.lines) do
        if type(entry) == 'table' and milliseconds(entry.start) and type(entry.text) == 'string' then
            local line = {
                start = entry.start, finish = milliseconds(entry['end']), order = i,
                text = Sync.cleanText(entry.text)
            }
            if allowWords then line.words = wordSpans(line, entry.words) end
            if line.words then mode = 'word' end
            lines[#lines + 1] = line
        end
    end
    if #lines == 0 then return nil end
    return {lines = normalize(lines, duration), mode = mode}
end

function Sync.fromLrc(value, duration)
    if type(value) ~= 'table' then return nil end
    if value.instrumental == true then return {lines = {}, instrumental = true} end
    if type(value.syncedLyrics) ~= 'string' then return nil end
    local lines, offset = {}, 0
    for row in (value.syncedLyrics .. '\n'):gmatch('([^\n]*)\n') do
        local timeOffset = row:match('^%s*%[offset:([+-]?%d+)%]')
        if timeOffset then offset = tonumber(timeOffset) end
        local stamps = {}
        while true do
            local m, s, fraction, after = row:match('^%s*%[(%d+):(%d%d)[%.:]?(%d*)%]()')
            if not after then break end
            local ms = tonumber((fraction .. '000'):sub(1, 3)) or 0
            stamps[#stamps + 1] = tonumber(m) * 60000 + tonumber(s) * 1000 + ms
            row = row:sub(after)
        end
        local text = Sync.cleanText(row)
        for _, stamp in ipairs(stamps) do
            lines[#lines + 1] = {start = stamp, text = text, order = #lines + 1}
        end
    end
    if #lines == 0 then return nil end
    for _, line in ipairs(lines) do
        line.start = math.max(0, line.start - offset)
    end
    return {lines = normalize(lines, duration), mode = 'line'}
end

function Sync.locate(lines, ms)
    local low, high = 1, #lines
    while low <= high do
        local mid = math.floor((low + high) / 2)
        if lines[mid].start <= ms then low = mid + 1 else high = mid - 1 end
    end
    local entry = lines[high]
    local active = entry and entry.text ~= '' and ms < entry.finish
    return active and high or nil, high
end

function Sync.neighbor(lines, index, direction)
    while lines[index] do
        if lines[index].text ~= '' then return index end
        index = index + direction
    end
end

function Sync.wordProgress(line, ms)
    if not line.words then return #line.text end
    local firstSpan, lastSpan, nextSpan
    for _, span in ipairs(line.words) do
        if ms < span.start then
            nextSpan = span
            break
        end
        if not firstSpan or firstSpan.start ~= span.start then firstSpan = span end
        lastSpan = span
    end
    if not firstSpan then return 0 end

    local nextStart = nextSpan and nextSpan.start or line.finish
    local finish = math.min(lastSpan.finish or nextStart, nextStart, line.finish)
    if ms >= finish then return nextSpan and lastSpan.last or #line.text end
    return firstSpan.first - 1, lastSpan.last, (ms - firstSpan.start) / (finish - firstSpan.start)
end

local function regexLiteral(text)
    return (text:gsub('[^A-Za-z0-9 \128-\255]', function(c)
        return ('\\x%02X'):format(c:byte())
    end))
end

-- Rainmeter styles the capture when applying a gradient to the active word.
function Sync.pattern(text, cutoff, wordEnd)
    if wordEnd then
        return '\\A' .. regexLiteral(text:sub(1, cutoff)) .. '(' .. regexLiteral(text:sub(cutoff + 1, wordEnd)) .. ')'
    end
    if cutoff <= 0 then return '(?!)' end
    if cutoff >= #text then return '\\A[\\s\\S]+' end
    return '\\A' .. regexLiteral(text:sub(1, cutoff))
end

return Sync
